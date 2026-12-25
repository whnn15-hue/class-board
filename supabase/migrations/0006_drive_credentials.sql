-- 저장소 계정은 사이트 관리자와 별개입니다. 전환 시 기존 파일의 소유권은 바뀌지 않습니다.
-- 대상은 운영자가 별도로 지정하며 전체 이메일이나 비밀키를 코드에 넣지 않습니다.
create extension if not exists supabase_vault with schema vault;
create table if not exists public.drive_settings (
  singleton boolean primary key default true check (singleton),
  account_hash text not null check (account_hash ~ '^[a-f0-9]{64}$'),
  subject_id text,
  folder_id text,
  secret_id uuid,
  enabled boolean not null default false,
  import_key_hash text check (import_key_hash ~ '^[a-f0-9]{64}$'),
  import_until timestamptz,
  check (not enabled or (subject_id is not null and folder_id is not null and secret_id is not null))
);
alter table public.drive_settings enable row level security;
revoke all on public.drive_settings from public, anon, authenticated, service_role;
grant select (enabled, account_hash, subject_id, folder_id, import_key_hash, import_until)
  on public.drive_settings to service_role;

create or replace function public.drive_activate(
 p_hash text, p_subject text, p_folder text, p_refresh text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
 cfg public.drive_settings;
 secret uuid;
begin
 select * into cfg from public.drive_settings where singleton for update;
 if not found or p_hash is distinct from cfg.account_hash or
    coalesce(length(p_refresh),0) < 16 or coalesce(length(trim(p_subject)),0) = 0 or
    coalesce(p_folder,'') !~ '^[a-zA-Z0-9_-]{8,160}$' or
    (cfg.subject_id is not null and cfg.subject_id is distinct from p_subject) or
    (cfg.folder_id is not null and cfg.folder_id is distinct from p_folder) then
   return false;
 end if;
 secret := cfg.secret_id;
 if secret is null then
   secret := vault.create_secret(p_refresh);
 else
   perform vault.update_secret(secret, p_refresh);
 end if;
 update public.drive_settings set subject_id=p_subject, folder_id=p_folder, secret_id=secret,
   enabled=true where singleton;
 return true;
end $$;
create or replace function public.drive_credential()
returns text language sql security definer set search_path = '' as $$
 select s.decrypted_secret from vault.decrypted_secrets s
 join public.drive_settings c on c.secret_id=s.id and c.enabled and c.singleton
$$;
revoke execute on function public.drive_activate(text,text,text,text), public.drive_credential()
 from public, anon, authenticated;
grant execute on function public.drive_activate(text,text,text,text), public.drive_credential()
 to service_role;
