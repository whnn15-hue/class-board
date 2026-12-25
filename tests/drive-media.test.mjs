import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDriveMedia } from '../web/js/drive-media.js';
import { buildArchive, parseArchive, restoreArchive } from '../web/js/archive.js';

const base = 'https://storage.invalid';
const endpoint = base + '/functions/v1/drive-media';
const board = '41498cdb-b95a-471e-b8f2-36d77550207b';
const file = endpoint + '/file/58e3bf83-eb7d-4689-8623-b2ed81ad04c4/media.mp4';
const thumb = endpoint + '/file/fa0bd1db-58cf-4a63-b75b-46252a6ccbdd/media.webp';
const anon = async () => ({ data: { session: null } });
const session = async () => ({ data: { session: { access_token: 'account', provider_token: 'never-send' } } });
const video = new Blob(['video-data'], { type: 'video/mp4' });

test('새 업로드는 보드별로 보내고 게시물에는 서명 없는 주소만 남긴다', async t => {
  const media = createDriveMedia(base, 'public', anon);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push([url, opts]);
    if (url.endsWith('/status')) return Response.json({ enabled: true });
    return Response.json({ url: file, preview: file + '?preview=short' });
  });
  assert.deepEqual(await Promise.all([media.enabled(), media.enabled()]), [true, true]);
  assert.equal(await media.enabled(), true);
  const stored = await media.upload(board, video, video.type);
  assert.equal(requests.length, 2);
  const [url, options] = requests[1];
  assert.equal(url, endpoint + '/upload?board=' + board);
  assert.equal(options.body, video);
  assert.equal(options.redirect, 'error');
  assert.deepEqual(options.headers, { apikey: 'public', 'Content-Type': video.type });
  assert.equal(stored, file);
  assert.equal(media.display(file), file + '?preview=short');
  assert.equal(media.isFile(file), true);
  assert.equal(media.isFile(media.display(file)), false);
  media.clear();
  assert.equal(media.display(file), file);
});

test('미승인 앨범은 원본을 변경하지 않고 현재 계정으로만 미리본다', async t => {
  const media = createDriveMedia(base, 'public', session);
  const requests = [];
  const attachment = { type: 'album', url: thumb, items: [{ url: thumb }, { url: file.replace('storage.invalid', 'other.invalid') }] };
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push([url, opts]);
    return Response.json({ preview: thumb + '?preview=brief' });
  });
  assert.equal(await media.prepare([{ attachment }], 'device', '승인#1'), true);
  assert.equal(await media.prepare([{ attachment }], 'device', '승인#1'), false);
  assert.equal(requests.length, 1);
  const [url, opts] = requests[0];
  assert.equal(url, endpoint + '/preview');
  assert.equal(opts.headers.Authorization, 'Bearer account');
  assert.equal(opts.headers['X-Board-Admin'], encodeURIComponent('승인#1'));
  assert.deepEqual(JSON.parse(opts.body), { token: 'device', url: thumb });
  assert.equal(JSON.stringify(opts).includes('never-send'), false);
  const view = media.view(attachment);
  assert.equal(view.items[0].url, thumb + '?preview=brief');
  assert.equal(view.items[1].url, attachment.items[1].url);
  assert.equal(attachment.items[0].url, thumb);
  assert.equal(attachment.url, thumb);
});

test('보드를 나간 뒤 도착한 답과 잘못된 미리보기 주소는 무시한다', async t => {
  const media = createDriveMedia(base, 'public', session);
  let preview = file + '?preview=late';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ preview }));
  const posts = [{ attachment: { type: 'video', url: file } }];
  const pending = media.prepare(posts, 'device');
  media.clear();
  assert.equal(await pending, false);
  preview = file.replace('storage.invalid', 'untrusted.invalid') + '?preview=bad';
  assert.equal(await media.prepare(posts, 'device'), false);
  assert.equal(media.display(file), file);
});

