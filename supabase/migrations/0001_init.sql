-- 우리 보드: 데이터베이스 설계
-- 표(테이블)는 바깥에서 직접 읽고 쓸 수 없게 막고,
-- 모든 읽기와 쓰기는 아래 함수(rpc)를 거치게 합니다.
-- 실시간 반영은 트리거가 Supabase Realtime 방송(broadcast)으로 보냅니다.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------

create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null default '제목 없는 보드',
  description text not null default '',
  icon text not null default '📌',
  layout text not null default 'wall'
    check (layout in ('wall', 'grid', 'stream', 'columns', 'canvas', 'timeline')),
  settings jsonb not null default '{}'::jsonb,
  admin_key_hash text not null,
  admin_topic text not null default encode(extensions.gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  title text not null default '새 섹션',
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sections_board_idx on public.sections (board_id);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  section_id uuid references public.sections (id) on delete set null,
  title text not null default '',
  body text not null default '',
  attachment jsonb,
  color text not null default 'white',
  author_name text not null default '',
  author_token_hash text not null default '',
  approved boolean not null default true,
  position double precision not null default 0,
  x double precision,
  y double precision,
  reactions jsonb not null default '{"count":0,"sum":0,"up":0,"down":0}'::jsonb,
  comment_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_board_idx on public.posts (board_id);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  author_name text not null default '',
  author_token_hash text not null default '',
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id);
create index if not exists comments_board_idx on public.comments (board_id);

create table if not exists public.reactions (
  post_id uuid not null references public.posts (id) on delete cascade,
  token_hash text not null,
  value integer not null,
  created_at timestamptz not null default now(),
  primary key (post_id, token_hash)
);

-- 바깥(anon, authenticated)에서는 표에 직접 손댈 수 없게 합니다.
alter table public.boards enable row level security;
alter table public.sections enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
revoke all on public.boards, public.sections, public.posts, public.comments, public.reactions
  from anon, authenticated;

-- ---------------------------------------------------------------
-- 도우미 함수
-- ---------------------------------------------------------------

create or replace function public.cb_hash(p text)
returns text language sql immutable
set search_path = public, extensions
as $$ select encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex') $$;

create or replace function public.cb_clip(p text, n integer)
returns text language sql immutable
as $$ select left(coalesce(p, ''), n) $$;

create or replace function public.cb_board_json(b public.boards)
returns jsonb language sql stable
as $$ select to_jsonb(b) - 'admin_key_hash' - 'admin_topic' $$;

