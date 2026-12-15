import { createApi, sha256, randomHex } from './api.js';

const api = createApi();

// ------------------------------------------------------------------
// 상수
// ------------------------------------------------------------------

const LAYOUTS = {
  wall: { name: '담벼락', desc: '벽돌처럼 빽빽하게 붙여요', icon: '🧱' },
  grid: { name: '그리드', desc: '줄 맞춰 반듯하게 놓아요', icon: '🔲' },
  stream: { name: '스트림', desc: '위에서 아래로 한 줄로 읽어요', icon: '📜' },
  columns: { name: '칸 나누기', desc: '섹션별 칸에 모아요', icon: '🗂️' },
  canvas: { name: '캔버스', desc: '자유롭게 옮기고 배치해요', icon: '🎨' },
  timeline: { name: '타임라인', desc: '순서대로 가로로 이어요', icon: '⏳' },
};

const BACKGROUNDS = {
  sky: { css: 'linear-gradient(135deg,#a1c4fd 0%,#c2e9fb 100%)' },
  peach: { css: 'linear-gradient(135deg,#ffecd2 0%,#fcb69f 100%)' },
  mint: { css: 'linear-gradient(135deg,#d4fc79 0%,#96e6a1 100%)' },
  lavender: { css: 'linear-gradient(135deg,#e0c3fc 0%,#8ec5fc 100%)' },
  sunset: { css: 'linear-gradient(135deg,#fa709a 0%,#fee140 100%)' },
  ocean: { css: 'linear-gradient(135deg,#4facfe 0%,#00f2fe 100%)' },
  candy: { css: 'linear-gradient(135deg,#fbc2eb 0%,#a6c1ee 100%)' },
  lemon: { css: 'linear-gradient(135deg,#fff1a8 0%,#ffd36e 100%)' },
  cream: { css: '#f6f1e7' },
  paper: { css: 'radial-gradient(#d7dbe3 1.2px, transparent 1.2px) 0 0/22px 22px, #f8f9fb' },
  cork: { css: 'radial-gradient(rgba(90,55,20,.25) 1px, transparent 1.5px) 0 0/9px 9px, #c9a275' },
  gray: { css: '#e9ecf1' },
  chalk: { css: 'radial-gradient(rgba(255,255,255,.05) 1px, transparent 1px) 0 0/6px 6px, #2f4a3c', dark: true },
  night: { css: 'linear-gradient(135deg,#232526 0%,#414345 100%)', dark: true },
  forest: { css: 'linear-gradient(135deg,#134e5e 0%,#71b280 100%)', dark: true },
  galaxy: { css: 'linear-gradient(135deg,#0f0c29 0%,#302b63 50%,#24243e 100%)', dark: true },
};

const COLORS = {
  white: '#ffffff', red: '#ffdcdc', orange: '#ffe4c6', yellow: '#fff2b3', green: '#d8f3d8',
  blue: '#d9e9ff', purple: '#e8deff', pink: '#ffdcee', gray: '#e8eaef',
};

const ICONS = ['📌', '📚', '✏️', '🎨', '🔬', '🌱', '🎵', '⚽', '🌏', '💡', '🧩', '🍎', '🗳️', '💬', '🏫', '⭐'];

const DEFAULT_SETTINGS = {
  background: 'sky',
  font: 'sans',
  reactions: 'like',
  comments: true,
  approval: false,
  locked: false,
  showAuthor: true,
  sort: 'new',
  useSections: false,
};

// ------------------------------------------------------------------
// 작은 도구
// ------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') || /^data:image\//i.test(u || '') ? u : '');
const ls = {
  get: (k, d = null) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
  del: (k) => localStorage.removeItem(k),
};

function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}

function timeAgo(iso) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 45) return '방금';
  if (d < 3600) return Math.round(d / 60) + '분 전';
  if (d < 86400) return Math.round(d / 3600) + '시간 전';
  if (d < 86400 * 7) return Math.round(d / 86400) + '일 전';
  const t = new Date(iso);
  return `${t.getFullYear()}. ${t.getMonth() + 1}. ${t.getDate()}.`;
}

function fullDate(iso) {
  const t = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}. ${t.getMonth() + 1}. ${t.getDate()}. ${p(t.getHours())}:${p(t.getMinutes())}`;
}

function avatarColor(name) {
  let h = 0;
  for (const ch of name || '?') h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 60% 52%)`;
}

function youtubeId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function toast(msg, isErr = false) {
  let box = $('.toasts');
  if (!box) {
    box = document.createElement('div');
    box.className = 'toasts';
    document.body.appendChild(box);
  }
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), isErr ? 4500 : 2600);
}

function errMsg(e) {
  const m = e?.message || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return '인터넷 연결을 확인해 주세요.';
  return m;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('복사했어요.');
}

// 사진 줄이기: 원본은 긴 변 1600px, 카드용 작은 사진은 480px (webp)
async function shrinkImage(file, maxSide, quality) {
  if (file.type === 'image/gif' && file.size < 3 * 1024 * 1024) return { blob: file, ext: 'gif' };
  const bmp = await createImageBitmap(file).catch(() => null);
  let w, h, draw;
  if (bmp) {
    w = bmp.width;
    h = bmp.height;
    draw = (ctx, cw, ch) => ctx.drawImage(bmp, 0, 0, cw, ch);
  } else {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('사진을 읽지 못했어요.'));
      i.src = URL.createObjectURL(file);
    });
    w = img.naturalWidth;
    h = img.naturalHeight;
    draw = (ctx, cw, ch) => ctx.drawImage(img, 0, 0, cw, ch);
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  draw(ctx, cw, ch);
  let blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    ext = 'jpg';
  }
  return { blob, ext };
}

// ------------------------------------------------------------------
// 상태
// ------------------------------------------------------------------

const S = {
  token: ls.get('cb-token') || (() => {
    const t = randomHex(16);
    ls.set('cb-token', t);
    return t;
  })(),
  myHash: '',
  name: ls.get('cb-name', ''),
  slug: null,
  board: null,
  sections: new Map(),
  posts: new Map(),
  comments: new Map(),
  myRx: {},
  adminKey: null,
  live: false,
  unsub: null,
  resyncTimer: null,
  dragging: false,
  fresh: new Set(),
  openPostId: null,
};

const isAdmin = () => !!S.board?.is_admin;
const settings = () => ({ ...DEFAULT_SETTINGS, ...(S.board?.settings || {}) });
const isMine = (row) => row && S.myHash && row.author_token_hash === S.myHash;
const canEdit = (p) => isAdmin() || isMine(p);
const commentsOf = (postId) =>
  [...S.comments.values()].filter((c) => c.post_id === postId).sort((a, b) => a.created_at.localeCompare(b.created_at));

function rememberBoard(board, admin) {
  const list = ls.get('cb-my-boards', []).filter((b) => b.slug !== board.slug);
  const prev = ls.get('cb-my-boards', []).find((b) => b.slug === board.slug);
  list.unshift({
    slug: board.slug,
    title: board.title,
    icon: board.icon,
    layout: board.layout,
    background: board.settings?.background || 'sky',
    admin: admin || prev?.admin || false,
    at: Date.now(),
  });
  ls.set('cb-my-boards', list.slice(0, 60));
}

// ------------------------------------------------------------------
// 주소(라우팅)
// ------------------------------------------------------------------

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query] = raw.split('?');
  const params = new URLSearchParams(query || '');
  const m = path.match(/^\/b\/([\w-]+)/);
  return m ? { name: 'board', slug: m[1], params } : { name: 'home', params };
}

async function route() {
  closeAll();
  if (S.unsub) {
    S.unsub();
    S.unsub = null;
  }
  clearInterval(S.resyncTimer);
  const r = parseRoute();
  if (r.name === 'board') {
    const k = r.params.get('k');
    if (k) {
      ls.set('cb-admin-' + r.slug, k);
      history.replaceState(null, '', '#/b/' + r.slug);
    }
    await openBoard(r.slug);
  } else {
    S.slug = null;
    S.board = null;
    renderHome();
  }
}

// ------------------------------------------------------------------
// 홈
// ------------------------------------------------------------------

