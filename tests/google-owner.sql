-- 이 테스트는 로컬의 비어 있는 일회용 PostgreSQL DB에서만 실행합니다.
-- psql -d class_board_test -f tests/google-owner.sql
\set ON_ERROR_STOP on
begin;
create schema extensions;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text);
create role anon;
create role authenticated;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb, deleted_at timestamptz, banned_until timestamptz);
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid, provider text, identity_data jsonb);
create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt() ->> 'sub')::uuid
$$;

\ir ../supabase/migrations/0001_init.sql
\ir ../supabase/migrations/0002_features.sql
\ir ../supabase/migrations/0003_archive.sql
\ir ../supabase/migrations/0004_google_owner.sql

-- 서로 다른 두 구글 계정과 보드 135개. 사용자가 수정할 수 있는 프로필 값은 같습니다.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('10000000-0000-0000-0000-000000000001', 'a@example.invalid', now(), '{"name":"Teacher"}'),
  ('10000000-0000-0000-0000-000000000002', 'b@example.invalid', now(), '{"name":"Teacher"}');
insert into auth.identities (user_id, provider, identity_data)
  select id, 'google', jsonb_build_object('email', email, 'email_verified', true) from auth.users;
insert into auth.sessions (id, user_id)
  select gen_random_uuid(), id from auth.users;
insert into public.boards (slug, title, admin_key_hash, settings)
  select 'test' || x, 'Test', public.cb_hash('test-board-' || x),
    '{"coverImage":"https://user:pw@example.invalid/test","backgroundImage":"https://example.invalid/image","author":"A"}'
    from generate_series(1, 135) x;
insert into public.imported_board_cards (board_id,source_author,source_modified_at,thumbnail_webp)
  select id, 'A', '2024-11-01', 'UklGRiIAAABXRUJQ' from public.boards where slug = 'test1';
insert into public.posts (board_id, approved) select id, false from public.boards where slug = 'test1';
insert into public.app_secrets values ('teacher_key', public.cb_hash('test-teacher'));
select set_config('test.owner', jsonb_build_object(
  'role', 'authenticated', 'sub', user_id, 'session_id', id,
  'app_metadata', jsonb_build_object('provider', 'google'),
  'amr', jsonb_build_array(jsonb_build_object('method','oauth')))::text, true)
  from auth.sessions where user_id = '10000000-0000-0000-0000-000000000001';
select set_config('test.other', (current_setting('test.owner')::jsonb ||
  jsonb_build_object('sub', user_id, 'session_id', id))::text, true)
  from auth.sessions where user_id = '10000000-0000-0000-0000-000000000002';

-- 서버에서 권한을 확인하므로 화면에서 요청 값을 바꿔도 보호됩니다.
create function public.test_visitor() returns void language plpgsql as $$
declare
  data jsonb := public.get_board('test1');
begin
  assert data #>> '{board,is_admin}' = 'false';
  assert not ((data -> 'board') ? 'admin_topic');
  assert not ((data -> 'board') ? 'thumbnail');
  assert not has_table_privilege(current_user,'public.imported_board_cards','select');
  assert jsonb_array_length(data -> 'posts') = 0;
  begin
    perform public.teacher_boards(null);
    raise exception 'visitor saw board list';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.update_board('test1', null, '{"title":"visitor"}');
    raise exception 'visitor updated board';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.app_secrets set value_hash = 'changed';
    raise exception 'visitor changed owner';
  exception when insufficient_privilege then null;
  end;
end $$;
grant execute on function public.test_visitor() to authenticated, anon;

set local role anon;
select public.test_visitor();
do $$
begin
  assert not has_function_privilege('anon', 'public.is_google_owner()', 'execute');
  assert jsonb_array_length(public.teacher_boards('test-teacher')) = 135;
  assert public.get_board('test1', null, 'test-teacher') #>> '{board,is_admin}' = 'true';
  assert public.get_board('test1', null, 'test-board-1') #>> '{board,is_admin}' = 'true';
  assert public.get_board('test2', null, 'test-board-1') #>> '{board,is_admin}' = 'false';
end $$;

set local role authenticated;
select set_config('request.jwt.claims', current_setting('test.owner'), true);
select public.test_visitor();  -- 등록 전
reset role;
insert into public.app_secrets select 'google_owner', public.cb_hash(id::text)
  from auth.users where email = 'a@example.invalid';
set local role authenticated;
do $$
declare
  data jsonb := public.get_board('test1');
  list jsonb := public.teacher_boards(null);
begin
  assert public.is_google_owner();
  assert data #>> '{board,is_admin}' = 'true';
  assert (data -> 'board') ? 'admin_topic';
  assert jsonb_array_length(data -> 'posts') = 1;
  assert jsonb_array_length(list) = 135;
  assert exists (select 1 from jsonb_array_elements(list) e where e->>'slug'='test1'
    and e->>'thumbnail'='UklGRiIAAABXRUJQ' and (e->>'updated_at')::timestamptz='2024-11-01'::timestamptz);
  assert list #>> '{0,coverImage}' = 'https://example.invalid/image';
  assert list #>> '{0,author}' = 'A';
  assert list #>> '{0,updated_at}' is not null;
  assert not ((list -> 0) ?| array['admin_key_hash', 'admin_topic']);
  assert public.update_board('test1', null, '{"title":"changed"}') ->> 'title' = 'changed';
  begin
    perform public.teacher_boards('wrong-key');
    raise exception 'invalid teacher key accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 다른 사용자, 다른 인증 방식, 추가로 연결된 계정, 미확인 이메일, 만료·삭제된 세션
select set_config('request.jwt.claims', current_setting('test.other'), true);
select public.test_visitor();
select set_config('request.jwt.claims',
  (current_setting('test.owner')::jsonb || '{"app_metadata":{"provider":"email"}}')::text, true);
select public.test_visitor();
select set_config('request.jwt.claims',
  (current_setting('test.owner')::jsonb || '{"amr":[{"method":"password"}]}')::text, true);
select public.test_visitor();
select set_config('request.jwt.claims', current_setting('test.owner'), true);
reset role;
insert into auth.identities (user_id, provider) values (auth.uid(), 'github');
set local role authenticated;
select public.test_visitor();
reset role;
delete from auth.identities where provider = 'github';
update auth.identities set identity_data = identity_data - 'email_verified' where user_id = auth.uid();
set local role authenticated;
select public.test_visitor();
reset role;
update auth.identities set identity_data = identity_data || '{"email_verified":true}' where user_id = auth.uid();
update auth.sessions set not_after = now() - interval '1 minute';
set local role authenticated;
select public.test_visitor();
reset role;
delete from auth.sessions where user_id = auth.uid();
set local role authenticated;
select public.test_visitor();
rollback;
