-- 관리자는 DB에서 한 명만 지정합니다. 등록 방법은 docs/구글-관리자.md 참고.
-- 서명된 로그인 정보와 현재 세션을 함께 검사합니다. 사용자가 수정할 수 있는
-- 프로필 정보나 브라우저에 저장된 이름, 이메일로 권한을 결정하지 않습니다.
create or replace function public.is_google_owner()
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.app_secrets k
      join auth.users u on u.id = auth.uid()
      join auth.identities i on i.user_id = u.id and i.provider = 'google'
      join auth.sessions s on s.user_id = u.id and s.id::text = (auth.jwt() ->> 'session_id')
     where k.name = 'google_owner'
       and k.value_hash = public.cb_hash(u.id::text)
       and (auth.jwt() ->> 'role') = 'authenticated'
       and (auth.jwt() -> 'app_metadata' ->> 'provider') = 'google'
       and (auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb
       and (s.not_after is null or s.not_after > now())
       and u.email_confirmed_at is not null
       and u.deleted_at is null
       and (u.banned_until is null or u.banned_until <= now())
       and (i.identity_data ->> 'email_verified') = 'true'
       and lower(i.identity_data ->> 'email') = lower(u.email)
       and not exists (
         select 1 from auth.identities other
          where other.user_id = u.id and other.id <> i.id
       )
  )
$$;

revoke execute on function public.is_google_owner() from public, anon, authenticated;
grant execute on function public.is_google_owner() to authenticated;

-- 기존 보드별 관리 링크와 선생님 코드는 계속 사용할 수 있습니다.
create or replace function public.cb_is_admin(b public.boards, p_admin_key text)
returns boolean language sql stable
set search_path = ''
as $$
  select (p_admin_key is not null and length(p_admin_key) >= 8
          and (b.admin_key_hash = public.cb_hash(p_admin_key) or public.cb_is_teacher(p_admin_key)))
         or public.is_google_owner()
$$;
revoke execute on function public.cb_is_admin(public.boards, text) from public, anon, authenticated;

-- 복원한 카드의 작성자와 작은 표지는 전체 목록을 볼 권한이 있을 때만 제공합니다.
-- 원본 글, 운영 보드의 수정일, 방문자용 get_board 응답에는 손대지 않습니다.
create table if not exists public.imported_board_cards (
  board_id uuid primary key references public.boards(id) on delete cascade,
  source_author text check (length(source_author) <= 80),
  source_modified_at timestamptz not null,
  thumbnail_webp text check (length(thumbnail_webp) between 16 and 65536
    and thumbnail_webp ~ '^UklGR[A-Za-z0-9+/]+=*$')
);
alter table public.imported_board_cards enable row level security;
revoke all on public.imported_board_cards from public, anon, authenticated;

-- 카드의 표지가 없거나 잘못된 주소이면 배경 사진을 사용합니다.
create or replace function public.teacher_boards(p_teacher_key text)
returns jsonb language plpgsql security definer
set search_path = ''
as $$
begin
  if not (public.cb_is_teacher(p_teacher_key)
          or (p_teacher_key is null and public.is_google_owner())) then
    raise exception '선생님 코드가 맞지 않아요.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'slug', b.slug, 'title', b.title, 'icon', b.icon, 'layout', b.layout,
             'background', coalesce(b.settings ->> 'background', 'sky'),
             'coverImage', (
               select url
                 from (values (1, b.settings ->> 'coverImage'), (2, b.settings ->> 'backgroundImage')) v(priority, url)
                where length(url) <= 2048
                  and url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:][:cntrl:]]*)?$'
                order by priority limit 1
             ),
             'thumbnail', case when b.updated_at = b.created_at and coalesce(b.settings ->> 'coverImage','') !~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:][:cntrl:]]*)?$'
                               then card.thumbnail_webp end,
             'author', coalesce(card.source_author, case when jsonb_typeof(b.settings -> 'author') = 'string'
                            then left(b.settings ->> 'author', 80) end),
             'updated_at', case when b.updated_at = b.created_at
                                then coalesce(card.source_modified_at, b.updated_at) else b.updated_at end,
             'created_at', b.created_at,
             'posts', (select count(*) from public.posts p where p.board_id = b.id and p.approved),
             'pending', (select count(*) from public.posts p where p.board_id = b.id and not p.approved))
           order by b.created_at desc)
      from public.boards b
      left join public.imported_board_cards card on card.board_id = b.id), '[]'::jsonb);
end $$;
revoke execute on function public.teacher_boards(text) from public;
grant execute on function public.teacher_boards(text) to anon, authenticated;