function layoutThumb(key) {
  const boxes = {
    wall: [[6, 6, 26, 30], [36, 6, 26, 18], [66, 6, 26, 24], [6, 40, 26, 18], [36, 28, 26, 30], [66, 34, 26, 24]],
    grid: [[6, 8, 26, 22], [37, 8, 26, 22], [68, 8, 26, 22], [6, 36, 26, 22], [37, 36, 26, 22], [68, 36, 26, 22]],
    stream: [[30, 6, 40, 16], [30, 26, 40, 16], [30, 46, 40, 14]],
    columns: [[6, 6, 26, 8], [6, 18, 26, 16], [6, 38, 26, 14], [37, 6, 26, 8], [37, 18, 26, 22], [68, 6, 26, 8], [68, 18, 26, 12]],
    canvas: [[8, 10, 22, 18], [46, 6, 22, 16], [70, 30, 22, 20], [24, 38, 24, 18]],
    timeline: [[6, 30, 20, 22], [30, 30, 20, 22], [54, 30, 20, 22], [78, 30, 18, 22]],
  }[key];
  const line = key === 'timeline' ? '<i style="left:4%;top:20%;width:92%;height:3px;background:#3b5bfd"></i>' : '';
  return (
    line +
    boxes.map(([x, y, w, h]) => `<i style="left:${x}%;top:${y}%;width:${w}%;height:${h}%"></i>`).join('')
  );
}

function renderHome() {
  document.title = '우리 보드';
  document.body.style.background = '';
  const app = $('#app');
  const mine = ls.get('cb-my-boards', []);
  app.innerHTML = `
    <div class="home">
      <div class="home-top">
        <div class="logo"><div class="logo-mark">✦</div>우리 보드</div>
        <span class="muted">${api.mode === 'demo' ? '체험 모드' : ''}</span>
      </div>
      ${
        api.mode === 'demo'
          ? `<div class="demo-banner">지금은 <b>체험 모드</b>예요. 글은 이 브라우저에만 저장되고, 같은 컴퓨터의 다른 탭끼리만 실시간으로 보여요. 서버를 연결하면 모두 함께 쓸 수 있어요.</div>`
          : ''
      }
      <h2>새 보드 만들기</h2>
      <div class="layout-grid">
        ${Object.entries(LAYOUTS)
          .map(
            ([k, v]) => `
          <button class="layout-card" data-act="new-board" data-layout="${k}">
            <div class="layout-thumb">${layoutThumb(k)}</div>
            <b>${v.icon} ${v.name}</b><span>${v.desc}</span>
          </button>`
          )
          .join('')}
      </div>

      <h2>선생님 코드</h2>
      <div id="teacher-box">${teacherBoxHtml()}</div>

      <h2>주소로 들어가기</h2>
      <form class="join-row" data-form="join">
        <input type="text" name="code" placeholder="보드 주소나 코드를 붙여 넣으세요" autocomplete="off" />
        <button class="btn primary">들어가기</button>
      </form>

      <h2>내 보드 <span class="muted" style="font-weight:400">이 기기에서 열어 본 보드</span></h2>
      ${
        mine.length
          ? `<div class="board-list">${mine
              .map(
                (b) => `
            <a class="board-item" href="#/b/${esc(b.slug)}">
              <div class="bi-icon" style="background:${esc((BACKGROUNDS[b.background] || BACKGROUNDS.sky).css)}">${esc(b.icon)}</div>
              <div class="bi-text">
                <div class="bi-title">${esc(b.title)}</div>
                <div class="bi-sub">${esc(LAYOUTS[b.layout]?.name || '')} · ${timeAgo(new Date(b.at).toISOString())}
                ${b.admin ? ' <span class="badge">관리자</span>' : ''}</div>
              </div>
              <button class="icon-btn" title="목록에서 빼기" data-act="forget-board" data-slug="${esc(b.slug)}">✕</button>
            </a>`
              )
              .join('')}</div>`
          : `<p class="muted">아직 없어요. 위에서 새 보드를 만들어 보세요.</p>`
      }
    </div>`;
  loadTeacherBoards();
}

function teacherBoxHtml() {
  if (!ls.get('cb-teacher-key')) {
    return `<p class="muted" style="margin-top:-4px">선생님 코드를 넣으면 이 컴퓨터에서 모든 보드를 관리할 수 있어요. 다른 컴퓨터에서도 같은 코드를 넣으면 돼요.</p>
      <form class="join-row" data-form="teacher">
        <input type="password" name="code" placeholder="선생님 코드" autocomplete="current-password" />
        <button class="btn primary">확인</button>
      </form>`;
  }
  return `<div class="muted" style="margin:-4px 0 10px">✅ 선생님 코드로 들어와 있어요. 모든 보드의 관리자예요.
      <button class="btn small" data-act="teacher-logout">이 컴퓨터에서 나가기</button></div>
    <div class="board-list" id="teacher-boards"><p class="muted">불러오는 중…</p></div>`;
}

async function loadTeacherBoards() {
  const key = ls.get('cb-teacher-key');
  const box = $('#teacher-boards');
  if (!key || !box) return;
  try {
    const list = await api.teacherBoards(key);
    box.innerHTML = list.length
      ? list
          .map(
            (b) => `<a class="board-item" href="#/b/${esc(b.slug)}">
          <div class="bi-icon" style="background:${esc((BACKGROUNDS[b.background] || BACKGROUNDS.sky).css)}">${esc(b.icon)}</div>
          <div class="bi-text"><div class="bi-title">${esc(b.title)}</div>
          <div class="bi-sub">${esc(LAYOUTS[b.layout]?.name || '')} · 글 ${b.posts}${b.pending ? ` · <span class="badge warn">대기 ${b.pending}</span>` : ''}</div></div></a>`
          )
          .join('')
      : '<p class="muted">아직 보드가 없어요.</p>';
  } catch (e) {
    ls.del('cb-teacher-key');
    toast(errMsg(e), true);
    renderHome();
  }
}

