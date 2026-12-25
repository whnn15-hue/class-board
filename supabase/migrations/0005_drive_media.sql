-- Drive 파일 ID는 서버에만 남겨 두고 게시물에는 임의의 UUID 주소만 저장합니다.
-- 보관함 복원은 import_board가 보드를 만들기 전에 파일부터 올리므로 board_id에 FK를 두지 않습니다.
create table if not exists public.drive_media (
  id uuid primary key,
  board_id uuid not null,
  drive_id text unique,
  original_id text,
  media_url text,
  mime text not null check (mime ~ '^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+_-]*$' and length(mime) <= 150),
  size bigint not null check (size > 0),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  state text not null default 'pending' check (state in ('pending', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  imported boolean not null default false,
  check (imported or size <= 26214400),
  check (drive_id is null or length(drive_id) between 1 and 256),
  check (original_id is null or length(original_id) between 1 and 256),
  check (state <> 'ready' or (drive_id is not null and media_url is not null)),
  check (media_url is null or media_url ~
    ('^https://[a-z0-9-]+[.]supabase[.]co/functions/v1/drive-media/file/' || id::text || '/media[.][a-z0-9]{1,16}$'))
);
create index if not exists drive_media_board_idx on public.drive_media (board_id);
create index if not exists drive_media_recent_idx on public.drive_media (created_at) where not imported;
alter table public.drive_media enable row level security;
revoke all on public.drive_media from public, anon, authenticated, service_role;
grant select, update (drive_id, original_id, media_url, mime, size, sha256, state)
  on public.drive_media to service_role;

-- 보드는 누구나 만들 수 있지만 학교 저장소는 서버에서 지정한 보드만 공유합니다.
create table if not exists public.drive_boards (
  board_id uuid primary key references public.boards(id) on delete cascade,
  enrolled_at timestamptz not null default now()
);
alter table public.drive_boards enable row level security;
revoke all on public.drive_boards from public, anon, authenticated, service_role;
grant select, insert (board_id), delete on public.drive_boards to service_role;
insert into public.drive_boards (board_id)
  select board_id from public.imported_board_cards on conflict do nothing;

create or replace function public.drive_enroll_owner_board()
returns trigger language plpgsql security definer
set search_path = ''
as $$
begin
  if public.is_google_owner() then
    insert into public.drive_boards (board_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.drive_enroll_owner_board() from public, anon, authenticated, service_role;
drop trigger if exists drive_enroll_owner_board on public.boards;
create trigger drive_enroll_owner_board after insert on public.boards
  for each row execute function public.drive_enroll_owner_board();

-- 전체 관리자만 미등록 보드에서 직접 업로드할 수 있습니다. 개별 보드 관리 키로는 등록할 수 없습니다.
create or replace function public.drive_can_upload(p_board uuid, p_admin_key text default null)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.boards b
     where b.id = p_board
       and (public.is_google_owner() or public.cb_is_teacher(p_admin_key)
            or (exists (select 1 from public.drive_boards d where d.board_id = b.id)
                and (public.cb_is_admin(b, p_admin_key)
                     or (not public.cb_frozen(b)
                         and not coalesce((b.settings ->> 'locked')::boolean, false)
                         and (not coalesce((b.settings ->> 'loginRequired')::boolean, false)
                              or auth.uid() is not null)))))
  )
$$;
revoke execute on function public.drive_can_upload(uuid, text) from public, anon, authenticated;
grant execute on function public.drive_can_upload(uuid, text) to anon, authenticated;

-- Edge 함수만 예약할 수 있습니다. p_import는 서버에서 승인한 이전 및 보관함 복원용입니다.
create or replace function public.drive_reserve(
  p_id uuid, p_board uuid, p_mime text, p_size bigint, p_import boolean default false
)
returns boolean language plpgsql security definer
set search_path = ''
as $$
declare
  within_limits boolean;
begin
  if p_id is null or p_board is null or p_import is null or p_size is null or p_size < 1
     or p_mime is null or length(p_mime) > 150
     or p_mime !~ '^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+_-]*$' then
    return false;
  end if;
  if not p_import then
    if p_size > 26214400 or not exists (select 1 from public.boards where id = p_board) then
      return false;
    end if;
    -- 한 번의 잠금 안에서 보드별·전체 한도를 함께 검사합니다.
    -- 실패하거나 아직 전송 중인 요청도 포함합니다. Drive 전송 전에 잠금을 놓습니다.
    perform pg_catalog.pg_advisory_xact_lock(132974, 5);
    select count(*) < 1200
       and coalesce(sum(size), 0) + p_size <= 3221225472
       and count(*) filter (where board_id = p_board) < 400
       and coalesce(sum(size) filter (where board_id = p_board), 0) + p_size <= 1073741824
      into within_limits
      from public.drive_media
     where not imported and created_at > now() - interval '10 minutes';
    if not within_limits then return false; end if;
  end if;
  insert into public.drive_media (id, board_id, mime, size, imported)
    values (p_id, p_board, p_mime, p_size, p_import)
    on conflict (id) do nothing;
  return found;
end $$;
revoke execute on function public.drive_reserve(uuid, uuid, text, bigint, boolean)
  from public, anon, authenticated;
grant execute on function public.drive_reserve(uuid, uuid, text, bigint, boolean) to service_role;

-- 같은 보드에서 실제로 쓰는 파일만 읽습니다. 미승인·예약 글은 get_board와 같은 기준을 씁니다.
create or replace function public.drive_has_reference(
  p_id uuid, p_private boolean, p_admin_key text, p_token text
)
returns boolean language plpgsql stable security definer
set search_path = ''
as $$
declare
  media public.drive_media;
  b public.boards;
  is_admin boolean := false;
begin
  select * into media from public.drive_media where id = p_id and state = 'ready';
  if not found then return false; end if;
  select * into b from public.boards where id = media.board_id;
  if not found then return false; end if;

  if p_private then is_admin := public.cb_is_admin(b, p_admin_key); end if;
  if (not p_private or is_admin)
     and media.media_url in (b.settings ->> 'backgroundImage', b.settings ->> 'coverImage') then
    return true;
  end if;

  return exists (
    select 1 from public.posts p
     where p.board_id = b.id
       and (case when p_private then is_admin or public.cb_owns(p.author_token_hash, p.author_user_id, p_token)
                 else public.cb_visible(p) end)
       and (media.media_url in (p.attachment ->> 'url', p.attachment ->> 'thumb')
            or (p.attachment ->> 'type' = 'album' and (
               p.attachment -> 'items' @> jsonb_build_array(jsonb_build_object('url', media.media_url))
               or p.attachment -> 'items' @> jsonb_build_array(jsonb_build_object('thumb', media.media_url))))
            or ((not p_private or is_admin) and exists (
              select 1 from public.comments c
               where c.board_id = b.id and c.post_id = p.id
                 and media.media_url = any(regexp_split_to_array(c.body, '[[:space:]]+'))
            )))
  );
end $$;
revoke execute on function public.drive_has_reference(uuid, boolean, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.drive_readable(p_id uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$ select public.drive_has_reference(p_id, false, null, null) $$;
revoke execute on function public.drive_readable(uuid) from public, anon, authenticated;
grant execute on function public.drive_readable(uuid) to service_role;

create or replace function public.drive_can_preview(
  p_id uuid, p_admin_key text default null, p_token text default null
)
returns boolean language sql stable security definer
set search_path = ''
as $$ select public.drive_has_reference(p_id, true, p_admin_key, p_token) $$;
revoke execute on function public.drive_can_preview(uuid, text, text) from public, anon, authenticated;
grant execute on function public.drive_can_preview(uuid, text, text) to anon, authenticated;

-- 삭제된 보드 UUID로 새 보드를 만들어도 이전 첨부가 다시 공개되지 않게 합니다.
create or replace function public.drive_retire_board()
returns trigger language plpgsql security definer
set search_path = ''
as $$
begin
  update public.drive_media set state = 'failed' where board_id = old.id and state <> 'failed';
  return old;
end $$;
revoke execute on function public.drive_retire_board() from public, anon, authenticated, service_role;
drop trigger if exists drive_retire_board on public.boards;
create trigger drive_retire_board after delete on public.boards
  for each row execute function public.drive_retire_board();
