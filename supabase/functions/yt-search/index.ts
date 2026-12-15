// 유튜브 검색: 서버에 YOUTUBE_API_KEY가 있을 때만 동작해요.
// 키는 화면(브라우저)에 절대 보내지 않고, 결과만 돌려줘요.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'GET') return json({ error: 'GET만 돼요.' }, 405);
  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (!key) return json({ error: '유튜브 검색이 아직 연결되지 않았어요.' }, 501);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 100);
  if (!q) return json({ items: [] });
  const u = new URL('https://www.googleapis.com/youtube/v3/search');
  u.searchParams.set('part', 'snippet');
  u.searchParams.set('type', 'video');
  u.searchParams.set('maxResults', '18');
  u.searchParams.set('safeSearch', 'strict');
  u.searchParams.set('regionCode', 'KR');
  u.searchParams.set('relevanceLanguage', 'ko');
  u.searchParams.set('q', q);
  u.searchParams.set('key', key);
  const r = await fetch(u);
  if (!r.ok) return json({ error: '유튜브 검색이 잠시 안 돼요.' }, 502);
  const d = await r.json();
  const items = (d.items || [])
    .filter((x: any) => x.id?.videoId)
    .map((x: any) => ({
      id: x.id.videoId,
      title: x.snippet?.title || '',
      channel: x.snippet?.channelTitle || '',
      thumb: x.snippet?.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${x.id.videoId}/mqdefault.jpg`,
    }));
  return json({ items }, 200);
});