function newBoardModal(layout) {
  const m = modal({
    title: `${LAYOUTS[layout].icon} ${LAYOUTS[layout].name} 보드 만들기`,
    body: `
      <div class="field"><label for="nb-title">보드 제목</label>
        <input type="text" id="nb-title" maxlength="200" placeholder="예: 3학년 2반 독서 감상" /></div>
      <div class="field"><label for="nb-desc">설명 (선택)</label>
        <input type="text" id="nb-desc" maxlength="1000" placeholder="예: 이번 주에 읽은 책을 소개해 주세요" /></div>
      <div class="field"><span class="label">아이콘</span>
        <div class="seg" id="nb-icons">${ICONS.map((i, n) => `<button type="button" class="${n ? '' : 'on'}" data-icon="${i}">${i}</button>`).join('')}</div></div>
      <div class="field"><span class="label">배경</span>
        <div class="bg-pick" id="nb-bg">${Object.entries(BACKGROUNDS)
          .map(([k, v], n) => `<button type="button" class="${n ? '' : 'on'}" data-bg="${k}" style="background:${v.css}" title="${k}"></button>`)
          .join('')}</div></div>`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="nb-go">만들기</button>`,
  });
  let icon = ICONS[0];
  let bg = 'sky';
  $('#nb-icons', m).onclick = (e) => {
    const b = e.target.closest('[data-icon]');
    if (!b) return;
    icon = b.dataset.icon;
    m.querySelectorAll('#nb-icons button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#nb-bg', m).onclick = (e) => {
    const b = e.target.closest('[data-bg]');
    if (!b) return;
    bg = b.dataset.bg;
    m.querySelectorAll('#nb-bg button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#nb-title', m).focus();
  $('#nb-go', m).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const res = await api.createBoard({
        title: $('#nb-title', m).value.trim() || '제목 없는 보드',
        description: $('#nb-desc', m).value.trim(),
        icon,
        layout,
        settings: { ...DEFAULT_SETTINGS, background: bg, sort: ['columns', 'timeline', 'canvas'].includes(layout) ? 'old' : 'new' },
      });
      ls.set('cb-admin-' + res.slug, res.admin_key);
      rememberBoard(res.board, true);
      closeAll();
      location.hash = '#/b/' + res.slug;
    } catch (err) {
      toast(errMsg(err), true);
      e.target.disabled = false;
    }
  };
}

// ------------------------------------------------------------------
// 보드 열기와 실시간
// ------------------------------------------------------------------

async function openBoard(slug) {
  S.slug = slug;
  S.adminKey = ls.get('cb-admin-' + slug) || ls.get('cb-teacher-key');
  $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">⏳</div>보드를 불러오는 중…</div>`;
  const ok = await loadBoard();
  if (!ok) return;
  render();
  S.unsub = api.subscribe(slug, S.board.admin_topic, onEvent, (status) => {
    const was = S.live;
    S.live = status === 'SUBSCRIBED';
    renderLive();
    if (S.live && !was && S.loadedOnce) resync();
    S.loadedOnce = true;
  });
  S.resyncTimer = setInterval(resync, isAdmin() && settings().approval ? 20000 : 60000);
}

async function loadBoard() {
  try {
    const data = await api.getBoard(S.slug, S.token, S.adminKey);
    if (!data) {
      $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">🔍</div>
        <p>보드를 찾을 수 없어요. 주소를 다시 확인해 주세요.</p><a class="btn" href="#/">처음으로</a></div>`;
      return false;
    }
    applySnapshot(data);
    if (S.adminKey && !data.board.is_admin) {
      if (S.adminKey === ls.get('cb-admin-' + S.slug)) ls.del('cb-admin-' + S.slug);
      S.adminKey = null;
    }
    rememberBoard(data.board, data.board.is_admin);
    return true;
  } catch (e) {
    $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">📡</div>
      <p>${esc(errMsg(e))}</p><button class="btn" onclick="location.reload()">다시 시도</button></div>`;
    return false;
  }
}

function applySnapshot(data) {
  S.board = data.board;
  S.sections = new Map(data.sections.map((s) => [s.id, s]));
  S.posts = new Map(data.posts.map((p) => [p.id, p]));
  S.comments = new Map(data.comments.map((c) => [c.id, c]));
  S.myRx = data.my_reactions || {};
}

async function resync() {
  if (!S.slug || S.dragging) return;
  try {
    const data = await api.getBoard(S.slug, S.token, S.adminKey);
    if (!data) return boardGone();
    applySnapshot(data);
    scheduleRender();
    refreshOpenPost();
  } catch {}
}

function boardGone() {
  closeAll();
  ls.set('cb-my-boards', ls.get('cb-my-boards', []).filter((b) => b.slug !== S.slug));
  $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">🗑️</div>
    <p>이 보드는 삭제되었어요.</p><a class="btn" href="#/">처음으로</a></div>`;
  S.slug = null;
}

function newer(oldRow, row) {
  return !oldRow || !oldRow.updated_at || !row.updated_at || row.updated_at >= oldRow.updated_at;
}

function onEvent(ev) {
  if (!ev || !S.board) return;
  const { type, op } = ev;
  if (type === 'board') {
    if (op === 'DELETE') return boardGone();
    const keep = { is_admin: S.board.is_admin, admin_topic: S.board.admin_topic };
    S.board = { ...S.board, ...ev.row, ...keep };
    rememberBoard(S.board, isAdmin());
  } else if (type === 'post') {
    if (op === 'DELETE') {
      S.posts.delete(ev.id);
      if (S.openPostId === ev.id) closeAll();
    } else if (op === 'PATCH') {
      const p = S.posts.get(ev.id);
      if (p) S.posts.set(ev.id, { ...p, ...ev.patch });
    } else {
      const row = ev.row;
      if (!row.approved && !isAdmin() && !isMine(row)) S.posts.delete(row.id);
      else if (newer(S.posts.get(row.id), row)) {
        if (!S.posts.has(row.id)) S.fresh.add(row.id);
        S.posts.set(row.id, row);
      }
    }
  } else if (type === 'section') {
    if (op === 'DELETE') S.sections.delete(ev.id);
    else if (newer(S.sections.get(ev.row.id), ev.row)) S.sections.set(ev.row.id, ev.row);
  } else if (type === 'comment') {
    if (op === 'DELETE') S.comments.delete(ev.id);
    else S.comments.set(ev.row.id, ev.row);
  }
  scheduleRender();
  refreshOpenPost();
}

// 내가 바꾼 것: 내 화면에 바로 반영하고 다른 화면에도 알려요.
function localChange(ev) {
  onEvent(ev);
  if (ev.type === 'post' && ev.op === 'UPSERT' && !ev.row.approved) return;
  api.broadcast(S.slug, ev);
}

// ------------------------------------------------------------------
// 보드 그리기
// ------------------------------------------------------------------

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (S.slug && S.board && !S.dragging) render();
  });
}

function render() {
  const b = S.board;
  const st = settings();
  const bg = BACKGROUNDS[st.background] || BACKGROUNDS.sky;
  document.title = `${b.icon} ${b.title} · 우리 보드`;

  let page = $('.board-page');
  if (!page) {
    $('#app').innerHTML = `<div class="board-page"><header class="board-head"></header><main class="board-body"></main></div>
      <button class="fab" data-act="compose" title="글쓰기" aria-label="글쓰기">+</button>`;
    page = $('.board-page');
  }
  page.className = `board-page font-${st.font}${bg.dark ? ' dark' : ''}`;
  page.style.background = bg.css;
  page.style.backgroundAttachment = 'fixed';

  const pending = [...S.posts.values()].filter((p) => !p.approved).length;
  $('.board-head').innerHTML = `
    <a href="#/" class="icon-btn" title="처음으로" aria-label="처음으로" style="text-decoration:none">←</a>
    <div class="bh-icon">${esc(b.icon)}</div>
    <div class="bh-text"><div class="bh-title">${esc(b.title)}</div>${b.description ? `<div class="bh-desc">${esc(b.description)}</div>` : ''}</div>
    <div class="bh-actions">
      <span class="live" title="${S.live ? '실시간 연결됨' : '연결 중'}"><i class="live-dot ${S.live ? 'on' : ''}"></i><span class="t">${S.live ? '실시간' : '연결 중'}</span></span>
      ${isAdmin() && pending ? `<button class="pending-chip" data-act="scroll-pending">승인 대기 ${pending}</button>` : ''}
      <button class="icon-btn" data-act="share" title="공유" aria-label="공유">🔗</button>
      ${isAdmin() ? `<button class="icon-btn" data-act="settings" title="보드 설정" aria-label="보드 설정">⚙️</button>` : ''}
      <button class="icon-btn" data-act="board-menu" title="더 보기" aria-label="더 보기">⋯</button>
    </div>`;

  const fab = $('.fab');
  fab.classList.toggle('hidden', st.locked && !isAdmin());

  const body = $('.board-body');
  const scrolls = [...body.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollLeft, el.scrollTop]);
  body.innerHTML = (st.locked ? `<div class="locked-note"><span>🔒 지금은 선생님만 글을 쓸 수 있어요</span></div>` : '') + renderLayout();
  scrolls.forEach(([k, l, t]) => {
    const el = body.querySelector(`[data-scroll="${k}"]`);
    if (el) {
      el.scrollLeft = l;
      el.scrollTop = t;
    }
  });
  S.fresh.clear();
  if (b.layout === 'canvas') bindCanvas();
  if (b.layout === 'columns') bindColumnsDnD();
}

function renderLive() {
  const el = $('.live');
  if (!el) return;
  el.querySelector('.live-dot').classList.toggle('on', S.live);
  el.querySelector('.t').textContent = S.live ? '실시간' : '연결 중';
}

function sortedPosts(list) {
  const st = settings();
  const arr = [...list];
  if (st.sort === 'old') arr.sort((a, b) => a.created_at.localeCompare(b.created_at));
  else if (st.sort === 'manual') arr.sort((a, b) => a.position - b.position);
  else arr.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return arr;
}

function sortedSections() {
  return [...S.sections.values()].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
}

function emptyHint() {
  const st = settings();
  if (st.locked && !isAdmin()) return `<div class="empty-hint"><div class="big">📭</div>아직 글이 없어요.</div>`;
  return `<div class="empty-hint"><div class="big">👋</div><b>첫 글을 남겨 보세요!</b>
    <p class="muted">오른쪽 아래 <b>+</b> 버튼을 누르면 글을 쓸 수 있어요.</p></div>`;
}

function renderLayout() {
  const b = S.board;
  const st = settings();
  const posts = [...S.posts.values()];
  const cls = { wall: 'layout-wall', grid: 'layout-grid-board', stream: 'layout-stream' };

  if (b.layout === 'columns') return renderColumns(posts);
  if (b.layout === 'canvas') return renderCanvas(posts);
  if (b.layout === 'timeline') return renderTimeline(posts);

  if (!posts.length) return emptyHint();
  if (st.useSections && S.sections.size) {
    const groups = sortedSections().map((s) => ({ s, posts: posts.filter((p) => p.section_id === s.id) }));
    const loose = posts.filter((p) => !p.section_id || !S.sections.has(p.section_id));
    if (loose.length) groups.push({ s: { id: '', title: '분류 안 됨' }, posts: loose });
    return groups
      .filter((g) => g.posts.length || g.s.id)
      .map(
        (g) => `<section class="group"><h2 class="group-title">${esc(g.s.title)} <span class="muted">${g.posts.length}</span></h2>
          <div class="${cls[b.layout]}">${sortedPosts(g.posts).map(postCard).join('')}</div></section>`
      )
      .join('');
  }
  return `<div class="${cls[b.layout] || 'layout-wall'}">${sortedPosts(posts).map(postCard).join('')}</div>`;
}

function renderColumns(posts) {
  const secs = sortedSections();
  const st = settings();
  const canWrite = !st.locked || isAdmin();
  const cols = secs
    .map((s) => {
      const list = posts.filter((p) => p.section_id === s.id).sort((a, b) => a.position - b.position);
      return `<div class="column" data-section="${s.id}">
        <div class="column-head"><span class="ch-title">${esc(s.title)}</span><span class="ch-count">${list.length}</span>
          ${isAdmin() ? `<button class="icon-btn" data-act="section-menu" data-id="${s.id}" aria-label="섹션 메뉴">⋯</button>` : ''}</div>
        ${canWrite ? `<button class="column-add" data-act="compose" data-section="${s.id}">+ 글쓰기</button>` : ''}
        <div class="column-body" data-drop="${s.id}">${list.map(postCard).join('')}</div>
      </div>`;
    })
    .join('');
  const loose = posts.filter((p) => !p.section_id || !S.sections.has(p.section_id));
  const looseCol = loose.length
    ? `<div class="column" data-section=""><div class="column-head"><span class="ch-title">분류 안 됨</span><span class="ch-count">${loose.length}</span></div>
        <div class="column-body" data-drop="">${loose.map(postCard).join('')}</div></div>`
    : '';
  const add = isAdmin() ? `<div class="add-column"><button class="column-add" style="width:100%" data-act="add-section">+ 섹션 추가</button></div>` : '';
  return `<div class="layout-columns" data-scroll="columns">${cols}${looseCol}${add}</div>`;
}

function renderCanvas(posts) {
  // 자리를 안 정한 글은 쓴 순서대로 바둑판처럼 놓아요 (반응이 생겨도 자리가 안 바뀌게).
  const list = [...posts].sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = 0;
  const cards = list
    .map((p) => {
      const x = p.x ?? 40 + (i % 6) * 300;
      const y = p.y ?? 40 + Math.floor(i / 6) * 260;
      i++;
      return postCard(p, `left:${x}px;top:${y}px`);
    })
    .join('');
  return `<div class="layout-canvas-wrap" data-scroll="canvas"><div class="layout-canvas">${cards}</div></div>${
    posts.length ? '' : emptyHint()
  }`;
}

function renderTimeline(posts) {
  if (!posts.length) return emptyHint();
  const list = [...posts].sort((a, b) => a.position - b.position);
  return `<div class="layout-timeline" data-scroll="timeline"><div class="timeline-track">${list
    .map((p) => `<div class="timeline-item"><div class="timeline-date">${esc(fullDate(p.created_at))}</div>${postCard(p)}</div>`)
    .join('')}</div></div>`;
}

function attachmentHtml(att, big = false) {
  if (!att) return '';
  const url = safeUrl(att.url);
  if (!url) return '';
  if (att.type === 'image') {
    const src = big ? url : safeUrl(att.thumb) || url;
    return `<div class="post-att"><img src="${esc(src)}" alt="${esc(att.name || '첨부 사진')}" loading="lazy" draggable="false" data-act="zoom" data-src="${esc(url)}" /></div>`;
  }
  const yt = youtubeId(url);
  if (yt) {
    if (big) {
      return `<div class="post-att post-video"><iframe src="https://www.youtube-nocookie.com/embed/${yt}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen title="동영상"></iframe></div>`;
    }
    return `<div class="post-att post-video" data-act="open-post"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="동영상 미리보기" loading="lazy" draggable="false" /><span class="play">▶</span></div>`;
  }
  return `<a class="post-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
    <span class="pl-ico">🔗</span><span class="pl-text"><div class="pl-host">${esc(att.name || hostOf(url))}</div><div class="pl-url">${esc(url)}</div></span></a>`;
}

function reactionsHtml(p) {
  const st = settings();
  const r = p.reactions || {};
  const mine = S.myRx[p.id] || 0;
  if (!p.approved || st.reactions === 'none') return '';
  if (st.reactions === 'like') {
    return `<button class="rx-btn ${mine ? 'on' : ''}" data-act="react" data-v="${mine ? 0 : 1}" aria-label="좋아요">${mine ? '❤️' : '🤍'} ${r.count || 0}</button>`;
  }
  if (st.reactions === 'vote') {
    return `<button class="rx-btn up ${mine > 0 ? 'on' : ''}" data-act="react" data-v="${mine > 0 ? 0 : 1}" aria-label="찬성">👍 ${r.up || 0}</button>
      <button class="rx-btn down ${mine < 0 ? 'on' : ''}" data-act="react" data-v="${mine < 0 ? 0 : -1}" aria-label="반대">👎 ${r.down || 0}</button>`;
  }
  if (st.reactions === 'star') {
    const avg = r.count ? r.sum / r.count : 0;
    const shown = mine || Math.round(avg);
    return `<span class="stars">${[1, 2, 3, 4, 5]
      .map((n) => `<button data-act="react" data-v="${mine === n ? 0 : n}" class="${n <= shown ? 'on' : ''}" aria-label="별 ${n}개">★</button>`)
      .join('')}<span class="avg">${r.count ? avg.toFixed(1) + ` (${r.count})` : ''}</span></span>`;
  }
  return '';
}

function postCard(p, style = '') {
  const st = settings();
  const n = commentsOf(p.id).length;
  const movable = (S.board.layout === 'canvas' || S.board.layout === 'columns') && canEdit(p);
  const classes = ['post', 'c-' + (p.color || 'white')];
  if (!p.approved) classes.push('pending');
  if (S.fresh.has(p.id)) classes.push('fresh');
  if (movable) classes.push('movable');
  return `<article class="${classes.join(' ')}" data-id="${p.id}" ${style ? `style="${style}"` : ''} ${
    movable && S.board.layout === 'columns' ? 'draggable="true"' : ''
  }>
    ${!p.approved ? `<div class="pending-bar"><span>⏳ ${isAdmin() ? '승인 대기 중' : '선생님 확인 뒤 보여요'}</span>${
      isAdmin() ? `<button class="btn small primary" data-act="approve">승인</button>` : ''
    }</div>` : ''}
    ${attachmentHtml(p.attachment)}
    <div class="post-inner" data-act="open-post">
      <div class="post-meta">
        ${st.showAuthor && p.author_name ? `<span class="author">${esc(p.author_name)}</span>` : ''}
        <span class="time" title="${esc(fullDate(p.created_at))}">${timeAgo(p.created_at)}</span>
        <span class="spacer"></span>
        ${canEdit(p) ? `<button class="icon-btn" data-act="post-menu" aria-label="글 메뉴">⋯</button>` : ''}
      </div>
      ${p.title ? `<h3 class="post-title">${esc(p.title)}</h3>` : ''}
      ${p.body ? `<div class="post-body clamp">${linkify(p.body)}</div>` : ''}
    </div>
    ${
      p.approved && (st.reactions !== 'none' || st.comments)
        ? `<footer class="post-foot">${reactionsHtml(p)}${
            st.comments ? `<button class="rx-btn comment-btn" data-act="open-post" aria-label="댓글">💬 ${n || ''}</button>` : ''
          }</footer>`
        : ''
    }
  </article>`;
}

// ------------------------------------------------------------------
// 캔버스 끌어서 옮기기
// ------------------------------------------------------------------

function bindCanvas() {
  const area = $('.layout-canvas');
  if (!area) return;
  area.onpointerdown = (e) => {
    const card = e.target.closest('.post.movable');
    if (!card || e.button !== 0 || e.target.closest('button, a, iframe, input, textarea')) return;
    const p = S.posts.get(card.dataset.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const ox = card.offsetLeft;
    const oy = card.offsetTop;
    let moved = false;
    card.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        S.dragging = true;
        card.classList.add('dragging');
      }
      card.style.left = Math.max(0, ox + dx) + 'px';
      card.style.top = Math.max(0, oy + dy) + 'px';
    };
    const up = async () => {
      card.removeEventListener('pointermove', move);
      card.removeEventListener('pointerup', up);
      card.removeEventListener('pointercancel', up);
      if (!moved) return;
      card.classList.remove('dragging');
      card.dataset.justDragged = '1';
      setTimeout(() => delete card.dataset.justDragged, 50);
      S.dragging = false;
      const x = Math.round(card.offsetLeft);
      const y = Math.round(card.offsetTop);
      S.posts.set(p.id, { ...p, x, y });
      try {
        const row = await api.updatePost(p.id, S.token, { x, y }, S.adminKey);
        localChange({ type: 'post', op: 'UPSERT', row });
      } catch (err) {
        toast(errMsg(err), true);
        S.posts.set(p.id, p);
        scheduleRender();
      }
    };
    card.addEventListener('pointermove', move);
    card.addEventListener('pointerup', up);
    card.addEventListener('pointercancel', up);
  };
}