-- 선생님 코드: 어느 컴퓨터에서든 이 코드를 넣으면 모든 보드의 관리자가 돼요.
create table if not exists public.app_secrets (
  name text primary key,
  value_hash text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

create or replace function public.cb_is_teacher(p_key text)
returns boolean language sql stable security definer
set search_path = public, extensions
as $$ select p_key is not null and length(p_key) >= 8
             and exists (select 1 from public.app_secrets
                          where name = 'teacher_key' and value_hash = public.cb_hash(p_key)) $$;

create or replace function public.cb_is_admin(b public.boards, p_admin_key text)
returns boolean language sql stable
as $$ select p_admin_key is not null and length(p_admin_key) >= 8
             and (b.admin_key_hash = public.cb_hash(p_admin_key) or public.cb_is_teacher(p_admin_key)) $$;

create or replace function public.cb_valid_token(p_token text)
returns boolean language sql immutable
as $$ select p_token is not null and length(p_token) between 16 and 200 $$;

-- 첨부는 http(s) 주소만 받습니다.
create or replace function public.cb_clean_attachment(a jsonb)
returns jsonb language plpgsql immutable
as $$
declare
  t text;
  u text;
begin
  if a is null or jsonb_typeof(a) <> 'object' then
    return null;
  end if;
  t := a ->> 'type';
  u := a ->> 'url';
  if t not in ('image', 'link', 'video', 'file') or u is null or u !~* '^https?://' then
    return null;
  end if;
  return jsonb_build_object(
    'type', t,
    'url', left(u, 2000),
    'name', left(coalesce(a ->> 'name', ''), 200),
    -- 카드에는 작은 사진(thumb)을 보여 주고, 크게 볼 때만 원본을 받아요.
    'thumb', case when coalesce(a ->> 'thumb', '') ~* '^https?://' then left(a ->> 'thumb', 2000) end
  );
end $$;

create or replace function public.cb_clean_color(c text)
returns text language sql immutable
as $$
  select case when c in ('white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'gray')
              then c else 'white' end
$$;

-- 실시간 방송. Realtime이 꺼져 있어도 글쓰기는 실패하지 않게 오류를 삼킵니다.
create or replace function public.cb_broadcast(p_board uuid, p_payload jsonb, p_public boolean)
returns void language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
begin
  select * into b from public.boards where id = p_board;
  if not found then
    return;
  end if;
  begin
    if p_public then
      perform realtime.send(p_payload, 'change', 'board:' || b.slug, false);
    else
      perform realtime.send(p_payload, 'change', 'board-admin:' || b.admin_topic, false);
    end if;
  exception when others then
    null;
  end;
end $$;

-- ---------------------------------------------------------------
-- 트리거: 바뀐 내용을 실시간으로 보냅니다 (MCP로 쓴 글도 포함)
-- ---------------------------------------------------------------

create or replace function public.cb_posts_changed()
returns trigger language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if tg_op = 'DELETE' then
    perform public.cb_broadcast(old.board_id,
      jsonb_build_object('type', 'post', 'op', 'DELETE', 'id', old.id), true);
    perform public.cb_broadcast(old.board_id,
      jsonb_build_object('type', 'post', 'op', 'DELETE', 'id', old.id), false);
    return old;
  end if;

  if new.approved then
    perform public.cb_broadcast(new.board_id,
      jsonb_build_object('type', 'post', 'op', 'UPSERT', 'row', to_jsonb(new)), true);
  else
    if tg_op = 'UPDATE' and old.approved then
      perform public.cb_broadcast(new.board_id,
        jsonb_build_object('type', 'post', 'op', 'DELETE', 'id', new.id), true);
    end if;
    perform public.cb_broadcast(new.board_id,
      jsonb_build_object('type', 'post', 'op', 'UPSERT', 'row', to_jsonb(new)), false);
  end if;
  return new;
end $$;

create or replace function public.cb_simple_changed()
returns trigger language plpgsql security definer
set search_path = public, extensions
as $$
declare
  r record;
  kind text;
  bid uuid;
  payload jsonb;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;

  -- 표마다 열 이름이 달라서 갈래를 나눠 씁니다 (없는 열을 부르면 오류가 나요).
  if tg_table_name = 'boards' then
    kind := 'board';
    bid := r.id;
    if tg_op <> 'DELETE' then
      payload := jsonb_build_object('type', kind, 'op', 'UPSERT',
                                    'row', to_jsonb(r) - 'admin_key_hash' - 'admin_topic');
    end if;
  else
    kind := case tg_table_name when 'sections' then 'section' else 'comment' end;
    bid := r.board_id;
    if tg_op <> 'DELETE' then
      payload := jsonb_build_object('type', kind, 'op', 'UPSERT', 'row', to_jsonb(r));
    end if;
  end if;

  if tg_op = 'DELETE' then
    payload := jsonb_build_object('type', kind, 'op', 'DELETE', 'id', r.id);
  end if;
  perform public.cb_broadcast(bid, payload, true);
  return r;
end $$;

create or replace function public.cb_touch()
returns trigger language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists posts_changed on public.posts;
create trigger posts_changed after insert or update or delete on public.posts
  for each row execute function public.cb_posts_changed();

drop trigger if exists sections_changed on public.sections;
create trigger sections_changed after insert or update or delete on public.sections
  for each row execute function public.cb_simple_changed();

drop trigger if exists comments_changed on public.comments;
create trigger comments_changed after insert or update or delete on public.comments
  for each row execute function public.cb_simple_changed();

drop trigger if exists boards_changed on public.boards;
create trigger boards_changed after update on public.boards
  for each row execute function public.cb_simple_changed();

drop trigger if exists boards_touch on public.boards;
create trigger boards_touch before update on public.boards
  for each row execute function public.cb_touch();
drop trigger if exists sections_touch on public.sections;
create trigger sections_touch before update on public.sections
  for each row execute function public.cb_touch();
drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before update on public.posts
  for each row execute function public.cb_touch();

-- 댓글 수와 반응 수를 글에 모아 둡니다.
create or replace function public.cb_comment_count()
returns trigger language plpgsql security definer
set search_path = public
as $$
declare
  pid uuid := coalesce(new.post_id, old.post_id);
begin
  update public.posts
     set comment_count = (select count(*) from public.comments where post_id = pid)
   where id = pid;
  return null;
end $$;

drop trigger if exists comments_count on public.comments;
create trigger comments_count after insert or delete on public.comments
  for each row execute function public.cb_comment_count();

create or replace function public.cb_refresh_reactions(pid uuid)
returns jsonb language plpgsql security definer
set search_path = public
as $$
declare
  s jsonb;
begin
  select jsonb_build_object(
           'count', count(*),
           'sum', coalesce(sum(value), 0),
           'up', count(*) filter (where value > 0),
           'down', count(*) filter (where value < 0))
    into s
    from public.reactions where post_id = pid;
  update public.posts set reactions = s where id = pid;
  return s;
end $$;

-- ---------------------------------------------------------------
-- 화면에서 부르는 함수 (rpc)
-- ---------------------------------------------------------------

create or replace function public.create_board(
  p_title text,
  p_layout text default 'wall',
  p_icon text default '📌',
  p_description text default '',
  p_settings jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_slug text;
  v_key text := encode(extensions.gen_random_bytes(18), 'hex');
  b public.boards;
begin
  loop
    v_slug := lower(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=', 'xyz'), 1, 10));
    exit when not exists (select 1 from public.boards where slug = v_slug);
  end loop;

  insert into public.boards (slug, title, description, icon, layout, settings, admin_key_hash)
  values (
    v_slug,
    coalesce(nullif(public.cb_clip(p_title, 200), ''), '제목 없는 보드'),
    public.cb_clip(p_description, 1000),
    coalesce(nullif(public.cb_clip(p_icon, 16), ''), '📌'),
    case when p_layout in ('wall', 'grid', 'stream', 'columns', 'canvas', 'timeline') then p_layout else 'wall' end,
    coalesce(p_settings, '{}'::jsonb),
    public.cb_hash(v_key)
  )
  returning * into b;

  if b.layout = 'columns' then
    insert into public.sections (board_id, title, position) values
      (b.id, '섹션 1', 1), (b.id, '섹션 2', 2), (b.id, '섹션 3', 3);
  end if;

  return jsonb_build_object('slug', b.slug, 'admin_key', v_key, 'board', public.cb_board_json(b));
end $$;

create or replace function public.get_board(p_slug text, p_token text default null, p_admin_key text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  v_admin boolean;
  v_me text := public.cb_hash(p_token);
begin
  select * into b from public.boards where slug = p_slug;
  if not found then
    return null;
  end if;
  v_admin := public.cb_is_admin(b, p_admin_key);

  return jsonb_build_object(
    'board', public.cb_board_json(b)
      || jsonb_build_object('is_admin', v_admin)
      || case when v_admin then jsonb_build_object('admin_topic', b.admin_topic) else '{}'::jsonb end,
    'sections', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.position, s.created_at)
        from public.sections s where s.board_id = b.id), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.created_at)
        from public.posts p
       where p.board_id = b.id
         and (p.approved or v_admin or (public.cb_valid_token(p_token) and p.author_token_hash = v_me))), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.created_at)
        from public.comments c
        join public.posts p on p.id = c.post_id
       where c.board_id = b.id and (p.approved or v_admin)), '[]'::jsonb),
    'my_reactions', coalesce((
      select jsonb_object_agg(r.post_id, r.value)
        from public.reactions r
        join public.posts p on p.id = r.post_id
       where p.board_id = b.id and public.cb_valid_token(p_token) and r.token_hash = v_me), '{}'::jsonb)
  );
