-- 우리 보드 2차: 구글 로그인(선택), 첨부 종류 확장(투표 포함), 지도·표·행 레이아웃,
-- 글 고정, 예약 게시, 보드 복제, 캔버스 연결선, 점수 반응, 비속어 거르기, 보드 얼리기

-- ---------------------------------------------------------------
-- 열 추가
-- ---------------------------------------------------------------

alter table public.posts add column if not exists author_user_id uuid;
alter table public.posts add column if not exists author_avatar text not null default '';
alter table public.posts add column if not exists pinned boolean not null default false;
alter table public.posts add column if not exists publish_at timestamptz;
alter table public.posts add column if not exists lat double precision;
alter table public.posts add column if not exists lng double precision;
alter table public.posts add column if not exists place text not null default '';
alter table public.posts add column if not exists connect_to uuid references public.posts(id) on delete set null;
alter table public.posts add column if not exists poll_counts jsonb not null default '{}'::jsonb;

create table if not exists public.poll_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  token_hash text not null,
  choice integer not null,
  created_at timestamptz not null default now(),
  primary key (post_id, token_hash)
);
alter table public.poll_votes enable row level security;

alter table public.comments add column if not exists author_user_id uuid;
alter table public.comments add column if not exists author_avatar text not null default '';

alter table public.boards drop constraint if exists boards_layout_check;
alter table public.boards add constraint boards_layout_check
  check (layout in ('wall', 'grid', 'stream', 'columns', 'canvas', 'timeline', 'map', 'table', 'rows'));

create or replace function public.cb_valid_layout(p text)
returns boolean language sql immutable
as $$ select p in ('wall', 'grid', 'stream', 'columns', 'canvas', 'timeline', 'map', 'table', 'rows') $$;

-- ---------------------------------------------------------------
-- 나는 누구? 로그인했으면 구글 계정, 아니면 이 브라우저의 표
-- ---------------------------------------------------------------

create or replace function public.cb_me(p_token text)
returns text language sql stable
as $$ select case when auth.uid() is not null then 'user:' || auth.uid()::text
                  else public.cb_hash(p_token) end $$;

create or replace function public.cb_owns(p_hash text, p_user uuid, p_token text)
returns boolean language sql stable
as $$ select (auth.uid() is not null and p_user = auth.uid())
          or (public.cb_valid_token(p_token) and p_hash = public.cb_hash(p_token)) $$;

-- 구글 계정의 이름과 사진 (화면이 보낸 이름은 믿지 않아요)
create or replace function public.cb_profile()
returns jsonb language sql stable security definer
set search_path = public, auth
as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object(
      'name', left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1), ''), 40),
      'avatar', case when coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture', '') ~* '^https://'
                     then left(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture'), 500) else '' end)
      from auth.users u where u.id = auth.uid()) end
$$;

-- 비속어 거르기: 띄어쓰기와 기호를 빼고 찾아요.
create or replace function public.cb_bad(p text)
returns boolean language sql immutable
as $$
  select regexp_replace(lower(coalesce(p, '')), '[[:space:][:punct:]0-9]', '', 'g')
         ~ '(씨발|시발|씨빨|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|븅신|개새|새끼|좆|존나|졸라|좃|미친놈|미친년|미친새|지랄|ㅈㄹ|닥쳐|꺼져|엿먹|썅|염병|느금|니애미|니미|애미|애비|fuck|shit|bitch)'
$$;

create or replace function public.cb_frozen(b public.boards)
returns boolean language sql immutable
as $$ select coalesce((b.settings ->> 'frozen')::boolean, false) $$;

create or replace function public.cb_visible(p public.posts)
returns boolean language sql stable
as $$ select p.approved and (p.publish_at is null or p.publish_at <= now()) $$;

-- ---------------------------------------------------------------
-- 첨부: 사진, 앨범, 링크, 동영상, 소리, 파일
-- ---------------------------------------------------------------