// ------------------------------------------------------------------
// 칸 사이 끌어서 옮기기
// ------------------------------------------------------------------

function bindColumnsDnD() {
  const root = $('.layout-columns');
  if (!root) return;
  let dragId = null;
  const marker = document.createElement('div');
  marker.className = 'drop-marker';

  root.ondragstart = (e) => {
    const card = e.target.closest('.post[draggable]');
    if (!card) return;
    dragId = card.dataset.id;
    S.dragging = true;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
    setTimeout(() => (card.style.opacity = '.4'), 0);
  };
  root.ondragend = (e) => {
    const card = e.target.closest('.post');
    if (card) card.style.opacity = '';
    marker.remove();
    root.querySelectorAll('.drop-on').forEach((x) => x.classList.remove('drop-on'));
    S.dragging = false;
    dragId = null;
    scheduleRender();
  };
  const afterEl = (body, y) => {
    const cards = [...body.querySelectorAll('.post:not([style*="opacity"])')];
    return cards.find((c) => y < c.getBoundingClientRect().top + c.offsetHeight / 2) || null;
  };
  root.ondragover = (e) => {
    const body = e.target.closest('.column-body');
    if (!body || !dragId) return;
    e.preventDefault();
    root.querySelectorAll('.drop-on').forEach((x) => x !== body && x.classList.remove('drop-on'));
    body.classList.add('drop-on');
    const after = afterEl(body, e.clientY);
    if (after) body.insertBefore(marker, after);
    else body.appendChild(marker);
  };
  root.ondrop = async (e) => {
    const body = e.target.closest('.column-body');
    if (!body || !dragId) return;
    e.preventDefault();
    const sectionId = body.dataset.drop || null;
    const after = marker.nextElementSibling?.closest?.('.post');
    const siblings = [...S.posts.values()]
      .filter((p) => (p.section_id || null) === sectionId && p.id !== dragId)
      .sort((a, b) => a.position - b.position);
    let position;
    if (!siblings.length) position = Date.now() / 1000;
    else if (!after) position = siblings[siblings.length - 1].position + 1;
    else {
      const idx = siblings.findIndex((p) => p.id === after.dataset.id);
      const next = siblings[idx];
      const prev = siblings[idx - 1];
      position = prev ? (prev.position + next.position) / 2 : next.position - 1;
    }
    const id = dragId;
    const p = S.posts.get(id);
    S.posts.set(id, { ...p, section_id: sectionId, position });
    S.dragging = false;
    marker.remove();
    scheduleRender();
    try {
      const row = await api.updatePost(id, S.token, { section_id: sectionId, position }, S.adminKey);
      localChange({ type: 'post', op: 'UPSERT', row });
    } catch (err) {
      toast(errMsg(err), true);
      S.posts.set(id, p);
      scheduleRender();
    }
  };
}