end $$;

create or replace function public.update_board(p_slug text, p_admin_key text, p_patch jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  v_old_reaction text;
begin
  select * into b from public.boards where slug = p_slug;
  if not found or not public.cb_is_admin(b, p_admin_key) then
    raise exception '관리자만 바꿀 수 있어요.' using errcode = '42501';
  end if;
  v_old_reaction := coalesce(b.settings ->> 'reactions', 'like');

  update public.boards set
    title = case when p_patch ? 'title' then coalesce(nullif(public.cb_clip(p_patch ->> 'title', 200), ''), title) else title end,
    description = case when p_patch ? 'description' then public.cb_clip(p_patch ->> 'description', 1000) else description end,
    icon = case when p_patch ? 'icon' then coalesce(nullif(public.cb_clip(p_patch ->> 'icon', 16), ''), icon) else icon end,
    layout = case when p_patch ->> 'layout' in ('wall', 'grid', 'stream', 'columns', 'canvas', 'timeline')
                  then p_patch ->> 'layout' else layout end,
    settings = case when jsonb_typeof(p_patch -> 'settings') = 'object'
                    then settings || (p_patch -> 'settings') else settings end
  where id = b.id
  returning * into b;

  -- 반응 종류를 바꾸면 예전 반응은 지웁니다 (좋아요 수와 별점이 섞이지 않게).
  if coalesce(b.settings ->> 'reactions', 'like') <> v_old_reaction then
    delete from public.reactions r using public.posts p where p.id = r.post_id and p.board_id = b.id;
    update public.posts set reactions = '{"count":0,"sum":0,"up":0,"down":0}'::jsonb where board_id = b.id;
  end if;

  if b.layout = 'columns' and not exists (select 1 from public.sections where board_id = b.id) then
    insert into public.sections (board_id, title, position) values (b.id, '섹션 1', 1);
  end if;

  return public.cb_board_json(b);
end $$;

create or replace function public.delete_board(p_slug text, p_admin_key text)
returns boolean language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
begin
  select * into b from public.boards where slug = p_slug;
  if not found or not public.cb_is_admin(b, p_admin_key) then
    raise exception '관리자만 지울 수 있어요.' using errcode = '42501';
  end if;
  perform public.cb_broadcast(b.id, jsonb_build_object('type', 'board', 'op', 'DELETE', 'id', b.id), true);
  delete from public.boards where id = b.id;
  return true;
end $$;

create or replace function public.save_section(
  p_slug text, p_admin_key text, p_id uuid, p_title text, p_position double precision default null
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  s public.sections;
begin
  select * into b from public.boards where slug = p_slug;
  if not found or not public.cb_is_admin(b, p_admin_key) then
    raise exception '관리자만 섹션을 바꿀 수 있어요.' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.sections (board_id, title, position)
    values (b.id,
            coalesce(nullif(public.cb_clip(p_title, 200), ''), '새 섹션'),
            coalesce(p_position, (select coalesce(max(position), 0) + 1 from public.sections where board_id = b.id)))
    returning * into s;
  else
    update public.sections set
      title = coalesce(nullif(public.cb_clip(p_title, 200), ''), title),
      position = coalesce(p_position, position)
    where id = p_id and board_id = b.id
    returning * into s;
  end if;
  return to_jsonb(s);
end $$;

create or replace function public.delete_section(p_slug text, p_admin_key text, p_id uuid)
returns boolean language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
begin
  select * into b from public.boards where slug = p_slug;
  if not found or not public.cb_is_admin(b, p_admin_key) then
    raise exception '관리자만 섹션을 지울 수 있어요.' using errcode = '42501';
  end if;
  delete from public.posts where section_id = p_id and board_id = b.id;
  delete from public.sections where id = p_id and board_id = b.id;
  return true;
end $$;

create or replace function public.create_post(
  p_slug text, p_token text, p_post jsonb, p_admin_key text default null
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  v_admin boolean;
  v_section uuid;
  p public.posts;
begin
  select * into b from public.boards where slug = p_slug;
  if not found then
    raise exception '보드를 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if not public.cb_valid_token(p_token) then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  v_admin := public.cb_is_admin(b, p_admin_key);
  if coalesce((b.settings ->> 'locked')::boolean, false) and not v_admin then
    raise exception '지금은 글을 쓸 수 없어요.' using errcode = '42501';
  end if;
  if coalesce(trim(p_post ->> 'title'), '') = '' and coalesce(trim(p_post ->> 'body'), '') = ''
     and public.cb_clean_attachment(p_post -> 'attachment') is null then
    raise exception '내용을 써 주세요.' using errcode = '22023';
  end if;

  v_section := nullif(p_post ->> 'section_id', '')::uuid;
  if v_section is not null and not exists (
    select 1 from public.sections where id = v_section and board_id = b.id) then
    v_section := null;
  end if;

  insert into public.posts (board_id, section_id, title, body, attachment, color, author_name,
                            author_token_hash, approved, position, x, y)
  values (
    b.id, v_section,
    public.cb_clip(p_post ->> 'title', 200),
    public.cb_clip(p_post ->> 'body', 5000),
    public.cb_clean_attachment(p_post -> 'attachment'),
    public.cb_clean_color(p_post ->> 'color'),
    public.cb_clip(p_post ->> 'author_name', 40),
    public.cb_hash(p_token),
    v_admin or not coalesce((b.settings ->> 'approval')::boolean, false),
    coalesce((p_post ->> 'position')::double precision, extract(epoch from now())),
    (p_post ->> 'x')::double precision,
    (p_post ->> 'y')::double precision
  )
  returning * into p;
  return to_jsonb(p);
end $$;

create or replace function public.update_post(
  p_id uuid, p_token text, p_patch jsonb, p_admin_key text default null
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
  v_admin boolean;
  v_section uuid;
begin
  select * into p from public.posts where id = p_id;
  if not found then
    raise exception '글을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  v_admin := public.cb_is_admin(b, p_admin_key);
  if not v_admin and not (public.cb_valid_token(p_token) and p.author_token_hash = public.cb_hash(p_token)) then
    raise exception '내가 쓴 글만 고칠 수 있어요.' using errcode = '42501';
  end if;

  if p_patch ? 'section_id' then
    v_section := nullif(p_patch ->> 'section_id', '')::uuid;
    if v_section is not null and not exists (
      select 1 from public.sections where id = v_section and board_id = b.id) then
      v_section := p.section_id;
    end if;
  else
    v_section := p.section_id;
  end if;

  update public.posts set
    title = case when p_patch ? 'title' then public.cb_clip(p_patch ->> 'title', 200) else title end,
    body = case when p_patch ? 'body' then public.cb_clip(p_patch ->> 'body', 5000) else body end,
    attachment = case when p_patch ? 'attachment' then public.cb_clean_attachment(p_patch -> 'attachment') else attachment end,
    color = case when p_patch ? 'color' then public.cb_clean_color(p_patch ->> 'color') else color end,
    section_id = v_section,
    position = coalesce((p_patch ->> 'position')::double precision, position),
    x = case when p_patch ? 'x' then (p_patch ->> 'x')::double precision else x end,
    y = case when p_patch ? 'y' then (p_patch ->> 'y')::double precision else y end,
    approved = case when v_admin and p_patch ? 'approved' then (p_patch ->> 'approved')::boolean else approved end
  where id = p.id
  returning * into p;
  return to_jsonb(p);
end $$;

create or replace function public.delete_post(p_id uuid, p_token text, p_admin_key text default null)
returns boolean language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
begin
  select * into p from public.posts where id = p_id;
  if not found then
    return true;
  end if;
  select * into b from public.boards where id = p.board_id;
  if not public.cb_is_admin(b, p_admin_key)
     and not (public.cb_valid_token(p_token) and p.author_token_hash = public.cb_hash(p_token)) then
    raise exception '내가 쓴 글만 지울 수 있어요.' using errcode = '42501';
  end if;
  delete from public.posts where id = p.id;
  return true;
end $$;

create or replace function public.react(p_post_id uuid, p_token text, p_value integer)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
  v_kind text;
  v_hash text := public.cb_hash(p_token);
begin
  if not public.cb_valid_token(p_token) then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  select * into p from public.posts where id = p_post_id and approved;
  if not found then
    raise exception '글을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  v_kind := coalesce(b.settings ->> 'reactions', 'like');

  if v_kind = 'none' or p_value is null or p_value = 0 then
    delete from public.reactions where post_id = p.id and token_hash = v_hash;
  else
    if v_kind = 'like' then p_value := 1;
    elsif v_kind = 'vote' then p_value := case when p_value > 0 then 1 else -1 end;
    elsif v_kind = 'star' then p_value := greatest(1, least(5, p_value));
    end if;
    insert into public.reactions (post_id, token_hash, value) values (p.id, v_hash, p_value)
    on conflict (post_id, token_hash) do update set value = excluded.value;
  end if;
  return public.cb_refresh_reactions(p.id);
end $$;

create or replace function public.add_comment(p_post_id uuid, p_token text, p_name text, p_body text)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
  c public.comments;
begin
  if not public.cb_valid_token(p_token) then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception '댓글 내용을 써 주세요.' using errcode = '22023';
  end if;
  select * into p from public.posts where id = p_post_id and approved;
  if not found then
    raise exception '글을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  if not coalesce((b.settings ->> 'comments')::boolean, true) then
    raise exception '이 보드는 댓글을 받지 않아요.' using errcode = '42501';
  end if;
  insert into public.comments (post_id, board_id, author_name, author_token_hash, body)
  values (p.id, p.board_id, public.cb_clip(p_name, 40), public.cb_hash(p_token), public.cb_clip(p_body, 1000))
  returning * into c;
  return to_jsonb(c);
end $$;

create or replace function public.delete_comment(p_id uuid, p_token text, p_admin_key text default null)
returns boolean language plpgsql security definer
set search_path = public, extensions
as $$
declare
  c public.comments;
  b public.boards;
begin
  select * into c from public.comments where id = p_id;
  if not found then
    return true;
  end if;
  select * into b from public.boards where id = c.board_id;
  if not public.cb_is_admin(b, p_admin_key)
     and not (public.cb_valid_token(p_token) and c.author_token_hash = public.cb_hash(p_token)) then
    raise exception '내가 쓴 댓글만 지울 수 있어요.' using errcode = '42501';
  end if;
  delete from public.comments where id = c.id;
  return true;
end $$;

create or replace function public.teacher_boards(p_teacher_key text)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if not public.cb_is_teacher(p_teacher_key) then
    raise exception '선생님 코드가 맞지 않아요.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'slug', b.slug, 'title', b.title, 'icon', b.icon, 'layout', b.layout,
             'background', coalesce(b.settings ->> 'background', 'sky'),
             'updated_at', b.updated_at, 'created_at', b.created_at,
             'posts', (select count(*) from public.posts p where p.board_id = b.id and p.approved),
             'pending', (select count(*) from public.posts p where p.board_id = b.id and not p.approved))
           order by b.created_at desc)
      from public.boards b), '[]'::jsonb);
end $$;

-- 화면에서 부를 수 있는 함수만 열어 둡니다.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.create_board(text, text, text, text, jsonb),
  public.get_board(text, text, text),
  public.update_board(text, text, jsonb),
  public.delete_board(text, text),
  public.save_section(text, text, uuid, text, double precision),
  public.delete_section(text, text, uuid),
  public.create_post(text, text, jsonb, text),
  public.update_post(uuid, text, jsonb, text),
  public.delete_post(uuid, text, text),
  public.react(uuid, text, integer),
  public.add_comment(uuid, text, text, text),
  public.delete_comment(uuid, text, text),
  public.teacher_boards(text)
to anon, authenticated;

-- ---------------------------------------------------------------
-- 사진 저장소: 누구나 올릴 수 있고(5MB 이하 사진만), 누구나 볼 수 있습니다.
-- ---------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "class-board upload" on storage.objects;
create policy "class-board upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'uploads');
