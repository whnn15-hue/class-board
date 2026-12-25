import { Failure, json, plain, requireThat, settings, uuid } from "./core.ts";
import { callback, configured, connect } from "./google.ts";
import { importFile, preview, readFile, upload } from "./storage.ts";

const errors: Record<string, string> = {
  wrong_account:
    "지정한 학교 Google 계정만 연결할 수 있어요. 계정을 다시 선택해 주세요.",
  configure: "Google OAuth 설정을 먼저 완료해 주세요.",
  bad_state:
    "요청이 만료되었거나 취소됐어요. 연결을 처음부터 다시 시작해 주세요.",
  missing_permission:
    "앱이 만든 파일의 관리 권한과 오프라인 사용 승인이 필요해요.",
  reconnect: "학교 계정 연결을 다시 승인해 주세요.",
  full: "학교 드라이브에 빈 공간이 없어요.",
  folder_private: "보관 폴더의 소유권, 비공개 설정, 쓰기 권한을 확인해 주세요.",
  folder_missing: "저장 폴더가 휴지통에 있거나 폴더 상태를 확인할 수 없어요.",
  folder_owner: "학교 계정이 보관 폴더의 소유자인지 확인해 주세요.",
  folder_shared:
    "보관 폴더의 비공개 상태를 확인할 수 없어요. 학교 계정의 기본 공유 설정을 확인해 주세요.",
  folder_write: "학교 계정에 보관 폴더에 파일을 추가할 권한이 없어요.",
  drive_issue: "학교 계정의 Drive API와 저장 권한을 확인해 주세요.",
};
async function route(req: Request, path: string, q: URLSearchParams) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  const cfg = await settings();
  if (req.method === "GET") {
    if (path === "/status") {
      requireThat(!cfg?.enabled || configured, 503, "configure");
      return json({
        enabled: !!cfg?.enabled,
        configured: !!cfg?.account_hash && configured,
      });
    }
    if (path === "/connect") return connect(cfg);
    if (path === "/callback") return callback(cfg, q);
  }
  requireThat(cfg?.enabled && configured, 503, "inactive");
  if (req.method === "POST") {
    if (path === "/upload") return upload(req, cfg, q.get("board") || "");
    if (path === "/preview") return preview(req);
    const imp = /^\/import\/(space|start|finish)$/.exec(path);
    if (imp) return importFile(req, cfg, imp[1]);
  }
  const match = /^\/file\/([^/]+)\/media\.([a-z0-9]{1,12})$/.exec(path);
  if (match && uuid.test(match[1]) && ["GET", "HEAD"].includes(req.method)) {
    return readFile(req, cfg, match[1], match[2], q);
  }
  throw new Failure(404, "not_found");
}
export async function handler(req: Request) {
  const url = new URL(req.url);
  const path = url.pathname.replace(
    /^(?:\/functions\/v1)?\/drive-media(?=\/)/,
    "",
  );
  let res: Response;
  try {
    res = await route(req, path, url.searchParams);
  } catch (e) {
    const f = e instanceof Failure
      ? e
      : new Failure(503, "service_unavailable");
    res = path === "/callback" || path === "/connect"
      ? plain(errors[f.reason] || "연결 설정을 확인해 주세요.", f.status)
      : json({ error: f.reason }, f.status);
  }
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "HEAD,GET,POST,OPTIONS");
  res.headers.set(
    "Access-Control-Allow-Headers",
    "authorization,apikey,content-type,range,x-board-admin,x-board-restore",
  );
  res.headers.set(
    "Access-Control-Expose-Headers",
    "Content-Range,Accept-Ranges,Content-Length",
  );
  return res;
}
if (import.meta.main) Deno.serve(handler);