// ------------------------------------------------------------------
// 모달, 메뉴
// ------------------------------------------------------------------

function modal({ title, body, foot = '', wide = false, onClose }) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose && onClose();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) close();
  });
  back.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  document.addEventListener('keydown', onKey);
  back._close = close;
  document.body.appendChild(back);
  return back;
}

function closeAll() {
  document.querySelectorAll('.modal-back').forEach((m) => (m._close ? m._close() : m.remove()));
  document.querySelectorAll('.menu, .lightbox, .qr-full').forEach((m) => m.remove());
  S.openPostId = null;
}

function menu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const el = document.createElement('div');
  el.className = 'menu';
  el.innerHTML = items
    .map((it, i) =>
      it === '-' ? '<hr>' : it.label ? `<div class="menu-label">${esc(it.label)}</div>` : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.text}</button>`
    )
    .join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  el.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  el.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    el.remove();
    items[+b.dataset.i].run();
  };
  setTimeout(() => {
    const off = (e) => {
      if (!el.contains(e.target)) {
        el.remove();
        document.removeEventListener('mousedown', off);
      }
    };
    document.addEventListener('mousedown', off);
  }, 0);
}

// ------------------------------------------------------------------
// 글쓰기 / 고치기
// ------------------------------------------------------------------

function composer({ post = null, sectionId = null, at = null } = {}) {
  const st = settings();
  const editing = !!post;
  let color = post?.color || 'white';
  let att = post?.attachment || null;
  let uploading = false;
  const secs = sortedSections();
  const showSections = secs.length && (S.board.layout === 'columns' || st.useSections);
  const chosenSection = post?.section_id || sectionId || (S.board.layout === 'columns' ? secs[0]?.id : '') || '';

  const m = modal({
    title: editing ? '글 고치기' : '새 글',
    body: `
      ${st.showAuthor && !editing ? `<div class="field"><label for="cp-name">이름</label>
        <input type="text" id="cp-name" maxlength="40" placeholder="이름이나 별명 (선택)" value="${esc(S.name)}" /></div>` : ''}
      <div class="field"><label for="cp-title">제목</label>
        <input type="text" id="cp-title" maxlength="200" placeholder="제목" value="${esc(post?.title || '')}" /></div>
      <div class="field"><label for="cp-body">내용</label>
        <textarea id="cp-body" maxlength="5000" placeholder="내용을 써 주세요">${esc(post?.body || '')}</textarea></div>
      <div class="field"><span class="label">첨부</span>
        <div class="att-tabs">
          <label class="btn small">📷 사진<input type="file" accept="image/*" id="cp-file" class="sr" /></label>
          <button type="button" class="btn small" id="cp-link-btn">🔗 링크 · 유튜브</button>
        </div>
        <div id="cp-link-row" class="copy-row hidden" style="margin-top:8px">
          <input type="url" id="cp-link" placeholder="https://" /><button type="button" class="btn small" id="cp-link-ok">넣기</button></div>
        <div class="att-preview" id="cp-att"></div>
      </div>
      ${showSections ? `<div class="field"><label for="cp-section">섹션</label><select id="cp-section">
        ${S.board.layout === 'columns' ? '' : '<option value="">선택 안 함</option>'}
        ${secs.map((s) => `<option value="${s.id}" ${s.id === chosenSection ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
        </select></div>` : ''}
      <div class="field"><span class="label">카드 색</span>
        <div class="color-pick" id="cp-colors">${Object.entries(COLORS)
          .map(([k, v]) => `<button type="button" data-c="${k}" class="${k === color ? 'on' : ''}" style="background:${v}" aria-label="${k}"></button>`)
          .join('')}</div></div>
      ${st.approval && !isAdmin() && !editing ? `<p class="muted">✋ 이 보드는 선생님이 확인한 뒤에 글이 보여요.</p>` : ''}`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="cp-go">${editing ? '저장' : '올리기'}</button>`,
  });

  const drawAtt = () => {
    const box = $('#cp-att', m);
    if (uploading) {
      box.innerHTML = `<div class="upload-progress">⏳ 사진을 올리는 중…</div>`;
      return;
    }
    if (!att) {
      box.innerHTML = '';
      return;
    }
    const x = `<button type="button" class="att-x" id="cp-att-x">✕ 빼기</button>`;
    if (att.type === 'image') box.innerHTML = `<img src="${esc(safeUrl(att.thumb) || safeUrl(att.url))}" alt="" />${x}`;
    else box.innerHTML = `<div style="position:relative;padding-top:30px">${x}${attachmentHtml(att)}</div>`;
    $('#cp-att-x', m).onclick = () => {
      att = null;
      drawAtt();
    };
  };
  drawAtt();

  $('#cp-colors', m).onclick = (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    color = b.dataset.c;
    m.querySelectorAll('#cp-colors button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#cp-link-btn', m).onclick = () => {
    $('#cp-link-row', m).classList.toggle('hidden');
    $('#cp-link', m).focus();
  };
  const addLink = () => {
    let u = $('#cp-link', m).value.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    const isImg = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(u);
    att = { type: isImg ? 'image' : youtubeId(u) ? 'video' : 'link', url: u, name: '' };
    $('#cp-link-row', m).classList.add('hidden');
    drawAtt();
  };
  $('#cp-link-ok', m).onclick = addLink;
  $('#cp-link', m).onkeydown = (e) => e.key === 'Enter' && (e.preventDefault(), addLink());
  $('#cp-file', m).onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast('사진 파일만 올릴 수 있어요.', true);
    uploading = true;
    drawAtt();
    try {
      const big = await shrinkImage(f, 1600, 0.82);
      const small = await shrinkImage(f, 480, 0.72);
      const [url, thumb] = await Promise.all([
        api.uploadImage(S.board.id, big.blob, big.ext),
        big.ext === 'gif' ? null : api.uploadImage(S.board.id, small.blob, small.ext),
      ]);
      att = { type: 'image', url, thumb: thumb || null, name: f.name.slice(0, 200) };
    } catch (err) {
      toast(errMsg(err), true);
    }
    uploading = false;
    drawAtt();
  };

  setTimeout(() => ($('#cp-title', m) || $('#cp-body', m)).focus(), 30);

  $('#cp-go', m).onclick = async (e) => {
    if (uploading) return toast('사진을 다 올릴 때까지 기다려 주세요.');
    const title = $('#cp-title', m).value.trim();
    const body = $('#cp-body', m).value.trim();
    if (!title && !body && !att) return toast('내용을 써 주세요.', true);
    const sectionSel = $('#cp-section', m);
    const section_id = sectionSel ? sectionSel.value || null : post?.section_id || null;
    e.target.disabled = true;
    try {
      if (editing) {
        const row = await api.updatePost(post.id, S.token, { title, body, attachment: att, color, section_id }, S.adminKey);
        localChange({ type: 'post', op: 'UPSERT', row });
      } else {
        const nameEl = $('#cp-name', m);
        if (nameEl) {
          S.name = nameEl.value.trim();
          ls.set('cb-name', S.name);
        }
        const payload = { title, body, attachment: att, color, section_id, author_name: S.name };
        if (S.board.layout === 'canvas') {
          const wrap = $('.layout-canvas-wrap');
          const pos = at || {
            x: Math.round((wrap?.scrollLeft || 0) + Math.random() * Math.max(40, (wrap?.clientWidth || 600) - 320)),
            y: Math.round((wrap?.scrollTop || 0) + 30 + Math.random() * 120),
          };
          Object.assign(payload, pos);
        }
        if (S.board.layout === 'columns' || S.board.layout === 'timeline') {
          const sib = [...S.posts.values()].filter((p) => S.board.layout === 'timeline' || (p.section_id || null) === section_id);
          payload.position = sib.length ? Math.max(...sib.map((p) => p.position)) + 1 : Date.now() / 1000;
        }
        const row = await api.createPost(S.slug, S.token, payload, S.adminKey);
        localChange({ type: 'post', op: 'UPSERT', row });
        if (!row.approved) toast('올렸어요! 선생님이 확인하면 모두에게 보여요.');
      }
      m._close();
    } catch (err) {
      toast(errMsg(err), true);
      e.target.disabled = false;
    }
  };
}

// ------------------------------------------------------------------
// 글 크게 보기 + 댓글
// ------------------------------------------------------------------

function openPost(id) {
  const p = S.posts.get(id);
  if (!p) return;
  closeAll();
  S.openPostId = id;
  const m = modal({
    title: p.title ? esc(p.title) : '글',
    wide: !!p.attachment,
    body: `<div class="detail" id="pd"></div>`,
    onClose: () => (S.openPostId = null),
  });
  m.classList.add('post-modal');
  drawPostDetail(m, true);
}

function refreshOpenPost() {
  if (!S.openPostId) return;
  const m = $('.post-modal');
  if (!m) return;
  if (!S.posts.has(S.openPostId)) return m._close();
  drawPostDetail(m, false);
}

function drawPostDetail(m, first) {
  const p = S.posts.get(S.openPostId);
  const st = settings();
  const pd = $('#pd', m);
  const keepDraft = $('#cm-body', m)?.value || '';
  const hadFocus = document.activeElement?.id === 'cm-body';
  const comments = commentsOf(p.id);
  const vid = $('.post-video iframe', pd);
  const card = `<article class="post c-${p.color || 'white'}" data-id="${p.id}">
      ${vid && !first ? '' : attachmentHtml(p.attachment, true)}
      <div class="post-inner">
        <div class="post-meta">${st.showAuthor && p.author_name ? `<span class="author">${esc(p.author_name)}</span>` : ''}
          <span class="time">${esc(fullDate(p.created_at))}</span><span class="spacer"></span>
          ${canEdit(p) ? `<button class="icon-btn" data-act="post-menu" aria-label="글 메뉴">⋯</button>` : ''}</div>
        ${p.title ? `<h3 class="post-title">${esc(p.title)}</h3>` : ''}
        ${p.body ? `<div class="post-body">${linkify(p.body)}</div>` : ''}
      </div>
      ${p.approved && st.reactions !== 'none' ? `<footer class="post-foot">${reactionsHtml(p)}</footer>` : ''}
    </article>`;
  const commentsHtml = st.comments && p.approved
    ? `<div class="comments"><b>댓글 ${comments.length}</b>
        ${comments
          .map(
            (c) => `<div class="comment"><div class="c-ava" style="background:${avatarColor(c.author_name)}">${esc((c.author_name || '?').slice(0, 1))}</div>
            <div class="c-main"><div class="c-top"><b>${esc(c.author_name || '이름 없음')}</b><span>${timeAgo(c.created_at)}</span>
            ${isAdmin() || isMine(c) ? `<button class="btn ghost small danger" data-act="del-comment" data-id="${c.id}">지우기</button>` : ''}</div>
            <div class="c-body">${linkify(c.body)}</div></div></div>`
          )
          .join('')}
        <form class="comment-form" data-form="comment">
          <div class="cf-row"><input type="text" id="cm-name" maxlength="40" placeholder="이름 (선택)" value="${esc(S.name)}" /></div>
          <textarea id="cm-body" maxlength="1000" placeholder="댓글을 남겨 주세요"></textarea>
          <div style="text-align:right"><button class="btn primary small">댓글 달기</button></div>
        </form></div>`
    : '';

  if (vid && !first) {
    // 동영상이 다시 처음부터 재생되지 않게 동영상은 그대로 두고 나머지만 바꿔요.
    const old = $('.post', pd);
    const tmp = document.createElement('div');
    tmp.innerHTML = card;
    const fresh = tmp.firstElementChild;
    fresh.insertBefore(vid.closest('.post-att'), fresh.firstChild);
    old.replaceWith(fresh);
    pd.querySelector('.comments')?.remove();
    pd.insertAdjacentHTML('beforeend', commentsHtml);
  } else {
    pd.innerHTML = card + commentsHtml;
  }
  const ta = $('#cm-body', m);
  if (ta) {
    ta.value = keepDraft;
    if (hadFocus) ta.focus();
  }
}

// ------------------------------------------------------------------
// 보드 설정
// ------------------------------------------------------------------

function settingsModal() {
  const b = S.board;
  const st = settings();
  const draft = { title: b.title, description: b.description, icon: b.icon, layout: b.layout, settings: { ...st } };
  const sw = (key, title, sub) => `<label class="switch-row"><span class="sw-text"><b>${title}</b><span>${sub}</span></span>
      <span class="toggle"><input type="checkbox" data-sw="${key}" ${st[key] ? 'checked' : ''}/><span></span></span></label>`;
  const seg = (key, opts) =>
    `<div class="seg" data-seg="${key}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(key === 'layout' ? b.layout : st[key]) === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;

  const m = modal({
    title: '보드 설정',
    wide: true,
    body: `
      <div class="field"><label for="st-title">제목</label><input type="text" id="st-title" maxlength="200" value="${esc(b.title)}" /></div>
      <div class="field"><label for="st-desc">설명</label><input type="text" id="st-desc" maxlength="1000" value="${esc(b.description)}" /></div>
      <div class="field"><label for="st-icon">아이콘 (이모지)</label><input type="text" id="st-icon" maxlength="16" value="${esc(b.icon)}" style="max-width:120px" /></div>
      <div class="field"><span class="label">레이아웃</span>${seg('layout', Object.entries(LAYOUTS).map(([k, v]) => [k, v.icon + ' ' + v.name]))}</div>
      <div class="field"><span class="label">배경</span>
        <div class="bg-pick" id="st-bg">${Object.entries(BACKGROUNDS)
          .map(([k, v]) => `<button type="button" class="${k === st.background ? 'on' : ''}" data-bg="${k}" style="background:${v.css}" title="${k}"></button>`)
          .join('')}</div></div>
      <div class="field"><span class="label">글꼴</span>${seg('font', [['sans', '기본'], ['serif', '명조'], ['hand', '손글씨'], ['mono', '고정폭']])}</div>
      <div class="field"><span class="label">반응</span>${seg('reactions', [['like', '❤️ 좋아요'], ['vote', '👍 찬반'], ['star', '⭐ 별점'], ['none', '없음']])}
        <span class="muted" style="font-size:12px">반응 종류를 바꾸면 지금까지의 반응은 지워져요.</span></div>
      <div class="field"><span class="label">글 순서 (담벼락, 그리드, 스트림)</span>${seg('sort', [['new', '새 글 먼저'], ['old', '먼저 쓴 글 먼저']])}</div>
      <div class="field">
        ${sw('comments', '댓글', '글마다 댓글을 달 수 있어요')}
        ${sw('approval', '선생님 승인 후 공개', '학생 글은 선생님이 승인해야 모두에게 보여요')}
        ${sw('showAuthor', '작성자 이름 보이기', '글과 댓글에 이름을 적고 보여 줘요')}
        ${sw('useSections', '섹션으로 묶기', '담벼락, 그리드, 스트림에서도 섹션별로 모아 보여요')}
        ${sw('locked', '글쓰기 잠그기', '선생님만 글을 쓸 수 있어요 (보기, 반응, 댓글은 가능)')}
      </div>
      ${b.layout !== 'columns' ? `<div class="field"><span class="label">섹션</span><button class="btn small" type="button" id="st-secs">섹션 관리</button></div>` : ''}`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="st-save">저장</button>`,
  });

  m.addEventListener('click', (e) => {
    const sb = e.target.closest('[data-seg] [data-v]');
    if (sb) {
      const key = sb.closest('[data-seg]').dataset.seg;
      if (key === 'layout') draft.layout = sb.dataset.v;
      else draft.settings[key] = sb.dataset.v;
      sb.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === sb));
    }
    const bgb = e.target.closest('[data-bg]');
    if (bgb) {
      draft.settings.background = bgb.dataset.bg;
      m.querySelectorAll('#st-bg button').forEach((x) => x.classList.toggle('on', x === bgb));
    }
  });
  m.addEventListener('change', (e) => {
    if (e.target.dataset.sw) draft.settings[e.target.dataset.sw] = e.target.checked;
  });
  const secBtn = $('#st-secs', m);
  if (secBtn) secBtn.onclick = () => sectionsModal();

  $('#st-save', m).onclick = async (e) => {
    e.target.disabled = true;
    draft.title = $('#st-title', m).value.trim() || b.title;
    draft.description = $('#st-desc', m).value.trim();
    draft.icon = $('#st-icon', m).value.trim() || b.icon;
    if (st.reactions !== draft.settings.reactions && !confirm('반응 종류를 바꾸면 지금까지 받은 반응이 모두 지워져요. 바꿀까요?')) {
      e.target.disabled = false;
      return;
    }
    try {
      const row = await api.updateBoard(S.slug, S.adminKey, draft);
      localChange({ type: 'board', op: 'UPSERT', row });
      if (st.reactions !== draft.settings.reactions) {
        S.myRx = {};
        await resync();
      }
      if (draft.layout === 'columns' && !S.sections.size) await resync();
      m._close();
      toast('저장했어요.');
    } catch (err) {
      toast(errMsg(err), true);
      e.target.disabled = false;
    }
  };
}

function sectionsModal() {
  const m = modal({
    title: '섹션 관리',
    body: `<div id="sec-list"></div>
      <form class="copy-row" data-form="add-section" style="margin-top:12px">
        <input type="text" id="sec-new" maxlength="200" placeholder="새 섹션 이름" /><button class="btn primary">추가</button></form>`,
  });
  const draw = () => {
    $('#sec-list', m).innerHTML =
      sortedSections()
        .map(
          (s) => `<div class="switch-row"><span class="sw-text"><b>${esc(s.title)}</b></span>
          <span><button class="btn small" data-act="rename-section" data-id="${s.id}">이름 바꾸기</button>
          <button class="btn small danger" data-act="delete-section" data-id="${s.id}">지우기</button></span></div>`
        )
        .join('') || '<p class="muted">아직 섹션이 없어요.</p>';
  };
  draw();
  m._redraw = draw;
  m.classList.add('sections-modal');
  $('[data-form="add-section"]', m).onsubmit = async (e) => {
    e.preventDefault();
    const t = $('#sec-new', m).value.trim();
    if (!t) return;
    await addSection(t);
    $('#sec-new', m).value = '';
    draw();
  };
}

async function addSection(title) {
  try {
    const row = await api.saveSection(S.slug, S.adminKey, null, title);
    localChange({ type: 'section', op: 'UPSERT', row });
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function renameSection(id) {
  const s = S.sections.get(id);
  const t = prompt('섹션 이름', s.title);
  if (!t || !t.trim()) return;
  try {
    const row = await api.saveSection(S.slug, S.adminKey, id, t.trim());
    localChange({ type: 'section', op: 'UPSERT', row });
    $('.sections-modal')?._redraw?.();
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function deleteSection(id) {
  const s = S.sections.get(id);
  const n = [...S.posts.values()].filter((p) => p.section_id === id).length;
  if (!confirm(`'${s.title}' 섹션을 지울까요?${n ? `\n이 섹션의 글 ${n}개도 함께 지워져요.` : ''}`)) return;
  try {
    await api.deleteSection(S.slug, S.adminKey, id);
    [...S.posts.values()].forEach((p) => p.section_id === id && localChange({ type: 'post', op: 'DELETE', id: p.id }));
    localChange({ type: 'section', op: 'DELETE', id });
    $('.sections-modal')?._redraw?.();
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function moveSection(id, dir) {
  const list = sortedSections();
  const i = list.findIndex((s) => s.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  const a = list[i];
  const b = list[j];
  try {
    const [ra, rb] = await Promise.all([
      api.saveSection(S.slug, S.adminKey, a.id, a.title, b.position),
      api.saveSection(S.slug, S.adminKey, b.id, b.title, a.position),
    ]);
    localChange({ type: 'section', op: 'UPSERT', row: ra });
    localChange({ type: 'section', op: 'UPSERT', row: rb });
  } catch (err) {
    toast(errMsg(err), true);
  }
}

// ------------------------------------------------------------------
// 공유, QR, 내보내기
// ------------------------------------------------------------------

// 관리자 링크에는 이 보드 전용 열쇠만 넣어요. 선생님 코드는 절대 링크에 넣지 않아요.
function boardKey() {
  return ls.get('cb-admin-' + S.slug);
}
function boardUrl(withKey = false) {
  const base = location.href.split('#')[0];
  const k = withKey ? boardKey() : null;
  return `${base}#/b/${S.slug}${k ? '?k=' + k : ''}`;
}

function qrSvg(text, cell = 6) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

function shareModal() {
  const url = boardUrl();
  const m = modal({
    title: '공유하기',
    body: `
      <div class="field"><span class="label">참여 링크</span>
        <div class="copy-row"><input type="text" readonly value="${esc(url)}" /><button class="btn primary" data-copy="${esc(url)}">복사</button></div></div>
      <div class="field"><span class="label">QR 코드 (휴대폰 카메라로 찍으면 들어와요)</span>
        <div class="share-qr">${qrSvg(url)}</div>
        <button class="btn" data-act="qr-full" style="margin-top:8px">📺 크게 띄우기 (화면에 보여 주기)</button></div>
      ${
        isAdmin() && !boardKey()
          ? `<p class="muted">선생님 코드로 관리하고 있어요. 다른 컴퓨터에서도 홈 화면에서 선생님 코드를 넣으면 돼요.</p>`
          : ''
      }
      ${
        isAdmin() && boardKey()
          ? `<div class="field"><span class="label">관리자 링크 (다른 컴퓨터나 동료 선생님용)</span>
            <div class="warn-box">이 링크를 연 사람은 누구나 이 보드를 고치고 지울 수 있어요. 학생에게는 주지 마세요.</div>
            <div class="copy-row" style="margin-top:8px"><input type="text" readonly value="${esc(boardUrl(true))}" />
            <button class="btn" data-copy="${esc(boardUrl(true))}">복사</button></div></div>`
          : ''
      }`,
  });
  m.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) copyText(c.dataset.copy);
  });
}

