// 우리 보드 저장 공간 정리 (Supabase Edge Function, 누구나 부를 수 있음)
//
// 어떤 글이나 보드에서도 쓰지 않는 파일만 지워요.
//  - ?board=<보드 id>: 그 보드가 이미 지워졌으면 그 보드 폴더의 안 쓰는 파일은 바로 지워요.
//  - 전체 정리(올린 지 하루가 지났는데 아무 데서도 안 쓰는 파일)는 기본으로 꺼져 있어요.
//    복제한 보드의 첨부를 옮기는 동안 아직 글에 연결되지 않은 파일이 지워지면 안 되기 때문이에요.
//    켜려면 Supabase 함수 비밀 값 CLEANUP_SWEEP=on 을 넣어요.
// 다른 보드로 복사한 글이 같은 사진을 쓰고 있으면 지우지 않아요.
// GitHub Actions가 며칠마다 불러서, Supabase가 잠들지 않게 깨워 두는 일도 해요.
//
// 필요한 값은 Supabase가 자동으로 넣어 줘요: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL

import postgres from 'npm:postgres@3.4.5';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { prepare: false, max: 2, idle_timeout: 20 });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const SWEEP = Deno.env.get('CLEANUP_SWEEP') === 'on';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  let board = url.searchParams.get('board') ?? '';
  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.board === 'string') board = body.board;
  }
  if (board && !UUID.test(board)) return json({ error: '보드 번호가 올바르지 않아요.' }, 400);

  try {
    const rows = await sql<{ name: string }[]>`
      select o.name from storage.objects o
       where o.bucket_id = 'uploads'
         and ((${SWEEP}::boolean and o.created_at < now() - interval '1 day')
              or (${board || null}::uuid is not null
                  and o.name like ${board} || '/%'
                  and not exists (select 1 from public.boards b where b.id = ${board || null}::uuid)))
         and not exists (select 1 from public.posts p where strpos(coalesce(p.attachment::text, ''), o.name) > 0)
         and not exists (select 1 from public.boards b where strpos(b.settings::text, o.name) > 0)
       order by o.created_at
       limit 1000`;
    const names = rows.map((r) => r.name);
    let removed = 0;
    for (let i = 0; i < names.length; i += 100) {
      const chunk = names.slice(i, i + 100);
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/uploads`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: chunk }),
      });
      if (!r.ok) return json({ error: '파일을 지우지 못했어요.', status: r.status, detail: (await r.text()).slice(0, 200), removed }, 502);
      const done = await r.json().catch(() => []);
      removed += Array.isArray(done) ? done.length : 0;
    }
    const [usage] = await sql<{ files: number; bytes: number; boards: number }[]>`
      select (select count(*)::int from storage.objects where bucket_id = 'uploads') as files,
             (select coalesce(sum((metadata ->> 'size')::bigint), 0)::float8 from storage.objects where bucket_id = 'uploads') as bytes,
             (select count(*)::int from public.boards) as boards`;
    return json({ removed, sweep: SWEEP, ...usage });
  } catch (e) {
    console.error(e);
    return json({ error: '정리하지 못했어요.' }, 500);
  }
});
