import {
  digest,
  endpoint,
  googleID,
  mac,
  plain,
  requireThat,
  rpc,
  type Settings,
  timed,
  uuid,
  valid,
} from "./core.ts";
export const clientId = Deno.env.get("DRIVE_CLIENT_ID")?.trim() || "";
const clientSecret = Deno.env.get("DRIVE_CLIENT_SECRET")?.trim() || "";
export const configured = !!clientId && !!clientSecret;
const api = "https://www.googleapis.com/drive/v3";
const scope = "https://www.googleapis.com/auth/drive.file";
const redirect = endpoint + "/callback";
const folderType = "application/vnd.google-apps.folder";
let cached: {
  sub: string;
  hash: string;
  folder: string;
  token: string;
  until: number;
} | undefined;
async function oauth(fields: Record<string, string>) {
  requireThat(configured, 503, "configure");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    body: new URLSearchParams({
      ...fields,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  requireThat(r.ok, 503, "reconnect");
  const result = await r.json();
  requireThat(typeof result.access_token === "string", 503, "reconnect");
  return result;
}
async function google(token: string, url: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + token);
  const res = await fetch(url, { ...options, headers, redirect: "error" });
  if (res.status === 401) cached = undefined;
  if (res.status === 416) return res;
  requireThat(
    res.ok,
    res.status === 404 ? 404 : res.status === 429 ? 429 : 502,
    "drive_issue",
  );
  return res;
}
async function identify(token: string, cfg: Settings) {
  const r = await google(
    token,
    "https://www.googleapis.com/oauth2/v3/userinfo",
  );
  const user = await r.json();
  requireThat(
    user.email_verified === true && typeof user.sub === "string" &&
      typeof user.email === "string" &&
      await digest(user.email.trim().toLowerCase()) === cfg.account_hash &&
      (!cfg.subject_id || cfg.subject_id === user.sub),
    403,
    "wrong_account",
  );
  return user.sub as string;
}
export async function access(cfg: Settings) {
  requireThat(cfg.enabled && cfg.folder_id && cfg.subject_id, 503, "inactive");
  if (
    cached?.sub === cfg.subject_id && cached.hash === cfg.account_hash &&
    cached.folder === cfg.folder_id && cached.until > Date.now()
  ) return cached.token;
  const refresh = await rpc<string>("drive_credential");
  requireThat(refresh, 503, "reconnect");
  const data = await oauth({
    grant_type: "refresh_token",
    refresh_token: refresh,
  });
  await identify(data.access_token, cfg);
  cached = {
    sub: cfg.subject_id,
    hash: cfg.account_hash,
    folder: cfg.folder_id,
    token: data.access_token,
    until: Date.now() +
      1000 * Math.max(0, Math.min(3500, Number(data.expires_in) - 90)),
  };
  return cached.token;
}
async function verifier(state: string) {
  return await mac("oauth-pkce:" + state);
}
export async function connect(cfg: Settings) {
  if (!cfg?.account_hash) {
    return plain("관리자가 먼저 학교 저장소 계정을 지정해야 해요.", 503);
  }
  if (!configured) {
    const missing = [
      !clientId && "DRIVE_CLIENT_ID  ←  클라이언트 ID",
      !clientSecret && "DRIVE_CLIENT_SECRET  ←  클라이언트 보안 비밀",
    ].filter(Boolean);
    const project = new URL(endpoint).hostname.split(".")[0];
    return plain(
      [
        "Google 로그인 전에 Supabase에서 다음 항목을 설정해 주세요.",
        ...missing,
        "",
        "1. Google Cloud에서 웹 애플리케이션용 OAuth 클라이언트를 여세요.",
        "https://console.cloud.google.com/auth/clients",
        "기존 로그인 주소는 유지하고 아래 주소를 승인된 리디렉션 URI에 추가하세요.",
        redirect,
        "",
        "2. 같은 클라이언트에서 발급한 값을 Edge Functions → Secrets에 저장하세요.",
        "https://supabase.com/dashboard/project/" + project +
        "/functions/secrets",
        "계정 로그인 비밀번호는 필요 없어요. 보안 비밀은 채팅에 보내지 마세요.",
        "",
        "3. 저장한 뒤 이 페이지를 새로고침하고 지정한 학교 계정을 선택하세요.",
      ].join("\n"),
      503,
    );
  }
  const nonce = crypto.randomUUID(),
    state = nonce + "." + await timed(nonce, "oauth", 600);
  const challenge = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(await verifier(state)),
        ),
      ),
    ),
  ).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: "openid email " + scope,
    access_type: "offline",
    prompt: "select_account consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: "https://accounts.google.com/o/oauth2/v2/auth?" + query,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export async function callback(cfg: Settings, q: URLSearchParams) {
  const state = q.get("state") || "",
    nonce = state.slice(0, 36),
    code = q.get("code") || "";
  requireThat(
    cfg?.account_hash && uuid.test(nonce) && state[36] === "." &&
      await valid(nonce, "oauth", state.slice(37)) && code,
    403,
    "bad_state",
  );
  const issued = await oauth({
    grant_type: "authorization_code",
    redirect_uri: redirect,
    code,
    code_verifier: await verifier(state),
  });
  requireThat(
    issued.scope?.split(" ").includes(scope) && issued.refresh_token,
    403,
    "missing_permission",
  );
  const sub = await identify(issued.access_token, cfg);
  const test = await oauth({
    grant_type: "refresh_token",
    refresh_token: issued.refresh_token,
  });
  const token = test.access_token;
  requireThat(await identify(token, cfg) === sub, 403, "wrong_account");
  // 새 폴더는 로그인한 사용자의 내 드라이브에만 생성하고 공유 권한은 추가하지 않습니다.
  const about =
    await (await google(token, api + "/about?fields=storageQuota,user(me)"))
      .json();
  requireThat(about.user?.me, 403, "wrong_account");
  const quota = about.storageQuota || {};
  if (quota.limit) {
    requireThat(Number(quota.limit) > Number(quota.usage), 507, "full");
  }
  let folder = cfg.folder_id;
  if (!folder) {
    const newFolder = await (await google(
      token,
      api + "/files?fields=id&ignoreDefaultVisibility=true",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "우리 보드 첨부파일",
          mimeType: folderType,
          parents: ["root"],
          appProperties: { purpose: "class-board-media" },
        }),
      },
    )).json();
    folder = newFolder.id;
  }
  requireThat(folder && googleID.test(folder), 502);
  await checkFolder(token, folder);
  requireThat(
    await rpc<boolean>("drive_activate", {
      p_hash: cfg.account_hash,
      p_subject: sub,
      p_folder: folder,
      p_refresh: issued.refresh_token,
    }),
    409,
    "state_changed",
  );
  cached = undefined;
  return plain(
    "학교 Google Drive를 연결했어요. 첨부파일은 ‘우리 보드 첨부파일’ 폴더에 저장돼요. 창을 닫고 우리 보드로 돌아가세요.",
  );
}
async function checkFolder(token: string, folder: string) {
  requireThat(googleID.test(folder), 403, "folder_private");
  const meta = await (await google(
    token,
    api + "/files/" + folder +
      "?fields=trashed,ownedByMe,mimeType,shared,capabilities(canAddChildren)",
  )).json();
  requireThat(
    meta.trashed === false && meta.mimeType === folderType,
    403,
    "folder_missing",
  );
  requireThat(meta.ownedByMe === true, 403, "folder_owner");
  requireThat(meta.shared === false, 403, "folder_shared");
  requireThat(meta.capabilities?.canAddChildren === true, 403, "folder_write");
}
export async function startUpload(
  cfg: Settings,
  id: string,
  mime: string,
  ext: string,
  size: number,
  knownID?: string | null,
) {
  const token = await access(cfg);
  // A folder can become shared after authorization. Check before sending any bytes.
  await checkFolder(token, cfg.folder_id!);
  const driveId = knownID ||
    (await (await google(token, api + "/files/generateIds?count=1&space=drive"))
      .json()).ids[0];
  requireThat(googleID.test(driveId), 502);
  const res = await google(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&ignoreDefaultVisibility=true&fields=id,size,sha256Checksum,shared,ownedByMe,parents",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mime,
        "X-Upload-Content-Length": String(size),
      },
      body: JSON.stringify({
        id: driveId,
        name: id + "." + ext,
        mimeType: mime,
        parents: [cfg.folder_id],
        appProperties: { classBoardID: id },
      }),
    },
  );
  const location = res.headers.get("location");
  requireThat(
    location && new URL(location).origin === "https://www.googleapis.com" &&
      new URL(location).pathname === "/upload/drive/v3/files",
    502,
    "session_failed",
  );
  return { driveId, location };
}
export async function send(
  cfg: Settings,
  location: string,
  mime: string,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const token = await access(cfg);
  const res = await google(token, location, {
    method: "PUT",
    headers: { "Content-Type": mime },
    body: bytes,
  });
  return await res.json();
}
export async function metadata(cfg: Settings, id: string) {
  requireThat(googleID.test(id));
  return await (await google(
    await access(cfg),
    api + "/files/" + id +
      "?fields=id,trashed,parents,ownedByMe,shared,mimeType,appProperties,size,sha256Checksum",
  )).json();
}
export async function media(cfg: Settings, id: string, range: string | null) {
  requireThat(googleID.test(id));
  return await google(await access(cfg), api + "/files/" + id + "?alt=media", {
    headers: range ? { Range: range } : {},
  });
}
export async function space(cfg: Settings) {
  const response = await google(
    await access(cfg),
    api + "/about?fields=storageQuota",
  );
  return (await response.json()).storageQuota;
}
