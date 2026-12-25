// 보관하기: 보드를 HTML 파일 한 개로 묶어 내 컴퓨터나 구글 드라이브에 저장하고, 다시 보드로 불러와요.
//
// 보관 파일 = 인터넷 없이도 열리는 보기 화면 + 다시 불러올 때 쓰는 데이터
//   <script type="application/json" id="cb-archive"> 글, 섹션, 댓글, 설정 </script>
//   <script type="text/plain" class="cb-asset" data-k="a1"> data:image/webp;base64,... </script> (사진·파일마다 하나)
// 사진과 파일 주소는 "asset:a1"처럼 바꿔 적어요.

export const ARCHIVE_FORMAT = 'class-board-archive';
const FOLDER_NAME = '우리 보드 보관함';
const MAX_TOTAL = 400 * 1024 * 1024;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    r.readAsDataURL(blob);
  });
}

async function pool(items, n, fn) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const k = i++;
      await fn(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// 첨부 안의 주소들을 하나씩 바꿔요 (url, thumb, 앨범 사진들).
function mapAttachment(att, fn) {
  if (!att || typeof att !== 'object') return att;
  const out = { ...att };
  if (out.url) out.url = fn(out.url);
  if (out.thumb) out.thumb = fn(out.thumb);
  if (Array.isArray(out.items)) out.items = out.items.map((it) => ({ ...it, url: it.url ? fn(it.url) : it.url, thumb: it.thumb ? fn(it.thumb) : it.thumb }));
  return out;
}

const safeName = (t) => String(t || '보드').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').trim().slice(0, 60) || '보드';

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ------------------------------------------------------------------
// 보관 파일 만들기
// ------------------------------------------------------------------

export async function buildArchive({ storageBase, media, board, sections, posts, comments, onProgress = () => {} }) {
  const own = (u) => typeof u === 'string' && (/^data:/i.test(u) || (storageBase && u.startsWith(storageBase)) || media?.isFile(u));
  const privateFiles = new Set();
  if (media) {
    for (const p of posts) {
      if (p.approved && !(p.publish_at && new Date(p.publish_at) > new Date())) continue;
      mapAttachment(p.attachment, u => { if (media.isFile(u)) privateFiles.add(u); return u; });
    }
  }
  const keys = new Map();
  const want = (u) => {
    if (!own(u)) return u;
    if (!keys.has(u)) keys.set(u, 'a' + (keys.size + 1));
    return 'asset:' + keys.get(u);
  };

  const data = {
    format: ARCHIVE_FORMAT,
    version: 1,
    saved_at: new Date().toISOString(),
    site: location.origin + location.pathname,
    board: {
      title: board.title,
      description: board.description || '',
      icon: board.icon || '📌',
      layout: board.layout,
      settings: { ...(board.settings || {}) },
      created_at: board.created_at,
    },
    sections: sections.map((s) => ({ id: s.id, title: s.title, position: s.position })),
    posts: posts.map((p) => ({
      id: p.id,
      section_id: p.section_id,
      title: p.title,
      body: p.body,
      attachment: mapAttachment(p.attachment, want),
      color: p.color,
      author_name: p.author_name,
      author_avatar: p.author_avatar || '',
      approved: p.approved,
      position: p.position,
      x: p.x,
      y: p.y,
      lat: p.lat,
      lng: p.lng,
      place: p.place || '',
      pinned: !!p.pinned,
      publish_at: p.publish_at || null,
      connect_to: p.connect_to || null,
      reactions: p.reactions || null,
      poll_counts: p.poll_counts || null,
      created_at: p.created_at,
    })),
    comments: comments.map((c) => ({
      post_id: c.post_id,
      author_name: c.author_name,
      author_avatar: c.author_avatar || '',
      body: c.body,
      created_at: c.created_at,
    })),
  };
  for (const field of ['backgroundImage', 'coverImage']) {
    if (data.board.settings[field]) data.board.settings[field] = want(data.board.settings[field]);
  }

  // 사진과 파일을 모아요.
  const list = [...keys.entries()];
  const assets = {};
  let done = 0;
  let total = 0;
  let missing = 0;
  onProgress(`사진과 파일을 모으는 중 (0/${list.length})`);
  await pool(list, 4, async ([u, k]) => {
    try {
      if (/^data:/i.test(u)) assets[k] = u;
      else {
        const r = await fetch(privateFiles.has(u) ? media.display(u) : u, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        // 대형 이관 영상은 보관 파일에 다 담을 수 없어 원래 주소를 유지해요.
        if (media?.isFile(u) && Number(r.headers.get('Content-Length')) > 25 * 1024 * 1024) {
          await r.body?.cancel();
          throw new Error('too-large-for-restore');
        }
        assets[k] = await blobToDataUrl(await r.blob());
      }
      total += assets[k].length;
      if (total > MAX_TOTAL) throw Object.assign(new Error('too-big'), { tooBig: true });
    } catch (e) {
      if (e.tooBig) throw new Error('사진과 파일이 너무 많아서(400MB 넘음) 한 파일로 묶을 수 없어요.');
      missing++;
      assets[k] = null;
    }
    done++;
    onProgress(`사진과 파일을 모으는 중 (${done}/${list.length})`);
  });
  // 못 가져온 파일은 원래 주소로 남겨 둬요.
  const back = new Map(list.map(([u, k]) => [k, u]));
  const fix = (v) => (typeof v === 'string' && v.startsWith('asset:') && !assets[v.slice(6)] ? back.get(v.slice(6)) : v);
  data.posts.forEach((p) => (p.attachment = mapAttachment(p.attachment, fix)));
  for (const field of ['backgroundImage', 'coverImage']) {
    if (data.board.settings[field]) data.board.settings[field] = fix(data.board.settings[field]);
  }

  const parts = [
    VIEWER_HEAD.replace('__TITLE__', esc(board.title)),
    `<script type="application/json" id="cb-archive">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`,
  ];
  for (const [k, v] of Object.entries(assets)) {
    if (v) parts.push(`<script type="text/plain" class="cb-asset" data-k="${k}">${v.replace(/</g, '')}</script>\n`);
  }
  parts.push(VIEWER_TAIL);
  const blob = new Blob(parts, { type: 'text/html' });
  return {
    blob,
    filename: `${safeName(board.title)} (${stamp()}).html`,
    posts: data.posts.length,
    files: list.length - missing,
    missing,
  };
}

// ------------------------------------------------------------------
// 보관 파일 읽기
// ------------------------------------------------------------------

export function parseArchive(text) {
  const m = /<script type="application\/json" id="cb-archive">([\s\S]*?)<\/script>/.exec(text || '');
  if (!m) throw new Error('우리 보드 보관 파일이 아니에요.');
  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    throw new Error('보관 파일이 망가져서 읽을 수 없어요.');
  }
  if (data?.format !== ARCHIVE_FORMAT || !data.board) throw new Error('우리 보드 보관 파일이 아니에요.');
  data.assets = {};
  const re = /<script type="text\/plain" class="cb-asset" data-k="(\w+)">([^<]*)<\/script>/g;
  let a;
  while ((a = re.exec(text))) data.assets[a[1]] = a[2];
  return data;
}

// ------------------------------------------------------------------
// 다시 보드로 불러오기
// ------------------------------------------------------------------

const EXT = {
  'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
  'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
  'application/pdf': 'pdf',
};

export async function restoreArchive({ api, data, onProgress = () => {} }) {
  const id = crypto.randomUUID ? crypto.randomUUID() : null;
  const keys = Object.keys(data.assets || {});
  const driveRestore = keys.length && await api.media?.enabled();
  if (driveRestore && (!id || !(await api.isGoogleOwner()))) {
    throw new Error('보관 파일의 첨부를 불러오려면 관리자 계정으로 로그인해 주세요.');
  }
  const urls = {};
  let done = 0;
  let failed = 0;
  onProgress(`사진과 파일을 올리는 중 (0/${keys.length})`);
  await pool(keys, 3, async (k) => {
    try {
      const dataUrl = data.assets[k];
      if (!/^data:[^,]*;base64,/i.test(dataUrl)) throw new Error('보관 파일의 첨부가 잘못되었어요.');
      const blob = await (await fetch(dataUrl)).blob();
      const type = blob.type || 'application/octet-stream';
      const ext = EXT[type.split(';')[0]] || (type.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin';
      urls[k] = await api.uploadImage(id || 'restore', blob, ext, type, { restore: true });
    } catch {
      failed++;
      urls[k] = null;
    }
    done++;
    onProgress(`사진과 파일을 올리는 중 (${done}/${keys.length})`);
  });

  if (driveRestore && failed) {
    throw new Error(`드라이브에 올리지 못한 파일이 ${failed}개 있어요. 보드를 만들지 않았어요.`);
  }
  const swap = (u) => (typeof u === 'string' && u.startsWith('asset:') ? urls[u.slice(6)] || '' : u);
  const settings = { ...(data.board.settings || {}) };
  for (const field of ['backgroundImage', 'coverImage']) {
    if (settings[field]) settings[field] = swap(settings[field]);
  }
  const payload = {
    id,
    board: { ...data.board, settings },
    sections: data.sections || [],
    posts: (data.posts || []).map((p) => {
      let att = mapAttachment(p.attachment, swap);
      if (att && Array.isArray(att.items)) att.items = att.items.filter((it) => it.url);
      if (att && att.type !== 'poll' && !att.url && !(att.items || []).length) att = null;
      return { ...p, attachment: att };
    }),
    comments: data.comments || [],
  };
  onProgress('보드를 만드는 중…');
  const res = await api.importBoard(payload);
  return { ...res, failed };
}

// ------------------------------------------------------------------
// 구글 드라이브 (drive.file 권한: 이 앱이 만든 파일만 볼 수 있어요)
// ------------------------------------------------------------------

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

async function gfetch(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
  if (r.ok) return r;
  const t = await r.text().catch(() => '');
  throw driveError(r.status, t);
}

function driveError(status, text) {
  if (status === 401) return Object.assign(new Error('구글 연결 시간이 끝났어요. 다시 연결할게요.'), { reauth: true });
  if (status === 403 && /accessNotConfigured|has not been used|is disabled|SERVICE_DISABLED/i.test(text))
    return new Error('구글 클라우드에서 "Google Drive API"를 켜야 해요. 설치 안내를 봐 주세요.');
  if (status === 403 && /insufficient|scope|PERMISSION_DENIED/i.test(text))
    return Object.assign(new Error('드라이브 권한이 없어요. 구글 연결 화면에서 드라이브 항목에 꼭 체크해 주세요.'), { reauth: true, scope: true });
  if (status === 403 && /storageQuotaExceeded|quota/i.test(text)) return new Error('구글 드라이브 저장 공간이 꽉 찼어요.');
  return new Error(`구글 드라이브가 요청을 거절했어요 (${status}).`);
}

async function ensureFolder(token) {
  const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${FOLDER_NAME}' and trashed=false`);
  const r = await gfetch(token, `${DRIVE}/files?q=${q}&fields=files(id)&pageSize=1`);
  const found = (await r.json()).files?.[0];
  if (found) return found.id;
  const c = await gfetch(token, `${DRIVE}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return (await c.json()).id;
}

function putWithProgress(url, token, blob, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Authorization', 'Bearer ' + token);
    x.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(JSON.parse(x.responseText || '{}')) : reject(driveError(x.status, x.responseText)));
    x.onerror = () => reject(new Error('드라이브에 올리다가 인터넷 연결이 끊겼어요.'));
    x.send(blob);
  });
}

export const drive = {
  async upload(token, file, { boardTitle, onProgress = () => {} }) {
    onProgress('드라이브의 "' + FOLDER_NAME + '" 폴더를 찾는 중…');
    const folder = await ensureFolder(token);
    const meta = {
      name: file.filename,
      mimeType: 'text/html',
      parents: [folder],
      description: '우리 보드 보관 파일',
      appProperties: { cbArchive: '1', cbTitle: String(boardTitle || '').slice(0, 100) },
    };
    const init = await gfetch(token, `${UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'text/html',
        'X-Upload-Content-Length': String(file.blob.size),
      },
      body: JSON.stringify(meta),
    });
    const loc = init.headers.get('Location');
    let id;
    if (loc) {
      onProgress('드라이브에 올리는 중 (0%)');
      id = (await putWithProgress(loc, token, file.blob, (n) => onProgress(`드라이브에 올리는 중 (${n}%)`))).id;
    } else {
      // 올리기 주소를 못 받으면 한 번에 올려요 (5MB 아래만 가능).
      if (file.blob.size > 5 * 1024 * 1024) throw new Error('큰 파일을 드라이브에 올리지 못했어요. "내 컴퓨터에 내려받기"로 저장한 뒤 드라이브에 직접 올려 주세요.');
      const bd = 'cb' + Math.random().toString(16).slice(2);
      const body = new Blob([
        `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: text/html\r\n\r\n`,
        file.blob,
        `\r\n--${bd}--`,
      ]);
      const r = await gfetch(token, `${UPLOAD}/files?uploadType=multipart&fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${bd}` },
        body,
      });
      id = (await r.json()).id;
    }
    const info = await gfetch(token, `${DRIVE}/files/${encodeURIComponent(id)}?fields=id,name,webViewLink`);
    return info.json();
  },

  async list(token) {
    const q = encodeURIComponent(`appProperties has { key='cbArchive' and value='1' } and trashed=false`);
    const r = await gfetch(
      token,
      `${DRIVE}/files?q=${q}&orderBy=createdTime desc&pageSize=100&fields=files(id,name,size,createdTime,webViewLink,appProperties)`
    );
    return (await r.json()).files || [];
  },

  async download(token, id, onProgress = () => {}) {
    onProgress('드라이브에서 받는 중…');
    const r = await gfetch(token, `${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);
    return r.text();
  },
};

// ------------------------------------------------------------------
// 보관 파일의 보기 화면 (인터넷 없이 열려요)
// ------------------------------------------------------------------

const VIEWER_HEAD = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="generator" content="우리 보드 보관 파일" />
<title>__TITLE__ · 우리 보드 보관</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#eef3f8;color:#1f2933;line-height:1.5}
header{padding:28px 20px 12px;max-width:1200px;margin:0 auto}h1{margin:0;font-size:26px}h1 .ic{margin-right:8px}
.desc{color:#52606d;margin:6px 0 0;white-space:pre-wrap}.meta{color:#7b8794;font-size:13px;margin-top:8px}
.note{max-width:1200px;margin:8px auto 0;padding:10px 14px;background:#fff8e1;border:1px solid #f5d77a;border-radius:10px;font-size:13px}
main{max-width:1200px;margin:0 auto;padding:16px 20px 60px}
.sec{margin:18px 0}.sec h2{font-size:17px;margin:0 0 10px;padding:6px 12px;background:#fff;border-radius:8px;display:inline-block}
.cards{columns:280px;column-gap:14px}
.card{break-inside:avoid;background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.12);margin:0 0 14px;overflow:hidden;border-top:5px solid #fff}
.card .in{padding:12px 14px}.card h3{margin:0 0 6px;font-size:16px}.card .body{white-space:pre-wrap;word-break:break-word;font-size:14px}
.card img,.card video{display:block;width:100%;height:auto;cursor:zoom-in;background:#f5f7fa}.card audio{width:100%;margin-top:6px}
.album{display:grid;grid-template-columns:repeat(2,1fr);gap:2px}.album img{aspect-ratio:1;object-fit:cover}
.file{display:block;margin-top:8px;padding:10px;border:1px solid #d9e2ec;border-radius:8px;color:#1f5fbf;text-decoration:none;font-size:14px}
.link{display:block;margin-top:8px;font-size:13px;color:#1f5fbf;word-break:break-all}
.poll{margin-top:8px;font-size:14px}.poll .o{display:flex;gap:8px;align-items:center;margin:4px 0}.poll .bar{flex:1;height:8px;background:#e4e7eb;border-radius:4px;overflow:hidden}.poll .bar i{display:block;height:100%;background:#3b82f6}
.foot{display:flex;flex-wrap:wrap;gap:8px;color:#7b8794;font-size:12px;margin-top:10px}.badge{background:#fde68a;color:#7c4a03;border-radius:6px;padding:0 6px;font-size:12px}
.cm{border-top:1px solid #eef2f6;padding:8px 14px;font-size:13px;background:#fafbfc}.cm b{margin-right:6px}
.red{border-top-color:#f87171}.orange{border-top-color:#fb923c}.yellow{border-top-color:#facc15}.green{border-top-color:#4ade80}.blue{border-top-color:#60a5fa}.purple{border-top-color:#a78bfa}.pink{border-top-color:#f472b6}.gray{border-top-color:#9ca3af}
.lb{position:fixed;inset:0;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;z-index:9;cursor:zoom-out}.lb img{max-width:95vw;max-height:95vh}
@media print{.note{display:none}.card{box-shadow:none;border:1px solid #ddd}}
</style></head><body>
<header id="hd"></header>
<div class="note">이 파일은 <b>우리 보드</b>에서 보관한 보드예요. 인터넷 없이도 볼 수 있어요. 다시 보드로 쓰려면 우리 보드 홈 화면의 <b>보관함 불러오기</b>에서 이 파일을 고르세요.</div>
<main id="app"><noscript>이 파일은 자바스크립트가 켜진 브라우저(크롬, 엣지, 사파리)로 열어 주세요.</noscript></main>
`;

const VIEWER_TAIL = `<script>
(function(){
var D=JSON.parse(document.getElementById('cb-archive').textContent);var A={};
document.querySelectorAll('script.cb-asset').forEach(function(s){A[s.dataset.k]=s.textContent});
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function u(x){if(typeof x!=='string')return'';if(x.indexOf('asset:')===0)return A[x.slice(6)]||'';return /^(https?:|data:)/i.test(x)?x:''}
function d(x){if(!x)return'';var t=new Date(x);return isNaN(t)?'':t.toLocaleString('ko-KR',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}
function yt(x){var m=/(?:youtu\\.be\\/|v=|shorts\\/|embed\\/)([\\w-]{11})/.exec(x||'');return m&&m[1]}
function att(a,p){if(!a)return'';var s='';
 if(a.type==='poll'){var c=p.poll_counts||{},tot=0;(a.options||[]).forEach(function(_,i){tot+=+(c[i]||0)});
  s='<div class="poll"><b>'+e(a.question)+'</b>';(a.options||[]).forEach(function(o,i){var n=+(c[i]||0),w=tot?Math.round(n*100/tot):0;s+='<div class="o"><span>'+e(o)+'</span><span class="bar"><i style="width:'+w+'%"></i></span><span>'+n+'</span></div>'});return s+'</div>'}
 if(a.type==='album'){s='<div class="album">';(a.items||[]).forEach(function(i){var x=u(i.url);if(x)s+='<img src="'+e(x)+'" alt="" loading="lazy">'});return s+'</div>'}
 var x=u(a.url);if(!x)return'';
 if(a.type==='image')return '<img src="'+e(x)+'" alt="" loading="lazy">'+(a.credit?'<div class="in" style="padding-top:4px;font-size:11px;color:#7b8794">'+e(a.credit)+'</div>':'');
 if(a.type==='audio')return '<div class="in"><audio controls src="'+e(x)+'"></audio></div>';
 if(a.type==='video'||a.type==='link'){var y=yt(x);if(y)return '<div class="in"><a class="link" href="https://www.youtube.com/watch?v='+y+'" target="_blank" rel="noopener">▶ 유튜브에서 보기: '+e(a.name||x)+'</a></div>';
  if(/^data:video/i.test(x)||/\\.(mp4|webm|mov)(\\?|$)/i.test(x))return '<video controls src="'+e(x)+'"></video>';
  return '<div class="in"><a class="link" href="'+e(x)+'" target="_blank" rel="noopener">🔗 '+e(a.name||x)+'</a></div>'}
 if(a.type==='file')return '<div class="in"><a class="file" href="'+e(x)+'" download="'+e(a.name||'파일')+'">📎 '+e(a.name||'파일')+' 내려받기</a></div>';
 return ''}
function rx(p){var r=p.reactions||{},k=(D.board.settings||{}).reactions||'like';if(!r.count)return'';
 if(k==='like')return '❤️ '+r.count;if(k==='vote')return '👍 '+(r.up||0)+' · 👎 '+(r.down||0);if(k==='star')return '⭐ '+(r.sum/r.count).toFixed(1)+' ('+r.count+'명)';if(k==='grade')return '점수 '+r.sum;return''}
function card(p){var cm=D.comments.filter(function(c){return c.post_id===p.id});
 var h='<article class="card '+e(p.color||'')+'">'+(p.attachment&&p.attachment.type!=='poll'?att(p.attachment,p):'')+'<div class="in">';
 if(p.title)h+='<h3>'+(p.pinned?'📌 ':'')+e(p.title)+'</h3>';var raw=p.body||'',mk=raw.lastIndexOf('<!--cb:canvas:1 '),body=(mk>=0&&/-->\s*$/.test(raw)?raw.slice(0,mk):raw).trim();if(body)h+='<div class="body">'+e(body)+'</div>';
 if(p.attachment&&p.attachment.type==='poll')h+=att(p.attachment,p);
 h+='<div class="foot">'+(p.author_name?'<span>✍️ '+e(p.author_name)+'</span>':'')+'<span>'+d(p.created_at)+'</span>'+(p.place?'<span>📍 '+e(p.place)+'</span>':'')+(rx(p)?'<span>'+rx(p)+'</span>':'')+(p.approved===false?'<span class="badge">승인 대기</span>':'')+(p.publish_at&&new Date(p.publish_at)>new Date(D.saved_at)?'<span class="badge">예약 '+d(p.publish_at)+'</span>':'')+'</div></div>';
 cm.forEach(function(c){h+='<div class="cm"><b>'+e(c.author_name||'익명')+'</b>'+e(c.body)+'</div>'});return h+'</article>'}
var b=D.board,st=b.settings||{};
document.getElementById('hd').innerHTML='<h1><span class="ic">'+e(b.icon)+'</span>'+e(b.title)+'</h1>'+(b.description?'<p class="desc">'+e(b.description)+'</p>':'')+'<div class="meta">글 '+D.posts.length+'개 · 댓글 '+D.comments.length+'개 · 보관한 날 '+d(D.saved_at)+'</div>';
var bg=u(st.backgroundImage);if(bg){document.body.style.background='#eef3f8 url("'+bg.replace(/"/g,'')+'") center/cover fixed'}
var posts=D.posts.slice().sort(function(a,c){return (c.pinned?1:0)-(a.pinned?1:0)||String(a.created_at).localeCompare(String(c.created_at))});
var out='';
if((b.layout==='columns'||b.layout==='rows')&&D.sections.length){var secs=D.sections.slice().sort(function(a,c){return a.position-c.position});
 secs.forEach(function(s){var ps=posts.filter(function(p){return p.section_id===s.id});out+='<section class="sec"><h2>'+e(s.title)+' <small style="color:#7b8794">'+ps.length+'</small></h2><div class="cards">'+ps.map(card).join('')+'</div></section>'});
 var rest=posts.filter(function(p){return !secs.some(function(s){return s.id===p.section_id})});if(rest.length)out+='<section class="sec"><h2>섹션 없음</h2><div class="cards">'+rest.map(card).join('')+'</div></section>';}
else out='<div class="cards">'+posts.map(card).join('')+'</div>';
document.getElementById('app').innerHTML=out||'<p>글이 없어요.</p>';
document.addEventListener('click',function(ev){var t=ev.target;if(t.tagName==='IMG'&&t.closest('.card')){var l=document.createElement('div');l.className='lb';l.innerHTML='<img src="'+e(t.src)+'" alt="">';l.onclick=function(){l.remove()};document.body.appendChild(l)}});
})();
</script>
</body></html>
`;
