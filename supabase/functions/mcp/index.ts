// 우리 보드 MCP 서버 (Supabase Edge Function)
// Claude 설정 > 커넥터 > 사용자 지정 커넥터 추가에 아래 주소를 넣어요:
//   https://<프로젝트>.supabase.co/functions/v1/mcp?key=<MCP_TOKEN>
// 필요한 비밀 값(Edge Function Secrets): MCP_TOKEN, SITE_URL
// SUPABASE_DB_URL은 Supabase가 자동으로 넣어 줘요.

import postgres from 'npm:postgres@3.4.5';
import { callTool, ToolError, TOOLS } from './tools.ts';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_TOKEN = Deno.env.get('MCP_TOKEN') ?? '';
const SITE_URL = Deno.env.get('SITE_URL') ?? '';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { prepare: false, max: 3, idle_timeout: 20 });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const INSTRUCTIONS =
  '우리 보드는 학급과 교사 연수에서 쓰는 실시간 게시판이에요. 보드를 만들거나 글을 올리면 참가자 화면에 바로 떠요. ' +
  '보드는 slug나 보드 주소로 가리켜요. 관리자 링크(?k=)는 선생님만 써야 하니 학생용 안내에 넣지 마세요.';

function json(body: unknown, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// deno-lint-ignore no-explicit-any
async function handle(msg: any) {
  const id = msg?.id;
  const isNotification = id === undefined || id === null;
  const reply = (result: unknown) => (isNotification ? null : { jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message } });

  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid Request');

  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'class-board', title: '우리 보드', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = msg.params?.name;
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const out = await callTool(sql, SITE_URL, name, msg.params?.arguments ?? {});
        const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
        return reply({ content: [{ type: 'text', text }] });
      } catch (e) {
        const message = e instanceof ToolError ? e.message : `처리하지 못했어요: ${(e as Error).message}`;
        if (!(e instanceof ToolError)) console.error(e);
        return reply({ content: [{ type: 'text', text: message }], isError: true });
      }
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const url = new URL(req.url);
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const given = url.searchParams.get('key') ?? bearer;
  if (!MCP_TOKEN) return json({ error: 'MCP_TOKEN 비밀 값이 설정되지 않았어요.' }, 500);
  if (!sameSecret(given, MCP_TOKEN)) return json({ error: 'unauthorized' }, 401);

  if (req.method !== 'POST') {
    return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handle(body);
  return out ? json(out) : new Response(null, { status: 202, headers: CORS });
});