test('드라이브 응답 오류를 무시하거나 서명된 주소를 저장하지 않는다', async t => {
  const media = createDriveMedia(base, 'public', anon);
  let payload = () => Response.json({ enabled: true });
  t.mock.method(globalThis, 'fetch', async () => payload());
  await assert.rejects(media.upload(board, video, video.type, { restore: true }), /로그인/);
  await assert.rejects(media.upload(null, video, video.type), /보드/);
  await assert.rejects(media.upload(board, { size: 26214401 }, 'video/mp4'), /25MB/);
  payload = () => Response.json({ url: file + '?temporary=true' });
  await assert.rejects(media.upload(board, video, video.type), /주소/);
  payload = () => new Response(null, { status: 403 });
  await assert.rejects(media.upload(board, video, video.type), /권한/);
});

test('명시적 비활성 또는 배포 전 404에서만 기존 저장 경로를 사용한다', async t => {
  let status = 404;
  let enabled = false;
  let uploads = 0;
  const storage = {
    upload: async () => { uploads++; return {}; },
    getPublicUrl: path => ({ data: { publicUrl: base + '/' + path } }),
  };
  const client = { auth: { getSession: anon }, storage: { from: () => storage } };
  globalThis.location = { search: '' };
  globalThis.window = {
    CLASS_BOARD_CONFIG: { supabaseUrl: base, supabaseAnonKey: 'public' },
    supabase: { createClient: () => client },
  };
  t.after(() => { delete globalThis.window; delete globalThis.location; });
  t.mock.method(globalThis, 'fetch', async url => url.endsWith('/status')
    ? Response.json({ enabled }, { status })
    : new Response(null, { status: 503 }));
  const { createApi } = await import('../web/js/api.js');
  const api = createApi();
  const send = () => api.uploadImage(board, video, 'mp4', video.type);
  assert.ok((await send()).startsWith(base + '/' + board + '/'));
  status = 200;
  await send();
  status = 500;
  await assert.rejects(send(), /저장소/);
  status = 200;
  enabled = undefined;
  await assert.rejects(send(), /저장소/);
  enabled = true;
  await assert.rejects(send(), /드라이브/);
  assert.equal(uploads, 2);
  globalThis.location.search = '?demo';
  const demo = await import('../web/js/api.js?demo');
  assert.equal(demo.createApi().mode, 'demo');
});

test('보관할 때 사라질 첨부는 원래 주소로 남기고 임시 권한을 저장하지 않는다', async t => {
  globalThis.location = { origin: 'https://board.invalid', pathname: '/' };
  t.after(() => { delete globalThis.location; });
  const media = createDriveMedia(base, 'public', session);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/preview')) return Response.json({ preview: file + '?preview=short' });
    urls.push(url);
    return new Response(null, { headers: { 'Content-Length': String(503 * 1024 ** 2) } });
  });
  const posts = [{ approved: false, attachment: { type: 'video', url: file } }];
  await media.prepare(posts, 'owner');
  const bundle = await buildArchive({ media, posts, board: { title: '테스트' }, sections: [], comments: [] });
  assert.deepEqual(urls, [file + '?preview=short']);
  assert.equal(bundle.missing, 1);
  const html = await bundle.blob.text();
  assert.ok(!html.includes('?preview=short'));
  assert.equal(parseArchive(html).posts[0].attachment.url, file);
});

test('보관함 첨부는 관리자만 새 보드 UUID로 올리고 불완전한 복원은 중단한다', async () => {
  const data = { assets: { a1: 'data:image/png;base64,AA==' }, board: { settings: { coverImage: 'asset:a1' } },
    posts: [{ attachment: { type: 'image', url: 'asset:a1' } }] };
  let uploaded, payload;
  const api = {
    media: { enabled: async () => true }, isGoogleOwner: async () => false,
    uploadImage: async (...args) => { uploaded = args; return thumb; },
    importBoard: async p => { payload = p; return {}; },
  };
  await assert.rejects(restoreArchive({ api, data }), /관리자/);
  assert.equal(uploaded, undefined);
  api.isGoogleOwner = async () => true;
  await restoreArchive({ api, data });
  assert.equal(uploaded[0], payload.id);
  assert.equal(uploaded[4].restore, true);
  assert.equal(payload.posts[0].attachment.url, thumb);
  assert.equal(payload.board.settings.coverImage, thumb);
  payload = undefined;
  api.uploadImage = async () => { throw new Error('rejected'); };
  await assert.rejects(restoreArchive({ api, data }), /보드를 만들지 않았어요/);
  assert.equal(payload, undefined);
});
