export class Failure extends Error {
  constructor(readonly status: number, readonly reason: string) {
    super(reason);
  }
}
export function requireThat(
  test: unknown,
  status = 400,
  reason = "invalid_request",
): asserts test {
  if (!test) throw new Failure(status, reason);
}
const encoder = new TextEncoder();
function hex(d: ArrayBuffer) {
  return [...new Uint8Array(d)].map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
export async function digest(v: string | Uint8Array<ArrayBuffer>) {
  return hex(
    await crypto.subtle.digest(
      "SHA-256",
      typeof v === "string" ? encoder.encode(v) : v,
    ),
  );
}
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const extOK = /^[a-z0-9]{1,12}$/;
export const googleID = /^[a-zA-Z0-9_-]{8,160}$/;
export const base = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
export const endpoint = base + "/functions/v1/drive-media";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
export type Settings = {
  account_hash: string;
  enabled: boolean;
  subject_id?: string;
  folder_id?: string;
  import_key_hash?: string;
  import_until?: string;
};
export type FileRow = {
  id: string;
  drive_id: string | null;
  size: number;
  sha256: string;
  state: string;
  media_url: string;
  board_id: string;
  mime: string;
  imported: boolean;
};
export const noCache = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export function plain(s: string, status = 200) {
  return new Response(s, {
    status,
    headers: { ...noCache, "Content-Type": "text/plain; charset=utf-8" },
  });
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noCache });
}
export async function timed(value: string, label: string, seconds: number) {
  const expiry = Math.floor(Date.now() / 1000) + seconds;
  return expiry + "." + await mac(label + ":" + value + ":" + expiry);
}
async function key() {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode("drive-media-v1:" + service),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function mac(value: string) {
  return hex(
    await crypto.subtle.sign("HMAC", await key(), encoder.encode(value)),
  );
}
export async function valid(
  value: string,
  label: string,
  stamp: string | null,
) {
  if (!stamp || !/^\d{10}\.[a-f0-9]{64}$/.test(stamp)) return false;
  const [expiry, sig] = stamp.split(".");
  if (Number(expiry) * 1000 < Date.now()) return false;
  return await crypto.subtle.verify(
    "HMAC",
    await key(),
    Uint8Array.from(sig.match(/../g)!, (h) => parseInt(h, 16)),
    encoder.encode(label + ":" + value + ":" + expiry),
  );
}
export async function db<T>(
  path: string,
  body?: unknown,
  caller?: Request,
  patch = false,
): Promise<T> {
  const apiKey = caller ? anon : service;
  const auth = caller?.headers.get("Authorization") || ("Bearer " + apiKey);
  const res = await fetch(base + "/rest/v1/" + path, {
    method: patch ? "PATCH" : body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: {
      apikey: apiKey,
      Authorization: auth,
      "Content-Type": "application/json",
      Prefer: patch ? "return=representation" : "return=minimal",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  requireThat(
    res.ok,
    caller && [401, 403].includes(res.status) ? 403 : 503,
    "database_unavailable",
  );
  return await res.json();
}
export const rpc = <T>(name: string, body: unknown = {}, caller?: Request) =>
  db<T>("rpc/" + name, body, caller);
export async function settings() {
  const rows = await db<Settings[]>(
    "drive_settings?select=account_hash,subject_id,folder_id,enabled,import_key_hash,import_until&limit=1",
  );
  return rows[0];
}
export async function file(id: string) {
  requireThat(uuid.test(id));
  return (await db<FileRow[]>("drive_media?select=*&id=eq." + id))[0];
}
export async function update(id: string, patch: unknown) {
  requireThat(uuid.test(id));
  const saved = await db<FileRow[]>(
    "drive_media?state=eq.pending&id=eq." + id,
    patch,
    undefined,
    true,
  );
  requireThat(saved.length === 1, 409, "state_changed");
  return saved[0];
}
export async function readBytes(req: Request, max: number) {
  const size = req.headers.get("Content-Length");
  requireThat(!size || Number(size) <= max, 413, "size_limit");
  requireThat(req.body);
  const reader = req.body.getReader();
  const pieces: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Failure(413, "size_limit");
    }
    pieces.push(value);
  }
  requireThat(total > 0 && (size === null || total === Number(size)));
  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const v of pieces) {
    bytes.set(v, pos);
    pos += v.length;
  }
  return bytes;
}
export async function input(req: Request) {
  try {
    const obj = JSON.parse(
      new TextDecoder().decode(await readBytes(req, 8192)),
    );
    requireThat(obj && typeof obj === "object" && !Array.isArray(obj));
    return obj;
  } catch {
    throw new Failure(400, "invalid_json");
  }
}
