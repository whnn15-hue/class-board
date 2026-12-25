import {
  digest,
  endpoint,
  extOK,
  Failure,
  file,
  type FileRow,
  input,
  json,
  noCache,
  readBytes,
  requireThat,
  rpc,
  type Settings,
  timed,
  update,
  uuid,
  valid,
} from "./core.ts";
import { media, metadata, send, space, startUpload } from "./google.ts";

const studentTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "video/webm": "webm",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/x-hwp": "hwp",
  "application/haansofthwp": "hwp",
  "application/vnd.hancom.hwp": "hwp",
  "application/vnd.hancom.hwpx": "hwpx",
  "application/zip": "zip",
  "application/octet-stream": "bin",
};
const target = (id: string, ext: string) =>
  endpoint + "/file/" + id + "/media." + ext;
const signature = async (url: string) =>
  url + "?preview=" + await timed(url, "preview", 900);
const adminKey = (r: Request) => {
  try {
    return decodeURIComponent(r.headers.get("X-Board-Admin") || "") || null;
  } catch {
    return null;
  }
};
const safeInline = (mime: string) =>
  Object.hasOwn(studentTypes, mime) &&
  /^(image\/|video\/|audio\/|application\/pdf$)/.test(mime);

export async function upload(req: Request, cfg: Settings, board: string) {
  requireThat(uuid.test(board));
  const restore = req.headers.get("X-Board-Restore") === "1";
  const allowed = restore
    ? !!req.headers.get("authorization") &&
      await rpc<boolean>("is_google_owner", {}, req)
    : await rpc<boolean>("drive_can_upload", {
      p_board: board,
      p_admin_key: adminKey(req),
    }, req);
  requireThat(allowed === true, 403, "board_denied");
  const mime = (req.headers.get("content-type") || "").toLowerCase().split(
    ";",
  )[0].trim();
  requireThat(Object.hasOwn(studentTypes, mime), 415, "invalid_type");
  const ext = studentTypes[mime], id = crypto.randomUUID();
  const bytes = await readBytes(req, 25 * 1024 * 1024);
  requireThat(
    await rpc<boolean>("drive_reserve", {
      p_id: id,
      p_board: board,
      p_size: bytes.length,
      p_mime: mime,
      p_import: restore,
    }),
    429,
    "upload_limit",
  );
  const url = target(id, ext);
  try {
    const sha = await digest(bytes);
    const { driveId, location } = await startUpload(
      cfg,
      id,
      mime,
      ext,
      bytes.length,
    );
    await update(id, { drive_id: driveId, sha256: sha });
    const stored = await send(cfg, location, mime, bytes);
    requireThat(
      stored.id === driveId && stored.shared === false &&
        stored.ownedByMe === true &&
        stored.parents?.includes(cfg.folder_id) &&
        Number(stored.size) === bytes.length &&
        stored.sha256Checksum === sha,
      502,
      "bad_copy",
    );
    await update(id, { state: "ready", media_url: url });
    return json({ url, preview: await signature(url) });
  } catch (e) {
    await update(id, { state: "failed" }).catch(() => {});
    throw e;
  }
}

export async function preview(req: Request) {
  const { url, token } = await input(req);
  requireThat(typeof url === "string" && url.startsWith(endpoint + "/file/"));
  const id = url.slice((endpoint + "/file/").length).split("/")[0];
  requireThat(uuid.test(id));
  const permitted = await rpc<boolean>("drive_can_preview", {
    p_id: id,
    p_admin_key: adminKey(req),
    p_token: typeof token === "string" ? token : null,
  }, req);
  requireThat(
    permitted && (await file(id))?.media_url === url,
    403,
    "board_denied",
  );
  return json({ preview: await signature(url) });
}

