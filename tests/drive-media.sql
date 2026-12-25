-- 이 테스트는 로컬의 비어 있는 일회용 PostgreSQL DB에서만 실행합니다.
-- psql -d class_board_test -f tests/drive-media.sql
\set ON_ERROR_STOP on
begin;
create schema extensions;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text);
create role anon;
create role authenticated;
create role service_role bypassrls;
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

insert into public.boards (id, slug, settings, admin_key_hash) values
 ('00000000-0000-4000-a000-000000000001', 'open', '{}', public.cb_hash('teacher-one')),
 ('00000000-0000-4000-a000-000000000002', 'other', '{"frozen":true}', public.cb_hash('teacher-two'));
insert into public.imported_board_cards (board_id, source_modified_at)
  select id, now() from public.boards where slug = 'open';
\ir ../supabase/migrations/0005_drive_media.sql
insert into public.drive_boards (board_id) select id from public.boards where slug = 'other';
insert into public.app_secrets values ('teacher_key', public.cb_hash('test-school-teacher'));

-- 1. 방문자에게는 Drive ID와 예약·공개 판정 함수가 노출되면 안 됩니다.
do $$
declare r text;
begin
  assert (select relrowsecurity from pg_class where oid = 'public.drive_media'::regclass);
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_any_column_privilege(r, 'public.drive_media', 'select,insert,update');
    assert not has_any_column_privilege(r, 'public.drive_boards', 'select,insert,update');
    assert not has_table_privilege(r, 'public.drive_boards', 'delete');
    assert not has_function_privilege(r, 'public.drive_enroll_owner_board()', 'execute');
    assert not has_function_privilege(r, 'public.drive_reserve(uuid,uuid,text,bigint,boolean)', 'execute');
    assert not has_function_privilege(r, 'public.drive_readable(uuid)', 'execute');
    assert not has_function_privilege(r, 'public.drive_has_reference(uuid,boolean,text,text)', 'execute');
    assert has_function_privilege(r, 'public.drive_can_upload(uuid,text)', 'execute');
    assert has_function_privilege(r, 'public.drive_can_preview(uuid,text,text)', 'execute');
  end loop;
  assert not has_column_privilege('service_role', 'public.drive_media', 'board_id','update');
end $$;

set local role anon;
do $$
declare
  created jsonb := public.create_board('학생이 만든 보드');
  untrusted uuid := (created #>> '{board,id}')::uuid;
begin
  assert not public.drive_can_upload(untrusted);
  assert not public.drive_can_upload(untrusted, created ->> 'admin_key');
  assert public.drive_can_upload(untrusted, 'test-school-teacher');
  assert not public.drive_can_upload(untrusted);
  begin
    insert into public.drive_boards (board_id) values (untrusted);
    raise exception 'Student self-enrolled a board';
  exception when insufficient_privilege then null;
  end;
  assert public.drive_can_upload('00000000-0000-4000-a000-000000000001');
  assert not public.drive_can_upload('00000000-0000-4000-a000-000000000002');
  assert not public.drive_can_upload('00000000-0000-4000-a000-000000000002','teacher-one');
  assert public.drive_can_upload('00000000-0000-4000-a000-000000000002','teacher-two');
  assert not public.drive_can_upload(gen_random_uuid());
end $$;
reset role;
update public.boards set settings = '{"loginRequired":true}' where slug = 'other';
do $$
begin
  assert not public.drive_can_upload('00000000-0000-4000-a000-000000000002');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"30000000-0000-4000-a000-000000000001"}';
do $$
declare
  created jsonb := public.create_board('다른 계정의 보드');
