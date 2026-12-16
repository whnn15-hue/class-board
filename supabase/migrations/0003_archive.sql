-- 우리 보드 3차: 보관 파일(드라이브나 내 컴퓨터에 저장한 보드)을 다시 보드로 불러오기
--
-- 화면이 보관 파일 속 사진을 먼저 새 보드 폴더(<보드 id>/...)에 올린 다음,
-- 사진 주소로 바꾼 내용을 import_board 한 번으로 넘겨요.
-- 반응 수와 투표 수는 누가 눌렀는지 기록이 없어서 0부터 다시 시작해요.

create or replace function public.cb_num(t text)
returns double precision language plpgsql immutable
as $$
begin
  return t::double precision;
exception when others then
  return null;
end $$;

create or replace function public.cb_time(t text)
returns timestamptz language plpgsql stable
as $$
begin
  return t::timestamptz;
exception when others then
  return null;
end $$;

create or replace function public.import_board(p_data jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  bj jsonb := p_data -> 'board';
  v_id uuid;
  v_slug text;
  v_key text := encode(extensions.gen_random_bytes(18), 'hex');
  b public.boards;
  s jsonb;
  p jsonb;
  c jsonb;
  v_new uuid;
  v_smap jsonb := '{}'::jsonb;
  v_pmap jsonb := '{}'::jsonb;
  v_lat double precision;
  v_lng double precision;
  v_i integer := 0;
begin
  if jsonb_typeof(bj) is distinct from 'object' then
    raise exception '보관 파일이 올바르지 않아요.' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_data -> 'posts', '[]'::jsonb)) > 3000
     or jsonb_array_length(coalesce(p_data -> 'comments', '[]'::jsonb)) > 10000
     or jsonb_array_length(coalesce(p_data -> 'sections', '[]'::jsonb)) > 100 then
    raise exception '보관 파일이 너무 커요.' using errcode = '22023';
  end if;

  begin
    v_id := coalesce(nullif(p_data ->> 'id', '')::uuid, gen_random_uuid());
  exception when others then
    v_id := gen_random_uuid();
  end;
  if exists (select 1 from public.boards where id = v_id) then
    raise exception '이미 있는 보드예요. 다시 불러와 주세요.' using errcode = '23505';
  end if;

  loop
    v_slug := lower(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=', 'xyz'), 1, 10));
    exit when not exists (select 1 from public.boards where slug = v_slug);
  end loop;

  insert into public.boards (id, slug, title, description, icon, layout, settings, admin_key_hash)
  values (
    v_id, v_slug,
    coalesce(nullif(public.cb_clip(bj ->> 'title', 200), ''), '불러온 보드'),
    public.cb_clip(bj ->> 'description', 1000),
    coalesce(nullif(public.cb_clip(bj ->> 'icon', 16), ''), '📌'),
    case when public.cb_valid_layout(bj ->> 'layout') then bj ->> 'layout' else 'wall' end,
    case when jsonb_typeof(bj -> 'settings') = 'object' then bj -> 'settings' else '{}'::jsonb end,
    public.cb_hash(v_key)
  )
  returning * into b;

  for s in select * from jsonb_array_elements(coalesce(p_data -> 'sections', '[]'::jsonb)) loop
    v_i := v_i + 1;
    insert into public.sections (board_id, title, position)
    values (b.id, coalesce(nullif(public.cb_clip(s ->> 'title', 200), ''), '섹션'),
            coalesce(public.cb_num(s ->> 'position'), v_i))
    returning id into v_new;
    if coalesce(s ->> 'id', '') <> '' then
      v_smap := v_smap || jsonb_build_object(s ->> 'id', v_new);
    end if;
  end loop;

  if b.layout in ('columns', 'rows') and not exists (select 1 from public.sections where board_id = b.id) then
    insert into public.sections (board_id, title, position) values (b.id, '섹션 1', 1);
  end if;

  for p in select * from jsonb_array_elements(coalesce(p_data -> 'posts', '[]'::jsonb)) loop
    v_lat := public.cb_num(p ->> 'lat');
    v_lng := public.cb_num(p ->> 'lng');
    insert into public.posts (board_id, section_id, title, body, attachment, color, author_name, author_avatar,
                              approved, position, x, y, lat, lng, place, pinned, publish_at, created_at)
    values (
      b.id,
      nullif(v_smap ->> coalesce(p ->> 'section_id', ''), '')::uuid,
      public.cb_clip(p ->> 'title', 200),
      public.cb_clip(p ->> 'body', 5000),
      public.cb_clean_attachment(p -> 'attachment'),
      public.cb_clean_color(p ->> 'color'),
      public.cb_clip(p ->> 'author_name', 40),
      case when coalesce(p ->> 'author_avatar', '') ~ '^https://' then public.cb_clip(p ->> 'author_avatar', 500) else '' end,
      coalesce((p ->> 'approved')::boolean, true),
      coalesce(public.cb_num(p ->> 'position'), extract(epoch from now())),
      public.cb_num(p ->> 'x'),
      public.cb_num(p ->> 'y'),
      case when v_lat between -90 and 90 then v_lat end,
      case when v_lng between -180 and 180 then v_lng end,
      public.cb_clip(p ->> 'place', 200),
      coalesce((p ->> 'pinned')::boolean, false),
      public.cb_time(p ->> 'publish_at'),
      coalesce(public.cb_time(p ->> 'created_at'), now())
    )
    returning id into v_new;
    if coalesce(p ->> 'id', '') <> '' then
      v_pmap := v_pmap || jsonb_build_object(p ->> 'id', v_new);
    end if;
  end loop;

  -- 캔버스 연결선은 새 글 번호로 다시 이어요.
  for p in select * from jsonb_array_elements(coalesce(p_data -> 'posts', '[]'::jsonb)) loop
    if coalesce(p ->> 'connect_to', '') <> '' and v_pmap ? (p ->> 'connect_to') and v_pmap ? (p ->> 'id') then
      update public.posts set connect_to = (v_pmap ->> (p ->> 'connect_to'))::uuid
       where id = (v_pmap ->> (p ->> 'id'))::uuid;
    end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p_data -> 'comments', '[]'::jsonb)) loop
    if v_pmap ? coalesce(c ->> 'post_id', '') and coalesce(trim(c ->> 'body'), '') <> '' then
      insert into public.comments (post_id, board_id, author_name, author_avatar, body, created_at)
      values ((v_pmap ->> (c ->> 'post_id'))::uuid, b.id,
              public.cb_clip(c ->> 'author_name', 40),
              case when coalesce(c ->> 'author_avatar', '') ~ '^https://' then public.cb_clip(c ->> 'author_avatar', 500) else '' end,
              public.cb_clip(c ->> 'body', 1000),
              coalesce(public.cb_time(c ->> 'created_at'), now()));
    end if;
  end loop;

  select * into b from public.boards where id = b.id;
  return jsonb_build_object('slug', b.slug, 'admin_key', v_key, 'board', public.cb_board_json(b));
end $$;

revoke execute on function public.cb_num(text), public.cb_time(text) from public, anon, authenticated;
revoke execute on function public.import_board(jsonb) from public;
grant execute on function public.import_board(jsonb) to anon, authenticated;
