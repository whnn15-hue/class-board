// No network access needed. Simulated Google REST endpoints and the Supabase role boundary.
import { strict as assert } from "node:assert";
const origin = "https://test-project.supabase.co";
const base = origin + "/functions/v1/drive-media";
for (
  const [key, value] of Object.entries({
    SUPABASE_URL: origin,
    SUPABASE_ANON_KEY: "public-test",
    SUPABASE_SERVICE_ROLE_KEY: "server-test",
    DRIVE_CLIENT_ID: "test-client",
    DRIVE_CLIENT_SECRET: "test-private",
  })
) Deno.env.set(key, value);
const { handler } = await import("../supabase/functions/drive-media/index.ts");
const { digest } = await import("../supabase/functions/drive-media/core.ts");
const testUser = "owner@example.invalid";
const accountHash = await digest(testUser);
const board = crypto.randomUUID();
const bytes = new Uint8Array([0, 1, 2, 3, 4, 5]);
const sha256 = await digest(bytes);
const folder = "folder_test";
const driveId = "school_file_123456";
const importKey = "temporary-fixture";
const importHash = await digest(importKey);
const request = (path: string, init?: RequestInit) =>
  handler(new Request(base + path, init));
const post = (path: string, data: unknown) =>
  request(path, { method: "POST", body: JSON.stringify(data) });