function qrFull() {
  const el = document.createElement('div');
  el.className = 'qr-full';
  el.innerHTML = `<div class="qf-title">${esc(S.board.icon)} ${esc(S.board.title)}</div>${qrSvg(boardUrl(), 10)}<div class="qf-url">${esc(
    boardUrl()
  )}</div><div class="muted">아무 곳이나 누르면 닫혀요</div>`;
  el.onclick = () => el.remove();
  document.body.appendChild(el);
}

function exportCsv() {
  const st = settings();
  const rows = [['섹션', '제목', '내용', '첨부', '작성자', '작성 시각', '승인', '반응', '댓글']];
  const posts = S.board.layout === 'columns' || S.board.layout === 'timeline'
    ? [...S.posts.values()].sort((a, b) => a.position - b.position)
    : sortedPosts(S.posts.values());
  posts.forEach((p) => {
    const r = p.reactions || {};
    const rx =
      st.reactions === 'like' ? `좋아요 ${r.count || 0}` :
      st.reactions === 'vote' ? `찬성 ${r.up || 0} / 반대 ${r.down || 0}` :
      st.reactions === 'star' ? (r.count ? `별점 ${(r.sum / r.count).toFixed(1)} (${r.count}명)` : '') : '';
    rows.push([
      S.sections.get(p.section_id)?.title || '',
      p.title,
      p.body,
      p.attachment?.url?.startsWith('data:') ? '(사진)' : p.attachment?.url || '',
      p.author_name,
      fullDate(p.created_at),
      p.approved ? '예' : '대기',
      rx,
      commentsOf(p.id).map((c) => `${c.author_name || '이름 없음'}: ${c.body}`).join('\n'),
    ]);
  });
  const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `${S.board.title.replace(/[\\/:*?"<>|]/g, '_')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ------------------------------------------------------------------
// 클릭 처리 (한 곳에서)
// ------------------------------------------------------------------

async function react(p, v) {
  const before = { rx: S.myRx[p.id] || 0, reactions: p.reactions };
  S.myRx[p.id] = v;
  scheduleRender();
  try {
    const summary = await api.react(p.id, S.token, v);
    if (!v) delete S.myRx[p.id];
    localChange({ type: 'post', op: 'PATCH', id: p.id, patch: { reactions: summary } });
  } catch (err) {
    S.myRx[p.id] = before.rx;
    toast(errMsg(err), true);
    scheduleRender();
  }
}

function postMenu(anchor, p) {
  const items = [{ text: '✏️ 고치기', run: () => composer({ post: p }) }];
  const st = settings();
  if (isAdmin()) {
    items.push(
      p.approved
        ? { text: '🙈 숨기기 (승인 취소)', run: () => setApproved(p, false) }
        : { text: '✅ 승인하기', run: () => setApproved(p, true) }
    );
  }
  items.push({ label: '카드 색' });
  items.push({
    text: Object.entries(COLORS)
      .map(([k, v]) => `<span data-color="${k}" style="display:inline-block;width:18px;height:18px;border-radius:50%;background:${v};border:1px solid rgba(0,0,0,.15)"></span>`)
      .join(' '),
    run: () => {},
  });
  const secs = sortedSections();
  if (secs.length && (S.board.layout === 'columns' || st.useSections)) {
    items.push('-', { label: '섹션 옮기기' });
    secs.filter((s) => s.id !== p.section_id).forEach((s) => items.push({ text: '→ ' + esc(s.title), run: () => movePost(p, s.id) }));
  }
  items.push('-', { text: '🗑️ 지우기', danger: true, run: () => deletePost(p) });
  menu(anchor, items);
  // 색 고르기는 메뉴 안에서 바로
  document.querySelector('.menu')?.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-color]');
    if (!c) return;
    e.stopPropagation();
    document.querySelector('.menu')?.remove();
    try {
      const row = await api.updatePost(p.id, S.token, { color: c.dataset.color }, S.adminKey);
      localChange({ type: 'post', op: 'UPSERT', row });
    } catch (err) {
      toast(errMsg(err), true);
    }
  }, true);
}

async function setApproved(p, v) {
  try {
    const row = await api.updatePost(p.id, S.token, { approved: v }, S.adminKey);
    localChange({ type: 'post', op: 'UPSERT', row });
    if (!v) api.broadcast(S.slug, { type: 'post', op: 'DELETE', id: p.id });
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function movePost(p, sectionId) {
  const sib = [...S.posts.values()].filter((x) => x.section_id === sectionId);
  const position = sib.length ? Math.max(...sib.map((x) => x.position)) + 1 : Date.now() / 1000;
  try {
    const row = await api.updatePost(p.id, S.token, { section_id: sectionId, position }, S.adminKey);
    localChange({ type: 'post', op: 'UPSERT', row });
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function deletePost(p) {
  if (!confirm('이 글을 지울까요? 되돌릴 수 없어요.')) return;
  try {
    await api.deletePost(p.id, S.token, S.adminKey);
    localChange({ type: 'post', op: 'DELETE', id: p.id });
    if (S.openPostId === p.id) closeAll();
  } catch (err) {
    toast(errMsg(err), true);
  }
}

function boardMenu(anchor) {
  const items = [
    { text: '🔗 공유 · QR 코드', run: shareModal },
    { text: '📥 엑셀(CSV)로 내보내기', run: exportCsv },
    { text: '🖨️ 인쇄 · PDF로 저장', run: () => window.print() },
    { text: '🔄 새로 고침', run: () => resync().then(() => toast('최신 내용으로 바꿨어요.')) },
  ];
  if (isAdmin()) {
    items.push('-', { text: '⚙️ 보드 설정', run: settingsModal });
    items.push({ text: '🗑️ 보드 지우기', danger: true, run: deleteBoard });
  }
  menu(anchor, items);
}

async function deleteBoard() {
  const t = prompt(`보드를 지우면 글, 댓글이 모두 사라지고 되돌릴 수 없어요.\n지우려면 보드 제목 '${S.board.title}'을(를) 그대로 써 주세요.`);
  if (t == null) return;
  if (t.trim() !== S.board.title.trim()) return toast('제목이 달라서 지우지 않았어요.', true);
  try {
    await api.deleteBoard(S.slug, S.adminKey);
    ls.del('cb-admin-' + S.slug);
    ls.set('cb-my-boards', ls.get('cb-my-boards', []).filter((b) => b.slug !== S.slug));
    toast('보드를 지웠어요.');
    location.hash = '#/';
  } catch (err) {
    toast(errMsg(err), true);
  }
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const card = el.closest('.post');
  const p = card ? S.posts.get(card.dataset.id) : null;

  switch (act) {
    case 'new-board':
      return newBoardModal(el.dataset.layout);
    case 'teacher-logout':
      ls.del('cb-teacher-key');
      return renderHome();
    case 'forget-board':
      e.preventDefault();
      ls.set('cb-my-boards', ls.get('cb-my-boards', []).filter((b) => b.slug !== el.dataset.slug));
      return renderHome();
    case 'compose':
      return composer({ sectionId: el.dataset.section || null });
    case 'open-post':
      if (e.target.closest('a, button:not([data-act="open-post"])') || card?.dataset.justDragged) return;
      if (el.closest('.post-modal')) return;
      return p && openPost(p.id);
    case 'post-menu':
      e.stopPropagation();
      return p && postMenu(el, p);
    case 'react':
      e.stopPropagation();
      return p && react(p, Number(el.dataset.v));
    case 'approve':
      return p && setApproved(p, true);
    case 'zoom': {
      if (card?.dataset.justDragged) return;
      const lb = document.createElement('div');
      lb.className = 'lightbox';
      lb.innerHTML = `<img src="${esc(safeUrl(el.dataset.src))}" alt="" />`;
      lb.onclick = () => lb.remove();
      return document.body.appendChild(lb);
    }
    case 'del-comment':
      if (!confirm('댓글을 지울까요?')) return;
      try {
        await api.deleteComment(el.dataset.id, S.token, S.adminKey);
        localChange({ type: 'comment', op: 'DELETE', id: el.dataset.id });
      } catch (err) {
        toast(errMsg(err), true);
      }
      return;
    case 'share':
      return shareModal();
    case 'qr-full':
      return qrFull();
    case 'settings':
      return settingsModal();
    case 'board-menu':
      return boardMenu(el);
    case 'scroll-pending': {
      const first = document.querySelector('.post.pending');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      return;
    }
    case 'add-section': {
      const t = prompt('새 섹션 이름', `섹션 ${S.sections.size + 1}`);
      if (t && t.trim()) addSection(t.trim());
      return;
    }
    case 'section-menu': {
      const id = el.dataset.id;
      return menu(el, [
        { text: '✏️ 이름 바꾸기', run: () => renameSection(id) },
        { text: '◀ 왼쪽으로', run: () => moveSection(id, -1) },
        { text: '▶ 오른쪽으로', run: () => moveSection(id, 1) },
        '-',
        { text: '🗑️ 섹션 지우기', danger: true, run: () => deleteSection(id) },
      ]);
    }
    case 'rename-section':
      return renameSection(el.dataset.id);
    case 'delete-section':
      return deleteSection(el.dataset.id);
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  if (form.dataset.form === 'join') {
    const v = form.code.value.trim();
    const m = v.match(/#\/b\/([\w-]+)/) || v.match(/^([\w-]{4,})$/);
    if (!m) return toast('주소를 다시 확인해 주세요.', true);
    location.hash = '#/b/' + m[1];
  }
  if (form.dataset.form === 'teacher') {
    const code = form.code.value.trim();
    if (code.length < 8) return toast('선생님 코드는 8글자 이상이에요.', true);
    try {
      await api.teacherBoards(code);
      ls.set('cb-teacher-key', code);
      toast('선생님 코드를 확인했어요.');
      renderHome();
    } catch (err) {
      toast(errMsg(err), true);
    }
  }
  if (form.dataset.form === 'comment') {
    const body = $('#cm-body', form).value.trim();
    const name = $('#cm-name', form).value.trim();
    if (!body) return;
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      if (name !== S.name) {
        S.name = name;
        ls.set('cb-name', name);
      }
      const row = await api.addComment(S.openPostId, S.token, name, body);
      $('#cm-body', form).value = '';
      localChange({ type: 'comment', op: 'UPSERT', row });
    } catch (err) {
      toast(errMsg(err), true);
    }
    btn.disabled = false;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.slug) resync();
});

// 시간 표시("3분 전")를 1분마다 새로 고쳐요.
setInterval(() => S.slug && !document.querySelector('.modal-back') && scheduleRender(), 60000);

// ------------------------------------------------------------------
// 시작
// ------------------------------------------------------------------

(async () => {
  S.myHash = await sha256(S.token);
  window.addEventListener('hashchange', route);
  route();
})();