create or replace function public.cb_clean_attachment(a jsonb)
returns jsonb language plpgsql immutable
as $$
declare
  t text;
  u text;
  items jsonb;
begin
  if a is null or jsonb_typeof(a) <> 'object' then
    return null;
  end if;
  t := a ->> 'type';
  if t = 'poll' then
    select jsonb_agg(left(o #>> '{}', 100)) into items
      from (select o from jsonb_array_elements(case when jsonb_typeof(a -> 'options') = 'array' then a -> 'options' else '[]'::jsonb end) o
             where jsonb_typeof(o) = 'string' and trim(o #>> '{}') <> '' limit 8) x;
    if items is null or jsonb_array_length(items) < 2 then
      return null;
    end if;
    return jsonb_build_object('type', 'poll', 'question', left(coalesce(a ->> 'question', ''), 300), 'options', items,
                              'multi', false);
  end if;
  if t = 'album' then
    select jsonb_agg(jsonb_build_object(
             'url', left(e ->> 'url', 2000),
             'thumb', case when coalesce(e ->> 'thumb', '') ~* '^https?://' then left(e ->> 'thumb', 2000) end))
      into items
      from (select e from jsonb_array_elements(case when jsonb_typeof(a -> 'items') = 'array' then a -> 'items' else '[]'::jsonb end) e
             where coalesce(e ->> 'url', '') ~* '^https?://' limit 10) x;
    if items is null then
      return null;
    end if;
    return jsonb_build_object('type', 'album', 'url', items -> 0 ->> 'url', 'items', items,
                              'name', left(coalesce(a ->> 'name', ''), 200));
  end if;
  u := a ->> 'url';
  if t not in ('image', 'link', 'video', 'file', 'audio') or u is null or u !~* '^https?://' then
    return null;
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'type', t,
    'url', left(u, 2000),
    'name', left(coalesce(a ->> 'name', ''), 200),
    'thumb', case when coalesce(a ->> 'thumb', '') ~* '^https?://' then left(a ->> 'thumb', 2000) end,
    'mime', left(nullif(a ->> 'mime', ''), 100),
    'size', case when coalesce(a ->> 'size', '') ~ '^\d{1,10}$' then (a ->> 'size')::bigint end,
    'source', left(nullif(a ->> 'source', ''), 40),
    'credit', left(nullif(a ->> 'credit', ''), 200)
  ));
end $$;

-- ---------------------------------------------------------------
-- 실시간: 예약 글은 시간이 될 때까지 선생님 화면에만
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

  if public.cb_visible(new) then
    perform public.cb_broadcast(new.board_id,
      jsonb_build_object('type', 'post', 'op', 'UPSERT', 'row', to_jsonb(new)), true);
  else
    if tg_op = 'UPDATE' and public.cb_visible(old) then
      perform public.cb_broadcast(new.board_id,
        jsonb_build_object('type', 'post', 'op', 'DELETE', 'id', new.id), true);
    end if;
    perform public.cb_broadcast(new.board_id,
      jsonb_build_object('type', 'post', 'op', 'UPSERT', 'row', to_jsonb(new)), false);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------
-- 보드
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
    case when public.cb_valid_layout(p_layout) then p_layout else 'wall' end,
    coalesce(p_settings, '{}'::jsonb),
    public.cb_hash(v_key)
  )
  returning * into b;

  if b.layout in ('columns', 'rows') then
    insert into public.sections (board_id, title, position) values
      (b.id, '섹션 1', 1), (b.id, '섹션 2', 2), (b.id, '섹션 3', 3);
  end if;

  return jsonb_build_object('slug', b.slug, 'admin_key', v_key, 'board', public.cb_board_json(b));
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
    layout = case when public.cb_valid_layout(p_patch ->> 'layout') then p_patch ->> 'layout' else layout end,
    settings = case when jsonb_typeof(p_patch -> 'settings') = 'object'
                    then settings || (p_patch -> 'settings') else settings end
  where id = b.id
  returning * into b;

  if coalesce(b.settings ->> 'reactions', 'like') <> v_old_reaction then
    delete from public.reactions r using public.posts p where p.id = r.post_id and p.board_id = b.id;
    update public.posts set reactions = '{"count":0,"sum":0,"up":0,"down":0}'::jsonb where board_id = b.id;
  end if;

  if b.layout in ('columns', 'rows') and not exists (select 1 from public.sections where board_id = b.id) then
    insert into public.sections (board_id, title, position) values (b.id, '섹션 1', 1);
  end if;

  return public.cb_board_json(b);
end $$;

-- 보드 복제(리메이크): 설정과 섹션을 복사하고, 원하면 공개된 글도 복사해요.
-- 복제 본체 (권한 확인 없음: 화면에는 열지 않고 아래 remake_board와 MCP 서버만 써요)
create or replace function public.cb_remake_board(p_board_id uuid, p_title text default null, p_with_posts boolean default false)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  r jsonb;
  nb public.boards;
begin
  select * into b from public.boards where id = p_board_id;
  if not found then
    raise exception '보드를 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  r := public.create_board(coalesce(nullif(p_title, ''), b.title || ' (복사본)'), b.layout, b.icon, b.description, b.settings);
  select * into nb from public.boards where slug = r ->> 'slug';
  delete from public.sections where board_id = nb.id;

  create temporary table if not exists cb_map (old_id uuid, new_id uuid) on commit drop;
  delete from cb_map;
  with src as (select * from public.sections where board_id = b.id),
       ins as (
         insert into public.sections (board_id, title, position)
         select nb.id, title, position from src order by position
         returning id, title, position)
  insert into cb_map (old_id, new_id)
  select s.id, i.id from src s join ins i on i.title = s.title and i.position = s.position;

  if p_with_posts then
    insert into public.posts (board_id, section_id, title, body, attachment, color, author_name, author_avatar,
                              author_user_id, author_token_hash, approved, position, x, y, pinned, lat, lng, place)
    select nb.id, m.new_id, p.title, p.body, p.attachment, p.color, p.author_name, p.author_avatar,
           p.author_user_id, p.author_token_hash, true, p.position, p.x, p.y, p.pinned, p.lat, p.lng, p.place
      from public.posts p left join cb_map m on m.old_id = p.section_id
     where p.board_id = b.id and public.cb_visible(p);
  end if;
  return r;
end $$;

create or replace function public.remake_board(
  p_slug text, p_admin_key text, p_title text default null, p_with_posts boolean default false
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
begin
  select * into b from public.boards where slug = p_slug;
  if not found or not public.cb_is_admin(b, p_admin_key) then
    raise exception '관리자만 복제할 수 있어요.' using errcode = '42501';
  end if;
  return public.cb_remake_board(b.id, p_title, p_with_posts);
end $$;

create or replace function public.get_board(p_slug text, p_token text default null, p_admin_key text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  b public.boards;
  v_admin boolean;
  v_me text := public.cb_me(p_token);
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
         and (public.cb_visible(p) or v_admin or public.cb_owns(p.author_token_hash, p.author_user_id, p_token))), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.created_at)
        from public.comments c
        join public.posts p on p.id = c.post_id
       where c.board_id = b.id and (public.cb_visible(p) or v_admin)), '[]'::jsonb),
    'my_reactions', coalesce((
      select jsonb_object_agg(r.post_id, r.value)
        from public.reactions r
        join public.posts p on p.id = r.post_id
       where p.board_id = b.id and (auth.uid() is not null or public.cb_valid_token(p_token)) and r.token_hash = v_me), '{}'::jsonb),
    'my_votes', coalesce((
      select jsonb_object_agg(v.post_id, v.choice)
        from public.poll_votes v
        join public.posts p on p.id = v.post_id
       where p.board_id = b.id and (auth.uid() is not null or public.cb_valid_token(p_token)) and v.token_hash = v_me), '{}'::jsonb),
    'me', public.cb_profile()
  );