type Row = {
  id: string;
  board_id: string;
  mime: string;
  size: number;
  drive_id?: string;
  sha256?: string;
  media_url?: string;
  state: string;
  imported: boolean;
};
function fixture() {
  let row: Row;
  const cfg = {
    enabled: true,
    account_hash: accountHash,
    subject_id: "111",
    folder_id: folder,
    import_until: "2099-01-01",
    import_key_hash: importHash,
  };
  const f = {
    cfg,
    allow: true,
    visible: false,
    private: false,
    user: testUser,
    checksum: sha256,
    reads: 0,
    uploads: 0,
    activated: 0,
    created: 0,
    folderShared: false,
    writable: true,
    owned: true,
    folderCreated: 0,
  };
  const ok = (v: unknown) => Response.json(v);
  const fake = async (resource: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(resource)),
      p = u.pathname,
      h = new Headers(init.headers);
    if (u.origin === origin) {
      const b = typeof init.body === "string" ? JSON.parse(init.body) : {};
      if (
        ["drive_can_upload", "drive_can_preview", "is_google_owner"].some((x) =>
          p.endsWith("/" + x)
        )
      ) {
        assert.equal(h.get("apikey"), "public-test");
        if (p.endsWith("drive_can_upload")) {
          return ok(f.allow && b.p_board === board);
        }
        if (p.endsWith("drive_can_preview")) {
          return ok(f.private && b.p_id === row.id);
        }
        return ok(false);
      }
      assert.equal(h.get("authorization"), "Bearer server-test");
      if (p.endsWith("/drive_settings")) return ok([cfg]);
      if (p.endsWith("/drive_credential")) return ok("refresh-fixture");
      if (p.endsWith("/drive_activate")) {
        f.activated++;
        return ok(true);
      }
      if (p.endsWith("/drive_reserve")) {
        row = {
          id: b.p_id,
          board_id: b.p_board,
          size: b.p_size,
          mime: b.p_mime,
          state: "pending",
          imported: b.p_import,
        };
        return ok(true);
      }
      if (p.endsWith("/drive_readable")) return ok(f.visible);
      if (p.endsWith("/drive_media")) {
        if (init.method === "PATCH") Object.assign(row, b);
        return ok(row ? [row] : []);
      }
    }
    if (u.hostname === "oauth2.googleapis.com") {
      return ok({
        access_token: "access-test",
        refresh_token: "fresh-test-random-long",
        scope: "https://www.googleapis.com/auth/drive.file",
        expires_in: 3600,
      });
    }
    assert.equal(u.hostname, "www.googleapis.com");
    assert.equal(h.get("authorization"), "Bearer access-test");
    if (p.endsWith("userinfo")) {
      return ok({ email: f.user, email_verified: true, sub: "111" });
    }
    if (p.endsWith("/about")) {
      return ok({
        user: { me: true },
        storageQuota: { limit: "100", usage: "20" },
      });
    }
    if (p === "/drive/v3/files" && init.method === "POST") {
      assert.equal(u.searchParams.get("ignoreDefaultVisibility"), "true");
      assert.deepEqual(JSON.parse(String(init.body)).parents, ["root"]);
      f.folderCreated++;
      return ok({ id: folder });
    }
    if (p.endsWith("/" + folder)) {
      return ok({
        ownedByMe: f.owned,
        shared: f.folderShared,
        trashed: false,
        mimeType: "application/vnd.google-apps.folder",
        capabilities: { canAddChildren: f.writable },
      });
    }
    if (p.endsWith("generateIds")) return ok({ ids: [driveId] });
    if (p.startsWith("/upload/")) {
      if (init.method === "POST") {
        assert.equal(u.searchParams.get("ignoreDefaultVisibility"), "true");
        const data = JSON.parse(String(init.body));
        assert.deepEqual(data.parents, [folder]);
        assert.equal(data.id, driveId);
        f.created++;
        return new Response(null, {
          headers: {
            Location:
              "https://www.googleapis.com/upload/drive/v3/files?upload_id=fake",
          },
        });
      }
      f.uploads++;
      return ok({
        id: driveId,
        shared: false,
        ownedByMe: true,
        parents: [folder],
        size: bytes.length,
        sha256Checksum: f.checksum,
      });
    }
    if (p.endsWith("/" + driveId)) {
      if (u.searchParams.get("alt") !== "media") {
        return ok({
          id: driveId,
          ownedByMe: true,
          shared: false,
          trashed: false,
          parents: [folder],
          appProperties: { classBoardID: row.id },
          size: row.size,
          sha256Checksum: f.checksum,
        });
      }
      f.reads++;
      if (h.has("Range")) {
        assert.equal(h.get("Range"), "bytes=2-4");
        return new Response(bytes.slice(2, 5), {
          status: 206,
          headers: { "Content-Range": "bytes 2-4/6" },
        });
      }
      return new Response(bytes);
    }
    throw Error("unexpected fake call");
  };
  globalThis.fetch = fake as typeof fetch;
  return f;
}
const originalFetch = globalThis.fetch;
function check(
  name: string,
  test: (f: ReturnType<typeof fixture>) => Promise<void>,
) {
  Deno.test(name, async () => {
    try {
      await test(fixture());
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
function upload(extra: Record<string, string> = {}) {
  return request("/upload?board=" + board, {
    method: "POST",
    headers: { "Content-Type": "video/mp4", ...extra },
    body: bytes,
  });
}
check(
  "inactive storage cannot accept uploads and exposes no account details",
  async (f) => {
    f.cfg.enabled = false;
    assert.deepEqual(await (await request("/status")).json(), {
      enabled: false,
      configured: true,
    });
    assert.equal((await upload()).status, 503);
    assert.equal(f.created, 0);
  },
);
check(
  "Google callback rejects another account and invalid state before changing Drive",
  async (f) => {
    const redirect = await request("/connect");
    const link = new URL(redirect.headers.get("Location")!);
    assert.equal(link.hostname, "accounts.google.com");
    assert.equal(link.searchParams.get("redirect_uri"), base + "/callback");
    assert.equal(link.searchParams.get("code_challenge_method"), "S256");
    const state = link.searchParams.get("state")!;
    assert.equal(
      (await request("/callback?state=" + state + "x&code=demo")).status,
      403,
    );
    f.user = "someone@example.invalid";
    assert.equal(
      (await request("/callback?state=" + state + "&code=demo")).status,
      403,
    );
    assert.equal(f.activated, 0);
    assert.equal(f.created, 0);
    f.user = testUser;
    assert.equal(
      (await request("/callback?state=" + state + "&code=authorized")).status,
      200,
    );
    assert.equal(f.activated, 1);
  },
);
check(
  "new school folder is private and remains private at upload time",
  async (f) => {
    f.cfg.folder_id = "";
    const authorize = async () => {
      const link = new URL(
        (await request("/connect")).headers.get("Location")!,
      );
      return request(
        "/callback?state=" + link.searchParams.get("state") + "&code=test",
      );
    };
    assert.equal((await authorize()).status, 200);
    assert.equal(f.folderCreated, 1);
    f.cfg.folder_id = folder;
    f.folderShared = true;
    assert.equal((await authorize()).status, 403);
    assert.equal((await upload()).status, 403);
    f.folderShared = false;
    f.owned = false;
    assert.equal((await authorize()).status, 403);
    f.owned = true;
    f.writable = false;
    assert.equal((await authorize()).status, 403);
    assert.equal(f.activated, 1);
    assert.equal(f.created, 0);
  },
);
check("board and restore permissions checked before uploading", async (f) => {
  f.allow = false;
  assert.equal((await upload()).status, 403);
  assert.equal((await upload({ "X-Board-Restore": "1" })).status, 403);
  f.allow = true;
  assert.equal((await upload({ "Content-Type": "text/html" })).status, 415);
  assert.equal(f.created, 0);
});
check(
  "upload, private preview, approval, playback, seeking, hide",
  async (f) => {
    const result = await upload();
    assert.equal(result.status, 200);
    const { url, preview } = await result.json();
    assert.ok(url.endsWith("/media.mp4"));
    assert.ok(preview.startsWith(url + "?"));
    assert.equal(f.uploads, 1);
    const get = (s: string, opts?: RequestInit) =>
      handler(new Request(s, opts));
    assert.equal((await get(url)).status, 404);
    assert.equal((await get(preview + "x")).status, 404);
    assert.equal((await post("/preview", { url })).status, 403);
    assert.equal(f.reads, 0);
    assert.equal((await get(preview)).status, 200);
    f.private = true;
    assert.equal((await post("/preview", { url })).status, 200);
    f.visible = true;
    const head = await get(url, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("Content-Length"), "6");
    const part = await get(url, { headers: { Range: "bytes=2-4" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("Content-Range"), "bytes 2-4/6");
    assert.equal(part.headers.get("Content-Type"), "video/mp4");
    assert.deepEqual(
      new Uint8Array(await part.arrayBuffer()),
      bytes.slice(2, 5),
    );
    assert.equal(
      (await get(url, { headers: { Range: "bytes=0-2,3-4" } })).status,
      416,
    );
    f.visible = false;
    assert.equal((await get(url)).status, 404);
  },
);
check("checksum mismatch cannot produce a ready URL", async (f) => {
  f.checksum = "0".repeat(64);
  const r = await upload();
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, "bad_copy");
});
check(
  "operator import with verified receipt is idempotent, no secrets in result",
  async (f) => {
    const payload = {
      bid: board,
      id: crypto.randomUUID(),
      ext: "jpg",
      mime: "image/jpeg",
      size: bytes.length,
      sha256,
    };
    const call = (s: string) =>
      request("/import/" + s, {
        method: "POST",
        headers: { "X-Import-Key": importKey },
        body: JSON.stringify(payload),
      });
    assert.equal((await post("/import/start", payload)).status, 403);
    const first = await (await call("start")).json();
    assert.ok(first.location);
    assert.equal(f.created, 1);
    const done = await (await call("finish")).json();
    assert.deepEqual(done, {
      sha256,
      size: bytes.length,
      url: base + "/file/" + payload.id + "/media.jpg",
    });
    assert.deepEqual(await (await call("start")).json(), done);
    assert.equal(f.created, 1);
    f.cfg.import_until = "2000-01-01";
    assert.equal((await call("start")).status, 403);
  },
);

Deno.test("setup lists only absent secret names and never shows credential values", async () => {
  const id = Deno.env.get("DRIVE_CLIENT_ID")!;
  const secret = Deno.env.get("DRIVE_CLIENT_SECRET")!;
  try {
    for (
      const [hasId, hasSecret] of [[false, false], [true, false], [false, true]]
    ) {
      Deno.env.set("DRIVE_CLIENT_ID", hasId ? id : " ");
      Deno.env.set("DRIVE_CLIENT_SECRET", hasSecret ? secret : "");
      const mod = hasId
        ? await import("../supabase/functions/drive-media/google.ts?id-only")
        : hasSecret
        ? await import(
          "../supabase/functions/drive-media/google.ts?secret-only"
        )
        : await import("../supabase/functions/drive-media/google.ts?none");
      const response = await mod.connect({
        account_hash: accountHash,
        enabled: false,
      });
      const body = await response.text();
      assert.equal(response.status, 503);
      assert.equal(body.includes("DRIVE_CLIENT_ID"), !hasId);
      assert.equal(body.includes("DRIVE_CLIENT_SECRET"), !hasSecret);
      assert.ok(
        !body.includes(id) && !body.includes(secret) &&
          !body.includes(accountHash),
      );
      assert.ok(body.includes(base + "/callback"));
      assert.ok(body.includes("/project/test-project/functions/secrets"));
      const notRegistered = await mod.connect({
        enabled: false,
        account_hash: "",
      });
      assert.ok((await notRegistered.text()).includes("계정을 지정"));
    }
  } finally {
    Deno.env.set("DRIVE_CLIENT_ID", id);
    Deno.env.set("DRIVE_CLIENT_SECRET", secret);
  }
});