export async function readFile(
  req: Request,
  cfg: Settings,
  id: string,
  ext: string,
  params: URLSearchParams,
) {
  const url = target(id, ext);
  const authorized = await valid(url, "preview", params.get("preview")) ||
    await rpc<boolean>("drive_readable", { p_id: id });
  requireThat(authorized, 404, "not_found");
  const row = await file(id);
  requireThat(
    row?.state === "ready" && row.media_url === url && row.drive_id,
    404,
    "not_found",
  );
  const headers = new Headers(noCache);
  headers.set("Accept-Ranges", "bytes");
  headers.set(
    "Content-Type",
    safeInline(row.mime) ? row.mime : "application/octet-stream",
  );
  headers.set(
    "Content-Disposition",
    (safeInline(row.mime) ? "inline" : "attachment") + '; filename="media.' +
      ext + '"',
  );
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Content-Length", String(row.size));
  if (req.method === "HEAD") return new Response(null, { headers });
  const range = req.headers.get("Range");
  const unsatisfied = () =>
    new Response(null, {
      status: 416,
      headers: { ...noCache, "Content-Range": "bytes */" + row.size },
    });
  if (
    range && !/^bytes=(?:[0-9]{1,16}-[0-9]{0,16}|-[0-9]{1,16})$/.test(range)
  ) return unsatisfied();
  const res = await media(cfg, row.drive_id, range);
  if (res.status === 416) {
    await res.body?.cancel();
    return unsatisfied();
  }
  if (res.status === 206) {
    const partial = res.headers.get("Content-Range") || "";
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(partial);
    requireThat(m && Number(m[3]) === Number(row.size), 502, "invalid_range");
    headers.set("Content-Range", partial);
    headers.set("Content-Length", String(Number(m[2]) - Number(m[1]) + 1));
  } else {requireThat(
      res.status === 200 &&
        (!res.headers.has("Content-Length") ||
          Number(res.headers.get("Content-Length")) === Number(row.size)),
      502,
      "invalid_length",
    );}
  return new Response(res.body, { status: res.status, headers });
}

// 이전 작업자가 받는 것은 한 파일 전용 재개 주소입니다. Google 액세스 토큰은 서버에만 둡니다.
export async function importFile(req: Request, cfg: Settings, action: string) {
  const key = req.headers.get("X-Import-Key");
  requireThat(
    key && cfg.import_key_hash && cfg.import_until &&
      Date.parse(cfg.import_until) > Date.now() &&
      await digest(key) === cfg.import_key_hash,
    403,
    "not_allowed",
  );
  if (action === "space") return json(await space(cfg));
  const { id, bid, mime, ext, size, sha256 } = await input(req);
  requireThat(
    typeof id === "string" && uuid.test(id) && typeof bid === "string" &&
      uuid.test(bid) &&
      Number.isSafeInteger(size) && size > 0 && size <= 1073741824 &&
      typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256) &&
      typeof ext === "string" && extOK.test(ext) && typeof mime === "string" &&
      /^[a-z0-9.+-]+\/[a-z0-9.+_-]+$/.test(mime),
  );
  const url = target(id, ext);
  let row: FileRow | undefined = await file(id);
  if (!row && action === "start") {
    requireThat(
      await rpc<boolean>("drive_reserve", {
        p_id: id,
        p_board: bid,
        p_size: size,
        p_mime: mime,
        p_import: true,
      }),
      409,
      "state_changed",
    );
    row = await file(id);
  }
  requireThat(
    row && row.imported && row.board_id === bid && row.mime === mime &&
      Number(row.size) === size && (!row.sha256 || row.sha256 === sha256),
    409,
    "different_file",
  );
  const done = () => json({ url, size, sha256 });
  if (row.state === "ready") {
    requireThat(
      row.sha256 === sha256 && row.media_url === url,
      409,
      "different_file",
    );
    return done();
  }
  requireThat(row.state === "pending", 409, "state_changed");
  if (row.drive_id) {
    try {
      const info = await metadata(cfg, row.drive_id);
      requireThat(
        info.id === row.drive_id && info.ownedByMe === true &&
          info.shared === false &&
          info.trashed === false && info.parents?.includes(cfg.folder_id) &&
          info.appProperties?.classBoardID === id &&
          Number(info.size) === size && info.sha256Checksum === sha256,
        409,
        "bad_copy",
      );
      await update(id, { media_url: url, state: "ready", sha256 });
      return done();
    } catch (e) {
      if (!(e instanceof Failure && e.status === 404 && action === "start")) {
        throw e;
      }
    }
  }
  requireThat(action === "start", 409, "not_uploaded");
  const { location, driveId } = await startUpload(
    cfg,
    id,
    mime,
    ext,
    size,
    row.drive_id,
  );
  await update(id, { drive_id: driveId, sha256 });
  return json({ location });
}