end $$;

-- ---------------------------------------------------------------
-- 글
-- ---------------------------------------------------------------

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
  v_prof jsonb := public.cb_profile();
  p public.posts;
begin
  select * into b from public.boards where slug = p_slug;
  if not found then
    raise exception '보드를 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if not public.cb_valid_token(p_token) and auth.uid() is null then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  v_admin := public.cb_is_admin(b, p_admin_key);
  if coalesce((b.settings ->> 'locked')::boolean, false) and not v_admin then
    raise exception '지금은 글을 쓸 수 없어요.' using errcode = '42501';
  end if;
  if coalesce((b.settings ->> 'loginRequired')::boolean, false) and auth.uid() is null and not v_admin then
    raise exception '구글로 로그인해야 글을 쓸 수 있어요.' using errcode = '42501';
  end if;
  if public.cb_frozen(b) and not v_admin then
    raise exception '이 보드는 얼려 있어서 지금은 바꿀 수 없어요.' using errcode = '42501';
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

  insert into public.posts (board_id, section_id, title, body, attachment, color, author_name, author_avatar,
                            author_user_id, author_token_hash, approved, position, x, y, lat, lng, place,
                            pinned, publish_at)
  values (
    b.id, v_section,
    public.cb_clip(p_post ->> 'title', 200),
    public.cb_clip(p_post ->> 'body', 5000),
    public.cb_clean_attachment(p_post -> 'attachment'),
    public.cb_clean_color(p_post ->> 'color'),
    coalesce(v_prof ->> 'name', public.cb_clip(p_post ->> 'author_name', 40)),
    coalesce(v_prof ->> 'avatar', ''),
    auth.uid(),
    public.cb_me(p_token),
    v_admin or (not coalesce((b.settings ->> 'approval')::boolean, false)
                and not (coalesce((b.settings ->> 'filter')::boolean, true)
                         and public.cb_bad(concat_ws(' ', p_post ->> 'title', p_post ->> 'body', p_post ->> 'author_name')))),
    coalesce((p_post ->> 'position')::double precision, extract(epoch from now())),
    (p_post ->> 'x')::double precision,
    (p_post ->> 'y')::double precision,
    case when (p_post ->> 'lat')::double precision between -90 and 90 then (p_post ->> 'lat')::double precision end,
    case when (p_post ->> 'lng')::double precision between -180 and 180 then (p_post ->> 'lng')::double precision end,
    public.cb_clip(p_post ->> 'place', 200),
    v_admin and coalesce((p_post ->> 'pinned')::boolean, false),
    case when v_admin then nullif(p_post ->> 'publish_at', '')::timestamptz end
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
  if not v_admin and not public.cb_owns(p.author_token_hash, p.author_user_id, p_token) then
    raise exception '내가 쓴 글만 고칠 수 있어요.' using errcode = '42501';
  end if;
  if public.cb_frozen(b) and not v_admin then
    raise exception '이 보드는 얼려 있어서 지금은 바꿀 수 없어요.' using errcode = '42501';
  end if;
  if p_patch ? 'connect_to' and nullif(p_patch ->> 'connect_to', '') is not null and not exists (
    select 1 from public.posts where id = (p_patch ->> 'connect_to')::uuid and board_id = b.id and id <> p.id) then
    raise exception '같은 보드의 다른 글과만 이을 수 있어요.' using errcode = '22023';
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
    lat = case when p_patch ? 'lat' then (p_patch ->> 'lat')::double precision else lat end,
    lng = case when p_patch ? 'lng' then (p_patch ->> 'lng')::double precision else lng end,
    place = case when p_patch ? 'place' then public.cb_clip(p_patch ->> 'place', 200) else place end,
    approved = case when v_admin and p_patch ? 'approved' then (p_patch ->> 'approved')::boolean else approved end,
    pinned = case when v_admin and p_patch ? 'pinned' then (p_patch ->> 'pinned')::boolean else pinned end,
    publish_at = case when v_admin and p_patch ? 'publish_at' then nullif(p_patch ->> 'publish_at', '')::timestamptz else publish_at end,
    connect_to = case when p_patch ? 'connect_to' then nullif(p_patch ->> 'connect_to', '')::uuid else connect_to end
  where id = p.id
  returning * into p;
  -- 고친 글에 나쁜 말이 있으면 다시 선생님 확인을 받아요.
  if not v_admin and coalesce((b.settings ->> 'filter')::boolean, true) and p.approved
     and (p_patch ? 'title' or p_patch ? 'body') and public.cb_bad(concat_ws(' ', p.title, p.body)) then
    update public.posts set approved = false where id = p.id returning * into p;
  end if;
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
  if not public.cb_is_admin(b, p_admin_key) and not public.cb_owns(p.author_token_hash, p.author_user_id, p_token) then
    raise exception '내가 쓴 글만 지울 수 있어요.' using errcode = '42501';
  end if;
  delete from public.posts where id = p.id;
  return true;
end $$;

drop function if exists public.react(uuid, text, integer);
create or replace function public.react(p_post_id uuid, p_token text, p_value integer, p_admin_key text default null)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
  v_kind text;
  v_me text := public.cb_me(p_token);
begin
  if not public.cb_valid_token(p_token) and auth.uid() is null then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  select * into p from public.posts where id = p_post_id;
  if not found or not public.cb_visible(p) then
    raise exception '글을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  if coalesce((b.settings ->> 'loginRequired')::boolean, false) and auth.uid() is null then
    raise exception '구글로 로그인해야 반응할 수 있어요.' using errcode = '42501';
  end if;
  if public.cb_frozen(b) then
    raise exception '이 보드는 얼려 있어서 지금은 바꿀 수 없어요.' using errcode = '42501';
  end if;
  v_kind := coalesce(b.settings ->> 'reactions', 'like');
  -- 점수: 선생님만, 글마다 하나
  if v_kind = 'grade' then
    if not public.cb_is_admin(b, p_admin_key) then
      raise exception '점수는 선생님만 줄 수 있어요.' using errcode = '42501';
    end if;
    v_me := 'grade';
    p_value := case when p_value is null then null else greatest(0, least(100, p_value)) end;
  end if;

  if v_kind = 'none' or p_value is null or p_value = 0 then
    delete from public.reactions where post_id = p.id and token_hash = v_me;
  else
    if v_kind = 'like' then p_value := 1;
    elsif v_kind = 'vote' then p_value := case when p_value > 0 then 1 else -1 end;
    elsif v_kind = 'star' then p_value := greatest(1, least(5, p_value));
    end if;
    insert into public.reactions (post_id, token_hash, value) values (p.id, v_me, p_value)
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
  v_prof jsonb := public.cb_profile();
begin
  if not public.cb_valid_token(p_token) and auth.uid() is null then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception '댓글 내용을 써 주세요.' using errcode = '22023';
  end if;
  select * into p from public.posts where id = p_post_id;
  if not found or not public.cb_visible(p) then
    raise exception '글을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  if not coalesce((b.settings ->> 'comments')::boolean, true) then
    raise exception '이 보드는 댓글을 받지 않아요.' using errcode = '42501';
  end if;
  if coalesce((b.settings ->> 'loginRequired')::boolean, false) and auth.uid() is null then
    raise exception '구글로 로그인해야 댓글을 쓸 수 있어요.' using errcode = '42501';
  end if;
  if public.cb_frozen(b) then
    raise exception '이 보드는 얼려 있어서 지금은 바꿀 수 없어요.' using errcode = '42501';
  end if;
  if coalesce((b.settings ->> 'filter')::boolean, true) and public.cb_bad(concat_ws(' ', p_body, p_name)) then
    raise exception '고운 말로 다시 써 주세요.' using errcode = '22023';
  end if;
  insert into public.comments (post_id, board_id, author_name, author_avatar, author_user_id, author_token_hash, body)
  values (p.id, p.board_id, coalesce(v_prof ->> 'name', public.cb_clip(p_name, 40)), coalesce(v_prof ->> 'avatar', ''),
          auth.uid(), public.cb_me(p_token), public.cb_clip(p_body, 1000))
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
  if not public.cb_is_admin(b, p_admin_key) and not public.cb_owns(c.author_token_hash, c.author_user_id, p_token) then
    raise exception '내가 쓴 댓글만 지울 수 있어요.' using errcode = '42501';
  end if;
  delete from public.comments where id = c.id;
  return true;
end $$;

-- ---------------------------------------------------------------
-- 투표
-- ---------------------------------------------------------------

create or replace function public.vote_poll(p_post_id uuid, p_token text, p_choice integer)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  p public.posts;
  b public.boards;
  v_me text := public.cb_me(p_token);
  v_counts jsonb;
begin
  if not public.cb_valid_token(p_token) and auth.uid() is null then
    raise exception '다시 접속해 주세요.' using errcode = '22023';
  end if;
  select * into p from public.posts where id = p_post_id;
  if not found or not public.cb_visible(p) or coalesce(p.attachment ->> 'type', '') <> 'poll' then
    raise exception '투표를 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  select * into b from public.boards where id = p.board_id;
  if coalesce((b.settings ->> 'loginRequired')::boolean, false) and auth.uid() is null then
    raise exception '구글로 로그인해야 투표할 수 있어요.' using errcode = '42501';
  end if;
  if public.cb_frozen(b) then
    raise exception '이 보드는 얼려 있어서 지금은 바꿀 수 없어요.' using errcode = '42501';
  end if;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(p.attachment -> 'options') then
    delete from public.poll_votes where post_id = p.id and token_hash = v_me;
  else
    insert into public.poll_votes (post_id, token_hash, choice) values (p.id, v_me, p_choice)
    on conflict (post_id, token_hash) do update set choice = excluded.choice;
  end if;
  select coalesce(jsonb_object_agg(choice, n), '{}'::jsonb) into v_counts
    from (select choice, count(*) n from public.poll_votes where post_id = p.id group by choice) x;
  update public.posts set poll_counts = v_counts where id = p.id;
  return v_counts;
end $$;

-- ---------------------------------------------------------------
-- 권한
-- ---------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.create_board(text, text, text, text, jsonb),
  public.get_board(text, text, text),
  public.update_board(text, text, jsonb),
  public.delete_board(text, text),
  public.remake_board(text, text, text, boolean),
  public.save_section(text, text, uuid, text, double precision),
  public.delete_section(text, text, uuid),
  public.create_post(text, text, jsonb, text),
  public.update_post(uuid, text, jsonb, text),
  public.delete_post(uuid, text, text),
  public.react(uuid, text, integer, text),
  public.vote_poll(uuid, text, integer),
  public.add_comment(uuid, text, text, text),
  public.delete_comment(uuid, text, text),
  public.teacher_boards(text)
to anon, authenticated;

-- ---------------------------------------------------------------
-- 저장소: 사진, 소리, 동영상, 문서 (25MB까지). 웹페이지와 SVG는 받지 않아요.
-- ---------------------------------------------------------------

update storage.buckets set
  file_size_limit = 26214400,
  allowed_mime_types = array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-m4a', 'audio/aac',
    'video/webm', 'video/mp4', 'video/quicktime',
    'application/pdf', 'text/plain', 'text/csv',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/x-hwp', 'application/haansofthwp', 'application/vnd.hancom.hwp', 'application/vnd.hancom.hwpx',
    'application/zip', 'application/octet-stream'
  ]
where id = 'uploads';