begin
  assert public.drive_can_upload('00000000-0000-4000-a000-000000000002');
  assert not public.drive_can_upload((created #>> '{board,id}')::uuid, created ->> 'admin_key');
end $$;
reset role;
update public.boards set settings = '{"locked":true}' where slug = 'other';
do $$
begin
  assert not public.drive_can_upload('00000000-0000-4000-a000-000000000002');
end $$;
set local request.jwt.claims = '{}';

-- 등록한 Google 관리자 세션에서 만든 보드만 학생용 업로드 권한을 자동으로 얻습니다.
insert into auth.users (id, email, email_confirmed_at)
  values ('30000000-0000-4000-a000-000000000003', 'test@example.invalid', now());
insert into auth.identities (user_id,provider,identity_data)
  select id, 'google', jsonb_build_object('email',email,'email_verified',true) from auth.users;
insert into auth.sessions (id,user_id)
  select gen_random_uuid(), id from auth.users;
insert into public.app_secrets select 'google_owner', public.cb_hash(id::text) from auth.users;
select set_config('request.jwt.claims', jsonb_build_object(
    'role','authenticated','sub',user_id,'session_id',id,
    'app_metadata',jsonb_build_object('provider','google'),
    'amr',jsonb_build_array(jsonb_build_object('method','oauth')))::text,true)
  from auth.sessions;
set local role authenticated;
select set_config('test.board', public.create_board('선생님이 만든 보드') #>> '{board,id}', true);
set local request.jwt.claims = '{}';
set local role anon;
do $$
begin
  assert public.drive_can_upload(current_setting('test.board')::uuid);
end $$;
reset role;

-- 2. 일반 첨부는 보드가 있어야 합니다. 승인받은 보관 파일 복원은 보드보다 앞설 수 있습니다.
set local role service_role;
do $$
declare
  b uuid := '00000000-0000-4000-a000-000000000001';
  m uuid := '10000000-0000-4000-a000-000000000001';
  url text := 'https://test.supabase.co/functions/v1/drive-media/file/' || m::text || '/media.mp4';
begin
  assert not public.drive_reserve(m, gen_random_uuid(), 'video/mp4', 1);
  assert not public.drive_reserve(m, b, 'video/mp4', 0);
  assert not public.drive_reserve(m, b, 'video/mp4', 26214401);
  assert not public.drive_reserve(m, b, E'image/jpeg\ninvalid', 20);
  assert public.drive_reserve(m, b, 'video/mp4', 26214400);
  assert not public.drive_reserve(m, b, 'video/mp4', 8);
  assert public.drive_reserve(gen_random_uuid(), gen_random_uuid(), 'video/mp4', 500000000, true);
  assert not public.drive_readable(m);
  begin
    update public.drive_media set state = 'ready' where id = m;
    raise exception 'Ready without verified Drive ID and URL';
  exception when check_violation then null;
  end;
  begin
    update public.drive_media set drive_id = 'temp', media_url = url || '?preview=test', state = 'ready' where id = m;
    raise exception 'Preview token persisted';
  exception when check_violation then null;
  end;
  update public.drive_media set drive_id = 'drive-test', media_url = url, sha256 = repeat('a',64), state = 'ready' where id = m;
  assert found;
  assert not public.drive_readable(m);
end $$;
reset role;

-- 3. 승인 전·예약 글, 작성자와 관리자, 앨범, 댓글, 배경, 다른 보드와 삭제를 대조합니다.
do $$
declare
  b uuid := '00000000-0000-4000-a000-000000000001';
  other_board uuid := '00000000-0000-4000-a000-000000000002';
  m uuid := '10000000-0000-4000-a000-000000000001';
  url text := (select media_url from public.drive_media where id = m);
  author_token text := 'test-author-token-1234';
  post uuid;
begin
  assert not public.drive_can_preview(m, 'teacher-one');
  insert into public.posts (board_id, attachment)
    values (other_board, jsonb_build_object('type','video','url',url));
  assert not public.drive_readable(m);
  assert not public.drive_can_preview(m, 'teacher-two');
  insert into public.posts (board_id, approved, author_token_hash, attachment)
    values (b, false, public.cb_hash(author_token), jsonb_build_object('type','video','url',url))
    returning id into post;
  assert not public.drive_readable(m);
  assert not public.drive_can_preview(m);
  assert not public.drive_can_preview(m, null, 'another-user-token');
  assert public.drive_can_preview(m, null, author_token);
  assert public.drive_can_preview(m, 'teacher-one');
  update public.posts set approved = true, publish_at = now() + interval '1 hour' where id = post;
  assert not public.drive_readable(m);
  update public.posts set publish_at = now() - interval '1 hour' where id = post;
  assert public.drive_readable(m);
  update public.posts set attachment = jsonb_build_object('type','image','thumb',url) where id = post;
  assert public.drive_readable(m);
  update public.posts set attachment = jsonb_build_object('type','album','items',
      jsonb_build_array(jsonb_build_object('url','https://example.invalid'),jsonb_build_object('thumb',url))) where id = post;
  assert public.drive_readable(m);
  update public.posts set attachment = jsonb_build_object('type','album','items',
      jsonb_build_array(jsonb_build_object('url',url))) where id = post;
  assert public.drive_readable(m);
  update public.posts set attachment = null where id = post;
  assert not public.drive_readable(m);
  insert into public.comments (board_id, post_id, body) values (b,post,url || '?stale');
  assert not public.drive_readable(m);
  update public.comments set body = E'파일\n' || url where post_id = post;
  assert public.drive_readable(m);
  update public.posts set approved = false where id = post;
  assert not public.drive_readable(m);
  assert not public.drive_can_preview(m, null, author_token);
  assert public.drive_can_preview(m, 'teacher-one');
  delete from public.posts where id = post;
  assert not public.drive_can_preview(m, 'teacher-one');
  update public.boards set settings = jsonb_build_object('backgroundImage',url) where id = b;
  assert public.drive_readable(m);
  update public.boards set settings = jsonb_build_object('coverImage',url) where id = b;
  assert public.drive_readable(m);
  delete from public.boards where id = b;
  assert not public.drive_readable(m);
  assert not exists (select 1 from public.drive_boards where board_id = b);
  assert (select state from public.drive_media where id = m) = 'failed';
end $$;

-- 4. 보드별·전체 한도, 실패 횟수, 만료된 요청, 대량 이전 예외
do $$
declare
  b uuid := '00000000-0000-4000-a000-000000000002';
begin
  delete from public.drive_media;
  insert into public.drive_media(id,board_id,mime,size,state)
    select gen_random_uuid(), b, 'image/webp', 1, 'failed' from generate_series(1,399);
  assert public.drive_reserve(gen_random_uuid(), b, 'image/webp', 64);
  assert not public.drive_reserve(gen_random_uuid(), b, 'image/webp', 64);
  assert public.drive_reserve(gen_random_uuid(), b, 'image/webp', 64, true);
  update public.drive_media set created_at = now() - interval '11 minutes';
  assert public.drive_reserve(gen_random_uuid(), b, 'image/webp', 64);
  insert into public.drive_media(id,board_id,mime,size)
    select gen_random_uuid(), b, 'video/mp4', 26214400 from generate_series(1,40);
  assert not public.drive_reserve(gen_random_uuid(), b, 'video/mp4', 26214400);
  update public.drive_media set board_id = gen_random_uuid();
  assert public.drive_reserve(gen_random_uuid(), b, 'video/mp4', 26214400);
  insert into public.drive_media(id,board_id,mime,size)
    select gen_random_uuid(), gen_random_uuid(), 'video/mp4', 26214400 from generate_series(1,82);
  assert not public.drive_reserve(gen_random_uuid(), b, 'video/mp4', 26214400);
  assert public.drive_reserve(gen_random_uuid(), b, 'video/mp4', 26214400, true);
end $$;
rollback;
