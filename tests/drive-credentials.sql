-- Vault가 설치된 로컬 Supabase 테스트 DB에서만 실행합니다.
-- psql -d class_board_test -f tests/drive-credentials.sql
-- 이 테스트에는 실제 계정이나 인증 정보가 필요하지 않습니다.
\set ON_ERROR_STOP on
begin;
\ir ../supabase/migrations/0006_drive_credentials.sql

do $$
declare
  r text;
begin
  if exists (select 1 from public.drive_settings) then
    raise exception '빈 저장소 설정을 갖춘 로컬 테스트 DB에서 실행해 주세요.';
  end if;
  assert (select relrowsecurity from pg_class where oid = 'public.drive_settings'::regclass);
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_any_column_privilege(r, 'public.drive_settings', 'select,insert,update');
    assert not has_table_privilege(r, 'public.drive_settings', 'delete');
    assert not has_function_privilege(r, 'public.drive_activate(text,text,text,text)', 'execute');
    assert not has_function_privilege(r, 'public.drive_credential()', 'execute');
  end loop;
  assert not has_any_column_privilege('service_role', 'public.drive_settings', 'insert,update');
  assert not has_column_privilege('service_role', 'public.drive_settings', 'secret_id', 'select');
  assert has_column_privilege('service_role', 'public.drive_settings', 'account_hash', 'select');
  assert has_column_privilege('service_role', 'public.drive_settings', 'enabled', 'select');
end $$;

-- 설정을 만들기 전에 어떤 로그인도 먼저 저장소를 차지할 수 없습니다.
set local role service_role;
do $$
begin
  assert not public.drive_activate(repeat('a',64), '1001', 'folder_test', repeat('x',32));
  assert public.drive_credential() is null;
end $$;
reset role;
insert into public.drive_settings (account_hash) values (repeat('a',64));

-- 잘못된 계정과 누락된 값은 거부하고 저장소를 꺼 둡니다.
set local role service_role;
do $$
declare
  target text := repeat('a',64);
  wrong text := repeat('b',64);
  value_a text := repeat('x',32);
  value_b text := repeat('y',32);
begin
  assert not public.drive_activate(wrong, '1001', 'folder_test', value_a);
  assert not public.drive_activate(null, '1001', 'folder_test', value_a);
  assert not public.drive_activate(target, '', 'folder_test', value_a);
  assert not public.drive_activate(target, '   ', 'folder_test', value_a);
  assert not public.drive_activate(target, '1001', 'folder/test', value_a);
  assert not public.drive_activate(target, '1001', 'folder_test', null);
  assert not public.drive_activate(target, '1001', 'folder_test', 'short');
  assert not (select enabled from public.drive_settings);
  assert public.drive_credential() is null;

  -- 처음 연결할 때 vault.create_secret, 재연결할 때 vault.update_secret을 호출합니다.
  assert public.drive_activate(target, '1001', 'folder_test', value_a);
  assert (select enabled and subject_id = '1001' and folder_id = 'folder_test' from public.drive_settings);
  assert public.drive_credential() = value_a;
  assert not public.drive_activate(wrong, '1001', 'folder_test', value_b);
  assert not public.drive_activate(target, '2002', 'folder_test', value_b);
  assert not public.drive_activate(target, '1001', 'folder_other', value_b);
  assert public.drive_credential() = value_a;
  assert public.drive_activate(target, '1001', 'folder_test', value_b);
  assert public.drive_credential() = value_b;
end $$;

-- 비활성화하거나 다른 계정으로 연결을 시도하면 토큰을 내주지 않습니다.
reset role;
update public.drive_settings set enabled = false;
set local role service_role;
do $$
begin
  assert public.drive_credential() is null;
  assert not public.drive_activate(repeat('b',64), '2002', 'folder_other', repeat('z',32));
  assert public.drive_credential() is null;
end $$;
rollback;
