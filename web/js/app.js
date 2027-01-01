import { renderColumnWallpaper } from './column-wallpaper.js';
import { CANVAS_STARTERS, createCanvasStarter } from './canvas-starters.js';
import { boardAge, mountDashboard, dashboardPanels, isBookmarked, toggleBookmark, homeView, homeHash } from './dashboard.js';
import { createSandbox, previewObject } from './sandbox.js';
import { readObject, bodyText } from './canvas-model.js';
import { createApi, sha256, randomHex } from './api.js';
import { buildArchive, parseArchive, restoreArchive, drive } from './archive.js';
import './pdf-preview.js';

const api = createApi();
// 같은 기기에서 체험 모드와 운영 보드의 목록·인증 정보를 섞지 않아요.
const teacherKey = api.mode === 'demo' ? 'cb-demo-teacher-key' : 'cb-teacher-key';
const recentKey = api.mode === 'demo' ? 'cb-demo-my-boards' : 'cb-my-boards';

// ------------------------------------------------------------------
// 상수
// ------------------------------------------------------------------

const LAYOUTS = {
  wall: { name: '담벼락', desc: '벽돌처럼 빽빽하게 붙여요', icon: '🧱' },
  grid: { name: '그리드', desc: '줄 맞춰 반듯하게 놓아요', icon: '🔲' },
  stream: { name: '스트림', desc: '위에서 아래로 한 줄로 읽어요', icon: '📜' },
  columns: { name: '칸 나누기', desc: '섹션별 칸에 모아요', icon: '🗂️' },
  canvas: { name: '샌드박스', desc: '캔버스에 자유롭게 그리고 배치해요', icon: '🎨' },
  timeline: { name: '타임라인', desc: '순서대로 가로로 이어요', icon: '⏳' },
  rows: { name: '행 나누기', desc: '섹션을 가로줄로 나눠요', icon: '🧾' },
  map: { name: '지도', desc: '장소에 글을 꽂아요', icon: '🗺️' },
  table: { name: '표', desc: '한눈에 표로 정리해요', icon: '📋' },
};

const TEMPLATES = [
  { icon: '🧠', title: 'KWL 차트', desc: '알고 있는 것 · 알고 싶은 것 · 배운 것', layout: 'columns', sections: ['K 알고 있는 것', 'W 알고 싶은 것', 'L 배운 것'], bg: 'lavender' },
  { icon: '⚖️', title: '찬반 토론', desc: '찬성과 반대로 나눠 의견 모으기', layout: 'columns', sections: ['👍 찬성', '👎 반대'], settings: { reactions: 'vote' }, bg: 'peach' },
  { icon: '🙋', title: '질문 받기', desc: '좋아요 많은 질문이 위로', layout: 'stream', settings: { sort: 'popular' }, bg: 'sky' },
  { icon: '✅', title: '출석 체크', desc: '오늘 기분과 함께 이름 남기기', layout: 'grid', settings: { comments: false }, bg: 'mint' },
  { icon: '💡', title: '브레인스토밍', desc: '자유롭게 붙이고 선으로 잇기', layout: 'canvas', bg: 'paper' },
  { icon: '👥', title: '모둠 활동', desc: '모둠별로 한 줄씩', layout: 'rows', sections: ['1모둠', '2모둠', '3모둠', '4모둠'], bg: 'cream' },
  { icon: '🌟', title: '연수 소감', desc: '별점과 함께 한 줄 소감', layout: 'wall', settings: { reactions: 'star' }, bg: 'sunset' },
  { icon: '🖼️', title: '작품 전시회', desc: '선생님 확인 뒤 공개되는 갤러리', layout: 'grid', settings: { approval: true, reactions: 'like' }, bg: 'gray' },
  { icon: '📍', title: '우리 동네 지도', desc: '장소마다 이야기 꽂기', layout: 'map', bg: 'sky' },
  { icon: '📖', title: '독서 기록', desc: '읽은 순서대로 이어 가기', layout: 'timeline', bg: 'lemon' },
  { icon: '💯', title: '과제 제출', desc: '선생님이 점수를 매겨요', layout: 'table', settings: { reactions: 'grade', approval: false }, bg: 'gray' },
];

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
  loginRequired: false,
  frozen: false,
  filter: true,
  showTime: true,
  backgroundImage: '',
};

// ------------------------------------------------------------------
// 작은 도구
// ------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') || /^data:(image\/(png|jpe?g|gif|webp)|audio\/|video\/|application\/pdf)/i.test(u || '') ? u : '');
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

// 글자 꾸미기: **굵게**, *기울임*, ~~취소선~~, - 목록
function fmt(text) {
  return linkify(text)
    .split('\n')
    .map((line) => line.replace(/^\s*[-•]\s+/, '• '))
    .join('\n')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
}

function avatarHtml(name, url, cls = 'ava') {
  if (/^https:\/\//.test(url || '')) return `<img class="${cls}" src="${esc(url)}" alt="" referrerpolicy="no-referrer" loading="lazy" />`;
  return `<span class="${cls}" style="background:${avatarColor(name)}">${esc((name || '?').trim().slice(0, 1) || '?')}</span>`;
}

function fileSize(n) {
  if (!n) return '';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + 'KB';
  return (n / 1024 / 1024).toFixed(1) + 'MB';
}

function fileIcon(name = '', mime = '') {
  const e = (name.split('.').pop() || '').toLowerCase();
  if (mime === 'application/pdf' || e === 'pdf') return '📕';
  if (/^(ppt|pptx|key)$/.test(e)) return '📙';
  if (/^(xls|xlsx|csv)$/.test(e)) return '📗';
  if (/^(doc|docx|hwp|hwpx|txt)$/.test(e)) return '📘';
  if (/^(zip)$/.test(e)) return '🗜️';
  return '📄';
}

const cssUrl = (u) => `url("${String(u).replace(/["\\\n\r]/g, '')}")`;

function timeAgo(iso, relativeDays = 7) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 45) return '방금';
  if (d < 3600) return Math.round(d / 60) + '분 전';
  if (d < 86400) return Math.round(d / 3600) + '시간 전';
  if (d < 86400 * relativeDays) return Math.round(d / 86400) + '일 전';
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
  user: null,
  googleOwner: false,
  myVotes: {},
  viewers: 0,
  query: '',
  map: null,
  connectFrom: null,
};

const isAdmin = () => !!S.board?.is_admin;
const settings = () => ({ ...DEFAULT_SETTINGS, ...(S.board?.settings || {}) });
const isMine = (row) =>
  !!row && ((S.myHash && row.author_token_hash === S.myHash) || (!!S.user && row.author_user_id === S.user.id));
const isScheduled = (p) => !!p.publish_at && new Date(p.publish_at).getTime() > Date.now();
const isPublic = (p) => p.approved && !isScheduled(p);
const canWrite = () => isAdmin() || (!settings().locked && !settings().frozen);
const needLogin = () => settings().loginRequired && !S.user && !isAdmin();
const userName = () => S.user?.user_metadata?.full_name || S.user?.user_metadata?.name || S.user?.email?.split('@')[0] || '';
const userAvatar = () => S.user?.user_metadata?.avatar_url || S.user?.user_metadata?.picture || '';
const canEdit = (p) => isAdmin() || isMine(p);
// 교사가 방문자의 도구함을 간소화할 때 쓰는 표시 설정이에요.
function toolVisible(key) {
  const hidden = S.board?.settings?.canvasHiddenTools;
  return S.board?.layout !== 'canvas' || isAdmin() || !Array.isArray(hidden) || !hidden.includes(key);
}
const commentsOf = (postId) =>
  [...S.comments.values()].filter((c) => c.post_id === postId).sort((a, b) => a.created_at.localeCompare(b.created_at));

// 선생님으로 방문한 보드의 표지와 열람 시간은 현재 탭에서만 기억해요.
const teacherVisits = new Map();
let firstOwnerVisit = true;
// 구글 관리자로 만든 보드의 공유용 열쇠는 기기에 남기지 않아요.
const sessionBoardKeys = new Map();
const teacherAccess = () => S.googleOwner || !!ls.get(teacherKey);
const teacherCredential = () => S.googleOwner ? null : ls.get(teacherKey);
function saveBoardKey(slug, key) {
  if (S.googleOwner) sessionBoardKeys.set(slug, key);
  else ls.set('cb-admin-' + slug, key);
}

function rememberBoard(board, admin) {
  const at = Date.now();
  const coverImage = dashboardCover(board.settings?.coverImage || board.settings?.backgroundImage);
  if (admin && (S.googleOwner || ((S.user || ls.get(teacherKey)) && !ls.get('cb-admin-' + board.slug)))) {
    teacherVisits.set(board.slug, coverImage ? { at, coverImage } : { at });
    return;
  }
  const recent = ls.get(recentKey, []);
  const list = recent.filter((b) => b.slug !== board.slug);
  const prev = recent.find((b) => b.slug === board.slug);
  list.unshift({
    slug: board.slug,
    title: board.title,
    icon: board.icon,
    layout: board.layout,
    background: board.settings?.background || 'sky',
    coverImage,
    updated_at: board.updated_at,
    author: board.author,
    admin: admin || prev?.admin || false,
    at,
  });
  ls.set(recentKey, list.slice(0, 60));
}

// ------------------------------------------------------------------
// 주소(라우팅)
// ------------------------------------------------------------------

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query] = raw.split('?');
  const params = new URLSearchParams(query || '');
  const m = path.match(/^\/b\/([\w-]+)/);
  return m ? { name: 'board', slug: m[1], params } : { name: 'home', view: homeView(path), params };
}

let sandbox = null;
function leaveSandbox() {
  sandbox?.dispose();
  sandbox = null;
}

async function route() {
  api.media?.clear();
  leaveSandbox();
  closeAll();
  if (S.map) {
    S.map.remove();
    S.map = null;
  }
  if (S.unsub) {
    S.unsub();
    S.unsub = null;
  }
  clearInterval(S.resyncTimer);
  S.query = '';
  const r = parseRoute();
  if (r.name === 'board') {
    const k = r.params.get('k');
    if (k) {
      saveBoardKey(r.slug, k);
      history.replaceState(null, '', '#/b/' + r.slug);
    }
    await openBoard(r.slug);
    if (S.board?.slug !== r.slug || !$('.board-page')) return;
    const postId = r.params.get('post');
    if (S.posts.has(postId)) {
      const post = S.posts.get(postId);
      if (sandbox && post.section_id) sandbox.pages.go(post.section_id);
      openPost(postId);
    } else if (r.params.has('section')) {
      const section = [...document.querySelectorAll('.column[data-section]')].find(el => el.dataset.section === r.params.get('section'));
      section?.scrollIntoView({ block:'center', inline:'center' });
    }
    if (r.params.has('present') && S.board?.slug === r.slug && $('.board-page')) {
      history.replaceState(null, '', '#/b/' + r.slug);
      slideshow();
    }
  } else {
    S.slug = null;
    S.board = null;
    // 홈 안에서 뒤로·앞으로 갈 때는 화면을 새로 그리지 않고 보이는 목록만 바꿔요.
    if (homeNav?.root.isConnected) homeNav.go(r.view);
    else renderHome(undefined, r.view);
  }
}

// ------------------------------------------------------------------
// 홈
// ------------------------------------------------------------------



function dashboardCover(url) {
  if (typeof url !== 'string') return;
  if (/^https:\/\//i.test(url)) {
    try {
      const image = new URL(url);
      if (!image.username && !image.password) return image.href;
    } catch { return; }
  }
  if (api.mode === 'demo' && url.length <= 102400 && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(url)) return url;
}

function layoutThumb(key) {
  return `<svg viewBox="0 0 234 109" aria-hidden="true"><use href="assets/layouts.svg#${key}"/></svg>`;
}

function recentBoardHtml(b) {
  const cover = typeof b.thumbnail === 'string' && b.thumbnail.length <= 65536 && /^UklGR[A-Za-z0-9+/]+=*$/.test(b.thumbnail)
    ? 'data:image/webp;base64,' + b.thumbnail
    : dashboardCover(b.coverImage) || dashboardCover(b.backgroundImage);
  const author = typeof b.author === 'string' ? b.author.trim() : '';
  return `<div class="recent-board" data-slug="${esc(b.slug)}" data-modified="${esc(b.updated_at)}">
    <a class="board-item" href="#/b/${esc(b.slug)}">
      <span class="bi-icon" data-wallpaper="${esc(b.background)}" style="background:${esc((BACKGROUNDS[b.background] || BACKGROUNDS.sky).css)}">${cover ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(cover)}">` : ''}</span>
      <span class="bi-text">
        <span class="bi-title">${esc(b.title)}</span>
        <span class="bi-sub">${author ? `<span class="bi-author">${esc(author)}</span>` : ''}<time></time></span>
      </span>
    </a>
    <button class="icon-btn" title="더 보기" aria-label="${esc(b.title)} 더 보기" popovertarget="item-${esc(b.slug)}"><svg class="ui-icon" aria-hidden="true"><use href="#i-dots"/></svg></button>
    <div class="library-menu" id="item-${esc(b.slug)}" popover></div>
  </div>`;
}

let homeNav = null;
function renderHome(verifiedBoards, view = 'recent') {
  // 주소 없이 다시 그릴 때(로그인, 선생님 코드 확인 등)는 최근 화면으로 돌아가요.
  // 로그인 직후처럼 주소 끝에 다른 정보(#access_token 등)가 붙어 있을 때는 건드리지 않아요.
  if ((!location.hash || location.hash.startsWith('#/')) && (location.hash || '#/') !== homeHash(view)) {
    history.replaceState(null, '', homeHash(view));
  }
  document.title = '우리 보드';
  document.body.style.background = '';
  const app = $('#app');
  const mine = ls.get(recentKey, []);
  const manageLabel = S.googleOwner ? '보드 관리' : '선생님 코드';
  if (!teacherAccess()) teacherVisits.clear();
  app.innerHTML = `
    <div class="home">
      <nav class="home-top" aria-label="화면 선택">
        <div class="logo">
          <a href="#/" aria-label="우리 보드 홈" data-home="recent"><img src="assets/board.svg" width="23" height="21" alt="우리 보드"></a>
          <button popovertarget="work-menu"><span id="workspace-name">개인</span><svg class="ui-icon" aria-hidden="true" viewBox="0 0 16 16"><path d="m3 5 5 5 5-5"/></svg></button>
        </div>
        <label><input class="sr" type="radio" name="view" id="home-recent" checked>홈</label>
        <label><input class="sr" type="radio" name="view" id="home-gallery">갤러리</label>
        <label><input class="sr" type="radio" name="view" id="home-learn">배우기</label>
        <button type="button" popovertarget="join-pop">합류하기</button>
        <label class="make-link"><input class="sr" type="radio" name="view" id="home-create">+ 만들기</label>
        <span class="spacer"></span>
        ${api.mode === 'demo' ? `<details class="demo-banner">
          <summary>체험 모드</summary>
          <div>글은 이 브라우저에만 저장되고, 같은 컴퓨터의 다른 탭끼리만 실시간으로 보여요. 서버를 연결하면 모두 함께 쓸 수 있어요.</div>
        </details>` : ''}
        <label class="home-gear" for="home-teacher" title="${manageLabel}"><svg class="ui-icon" aria-hidden="true"><use href="#i-settings"/></svg><span class="sr">${manageLabel}</span></label>
        ${S.user ? '' : loginHtml()}
        <button class="dashboard-profile" popovertarget="profile-menu" aria-label="내 메뉴">${avatarHtml(userName() || '나', userAvatar(), 'ava sm')}</button>
      </nav>
      ${dashboardPanels({ owner: S.googleOwner, name: esc(userName()), avatar: avatarHtml(userName() || '나', userAvatar()), email: esc(S.user?.email), signedIn: !!S.user, drive: api.auth.available, layouts: LAYOUTS, esc })}
      <aside class="home-side">
        <p><b>안녕하세요${userName() ? ' ' + esc(userName()) + ' 님' : ''}</b><br>즐거운 ${new Date().toLocaleDateString('ko-KR', { weekday: 'long' })}입니다!</p>
        <div class="library-side">
          <div class="library-search"><svg class="ui-icon" aria-hidden="true"><use href="#i-search"/></svg><input type="search" aria-label="보드 검색" placeholder="보드 검색"></div>
          <div id="library-tabs"></div>
        </div>
        <div class="create-side">
          <label for="home-create"><svg class="ui-icon" aria-hidden="true"><use href="#i-edit"/></svg> 처음부터 시작하기</label>
          <label for="home-gallery"><svg class="ui-icon" aria-hidden="true"><use href="#i-grid"/></svg> 템플릿</label>
        </div>
        <div class="gallery-side">
          <div class="library-search"><svg class="ui-icon" aria-hidden="true"><use href="#i-search"/></svg><input type="search" aria-label="템플릿 검색" placeholder="템플릿 검색"></div>
          <div class="side-caption">레이아웃</div>
          ${Object.entries(LAYOUTS).map(([k,v])=>`<label><input type="checkbox" value="${k}"> ${v.name}</label>`).join('')}
        </div>
        <div class="manage-side">
        <label><input type="radio" class="sr" name="view" id="home-teacher"><svg class="ui-icon" aria-hidden="true"><use href="#i-settings"/></svg> ${manageLabel}</label>
        <label><input type="radio" class="sr" name="view" id="home-import"><svg class="ui-icon" aria-hidden="true"><use href="#i-folder"/></svg> 가져오기</label>
        </div>
      </aside>
      <main class="home-content">
        <section class="recent-view">
          <h1><span id="list-title">최근</span><small><button data-sort="name">이름</button><button data-sort="date" aria-pressed="true">최근 조회</button></small></h1>
          <div id="library-note"></div>
          <div class="board-list">
            <label class="board-item new-item" for="home-create">
              <span class="bi-icon"><svg class="ui-icon" aria-hidden="true"><use href="#i-plus"/></svg></span><span class="bi-title">보드 만들기</span>
            </label>
          </div>
        </section>

        <div id="library-empty" hidden></div>
        <section class="create-view">
          <h1>보드 만들기</h1>
          <h2>콘텐츠를 수집하고 정리할 수 있는 보드를 만드세요</h2>
          <div class="layout-grid">
            ${Object.entries({ wall: '담벼락', columns: '컬럼', table: '테이블', timeline: '타임라인', map: '지도' }).map(([k, title]) => `
              <button class="layout-card" data-act="new-board" data-layout="${k}" title="${LAYOUTS[k].desc}">
                <span class="layout-thumb" aria-hidden="true">${layoutThumb(k)}</span>
                <span>${title}</span><span class="sr">${LAYOUTS[k].desc}</span>
              </button>`).join('')}
            <h2>함께 그림을 그리고 브레인스토밍할 수 있는 샌드박스를 만드세요</h2>
            <button class="layout-card" data-act="new-board" data-layout="canvas">
              <span class="layout-thumb">${layoutThumb('canvas')}</span><span>화이트보드</span>
            </button>
            ${CANVAS_STARTERS.map(starter => `
              <button class="starter-card" data-act="new-board" data-layout="canvas" data-starter="${starter.id}" title="${esc(starter.desc)}">
                <span class="layout-thumb">${layoutThumb(starter.id)}</span><span>${esc(starter.title)}</span>
              </button>`).join('')}
          </div>
        </section>

        <section class="template-view">
          <h1>갤러리 <small>교육</small></h1><p id="template-empty" class="muted" hidden>조건에 맞는 템플릿이 없어요.</p>
          <h2>템플릿으로 활동을 쉽게 만들어 보세요<label for="home-gallery">모두 보기</label></h2>
          <div class="template-grid">
            ${TEMPLATES.map((t, i) => `<button class="template-card" data-act="new-board" data-layout="${t.layout}" data-template="${i}" title="${esc(t.desc)}">
              <span class="tc-icon" aria-hidden="true"><svg viewBox="0 0 200 116"><use href="assets/templates.svg#${t.layout}"/></svg><span>${t.icon}</span></span>
              <span><b>${esc(t.title)}</b><span class="sr">${esc(t.desc)}</span></span></button>`).join('')}
          </div>
        </section>

        <section class="teacher-view">
          <h1>${manageLabel}</h1>
          <div id="teacher-box">${teacherBoxHtml()}</div>
        </section>
        <section class="import-view">
          <h1>가져오기</h1>
          <img class="quiet-art" src="assets/quiet.svg" alt="">
          <p class="muted">보관해 둔 보드 파일을 다시 보드로 만들어요.</p>
          <div class="row-btns">
            <label class="btn"><svg class="ui-icon" aria-hidden="true"><use href="#i-folder"/></svg> 내 컴퓨터에서 고르기<input type="file" accept=".html,text/html" id="ar-file" class="sr" /></label>
            ${api.auth.available ? '<button class="btn" data-act="drive-list">☁️ 구글 드라이브에서 고르기</button>' : ''}
          </div>
        </section>
      </main>
      <div class="home-pop" id="join-pop" popover>
        <h2>URL 입력</h2>
        <form class="join-row" data-form="join">
          <input type="text" name="code" aria-label="보드 주소 또는 코드" placeholder="보드 주소나 코드를 붙여 넣으세요" autocomplete="off" autofocus />
          <button type="button" class="btn" popovertarget="join-pop" popovertargetaction="hide">취소</button>
          <button class="btn primary">들어가기</button>
        </form>
      </div>
    </div>`;
  const home = $('.home', app);
  const showTeacherBoards = mountDashboard(home, {
    boards: mine, mode: api.mode, esc, modal, toast, copyText, randomHex, recentBoardHtml,
    initialView: view,
    // 글 내용까지 찾는 검색은 전체 보드를 볼 수 있는 선생님에게만 서버가 답해요.
    searchContent: (query) => teacherAccess() && api.searchBoards ? api.searchBoards(teacherCredential(), query) : null,
  });
  homeNav = { root: home, go: showTeacherBoards.go };
  loadTeacherBoards(showTeacherBoards, verifiedBoards);
}

function teacherBoxHtml() {
  if (!teacherAccess()) {
    return `<p class="muted" style="margin-top:-4px">선생님 코드를 넣으면 이 기기에서 전체 보드를 볼 수 있어요. 다른 기기에서도 같은 코드를 입력하세요.</p>
      <form class="join-row" data-form="teacher">
        <input type="password" aria-label="선생님 코드" name="code" placeholder="선생님 코드" autocomplete="current-password" />
        <button class="btn primary">확인</button>
      </form>`;
  }
  const status = S.googleOwner
    ? '구글 관리자 계정으로 로그인했어요.'
    : '✅ 선생님 코드로 들어와 있어요. 모든 보드의 관리자예요. <button class="btn small" data-act="teacher-logout">이 기기에서 나가기</button>';
  return `<div class="muted" style="margin:-4px 0 10px">${status}</div>
    ${api.mode === 'supabase' ? '<div class="storage-use" id="storage-use"></div>' : ''}
    <div class="board-list" id="teacher-boards"><p class="muted">불러오는 중…</p></div>`;
}

// 사진·파일 저장 공간 (무료 1GB). 부를 때마다 안 쓰는 파일도 정리돼요.
async function showStorageUse() {
  const box = $('#storage-use');
  if (!box) return;
  if (await api.media?.enabled().catch(() => false)) {
    box.textContent = '새로 올린 사진과 파일은 학교 구글 드라이브에 저장돼요.';
    return;
  }
  const u = await api.cleanup();
  if (!u || u.error || !$('#storage-use')) return;
  const limit = 1024 * 1024 * 1024;
  const pct = Math.min(100, Math.round((u.bytes / limit) * 100));
  box.innerHTML = `<div class="su-text">📦 사진·파일 저장 공간 <b>${fileSize(u.bytes)}</b> / 1GB 사용 (${pct}%) · 파일 ${u.files}개
    ${pct >= 70 ? '<span class="badge warn">거의 찼어요. 다 쓴 보드는 보관하고 지워 주세요.</span>' : ''}</div>
    <div class="su-bar"><i style="width:${Math.max(1, pct)}%" class="${pct >= 70 ? 'hi' : ''}"></i></div>`;
}

async function loadTeacherBoards(showTeacherBoards, verifiedBoards) {
  const key = teacherCredential();
  const box = $('#teacher-boards');
  if (!teacherAccess() || !box) return;
  const current = () => box.isConnected && teacherAccess() && teacherCredential() === key;
  try {
    const list = verifiedBoards ?? await api.teacherBoards(key);
    if (!current()) return;
    showStorageUse();
    showTeacherBoards(list.map(b => ({ ...b, ...teacherVisits.get(b.slug) })),
      !!verifiedBoards || (S.googleOwner && firstOwnerVisit), S.googleOwner);
    if (S.googleOwner) firstOwnerVisit = false;
    box.innerHTML = list.length
      ? list
          .map(
            (b) => `<a class="board-item" href="#/b/${esc(b.slug)}">
          <div class="bi-icon" data-wallpaper="${esc(b.background)}" style="background:${esc((BACKGROUNDS[b.background] || BACKGROUNDS.sky).css)}">${esc(b.icon)}</div>
          <div class="bi-text"><div class="bi-title">${esc(b.title)}</div>
          <div class="bi-sub">${esc(LAYOUTS[b.layout]?.name || '')} · 글 ${b.posts}${b.pending ? ` · <span class="badge warn">대기 ${b.pending}</span>` : ''}</div></div></a>`
          )
          .join('')
      : '<p class="muted">아직 보드가 없어요.</p>';
  } catch (e) {
    if (!current()) return;
    toast(errMsg(e), true);
    if (e.message?.includes('선생님 코드가 맞지')) {
      S.googleOwner = false;
      ls.del(teacherKey);
      renderHome();
    } else {
      box.textContent = '보드 목록을 불러오지 못했어요. 다시 열어 주세요.';
    }
  }
}

function loginHtml() {
  if (!api.auth.available) return '';
  if (S.user) {
    return `<button class="user-chip" data-act="user-menu" title="${esc(userName())}">${avatarHtml(userName(), userAvatar(), 'ava sm')}<span class="un">${esc(userName())}</span></button>`;
  }
  return `<button class="btn small google-btn" data-act="login"><span class="g">G</span> 구글로 로그인</button>`;
}

async function login() {
  try {
    sessionStorage.setItem('cb-return', location.hash || '#/');
    await api.auth.signIn();
  } catch (e) {
    toast(errMsg(e), true);
  }
}

function newBoardModal(layout, tplIndex, starterId) {
  const starter = CANVAS_STARTERS.find(s => s.id === starterId);
  const tpl = starter ? { ...starter, icon: '🎨', bg: 'paper' } : TEMPLATES[tplIndex];
  const m = modal({
    title: tpl ? `${tpl.icon} ${esc(tpl.title)} 만들기` : `${LAYOUTS[layout].icon} ${LAYOUTS[layout].name} 보드 만들기`,
    body: `
      <div class="field"><label for="nb-title">보드 제목</label>
        <input type="text" id="nb-title" maxlength="200" placeholder="예: 3학년 2반 독서 감상" value="${esc(tpl?.title || '')}" /></div>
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
  let icon = tpl?.icon || ICONS[0];
  let bg = tpl?.bg || 'sky';
  if (tpl) {
    m.querySelectorAll('#nb-icons button').forEach((x) => x.classList.remove('on'));
    m.querySelectorAll('#nb-bg button').forEach((x) => x.classList.toggle('on', x.dataset.bg === bg));
    $('#nb-desc', m).value = tpl.desc;
  }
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
      const boardInput = {
        title: $('#nb-title', m).value.trim() || '제목 없는 보드',
        description: $('#nb-desc', m).value.trim(),
        icon,
        layout,
        settings: {
          ...DEFAULT_SETTINGS,
          background: bg,
          sort: ['columns', 'timeline', 'canvas', 'rows', 'table', 'map'].includes(layout) ? 'old' : 'new',
          ...(tpl?.settings || {}),
        },
      };
      const res = starter
        ? await createCanvasStarter(api, boardInput, starter.id)
        : await api.createBoard(boardInput);
      saveBoardKey(res.slug, res.admin_key);
      if (tpl?.sections) {
        // 템플릿 섹션으로 바꿔요: 기본 섹션 이름을 바꾸고 모자라면 더하고 남으면 지워요.
        const data = await api.getBoard(res.slug, S.token, res.admin_key);
        const have = data.sections;
        for (let i = 0; i < tpl.sections.length; i++) {
          await api.saveSection(res.slug, res.admin_key, have[i]?.id || null, tpl.sections[i], i + 1);
        }
        for (const extra of have.slice(tpl.sections.length)) await api.deleteSection(res.slug, res.admin_key, extra.id);
      }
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
  S.adminKey = S.googleOwner ? null : ls.get('cb-admin-' + slug) || teacherCredential();
  $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">⏳</div>보드를 불러오는 중…</div>`;
  const ok = await loadBoard();
  if (!ok) return;
  render();
  S.unsub = api.subscribe(
    slug,
    S.board.admin_topic,
    onEvent,
    (status) => {
      const was = S.live;
      S.live = status === 'SUBSCRIBED';
      renderLive();
      if (S.live && !was && S.loadedOnce) resync();
      S.loadedOnce = true;
    },
    (n) => {
      S.viewers = n;
      const v = $('.viewers .n');
      if (v) v.textContent = n;
    },
    S.myHash.slice(0, 16)
  );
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
  S.myVotes = data.my_votes || {};
  preparePrivateMedia(data.posts);
}

// 원본 주소는 실시간 전송, 복제, 저장에 사용하고 서명된 주소는 화면에서만 사용해요.
function displayAttachment(p, att = p?.attachment) {
  return api.media && (!p || !isPublic(p)) ? api.media.view(att) : att;
}

function preparePrivateMedia(posts) {
  if (!api.media) return;
  const slug = S.slug;
  const pending = posts.filter(p => !isPublic(p) && canEdit(p) && p.attachment);
  if (!pending.length) return;
  api.media.prepare(pending, S.token, isAdmin() ? S.adminKey : null).then(changed => {
    if (changed && slug === S.slug) {
      scheduleRender();
      refreshOpenPost();
    }
  });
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
  leaveSandbox();
  closeAll();
  ls.set(recentKey, ls.get(recentKey, []).filter((b) => b.slug !== S.slug));
  $('#app').innerHTML = `<div class="empty-hint" style="margin-top:20vh"><div class="big">🗑️</div>
    <p>이 보드는 삭제되었어요.</p><a class="btn" href="#/">처음으로</a></div>`;
  S.slug = null;
}

function newer(oldRow, row) {
  return !oldRow || !oldRow.updated_at || !row.updated_at || row.updated_at >= oldRow.updated_at;
}

function onEvent(ev) {
  if (!ev || !S.board) return;
  if (ev.type === 'canvas-cursor') return sandbox?.receiveCursor(ev);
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
      if (!isPublic(row) && !isAdmin() && !isMine(row)) S.posts.delete(row.id);
      else if (newer(S.posts.get(row.id), row)) {
        if (!S.posts.has(row.id)) S.fresh.add(row.id);
        S.posts.set(row.id, row);
        preparePrivateMedia([row]);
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
  if (ev.type === 'post' && ev.op === 'UPSERT' && !isPublic(ev.row)) return;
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
    if (S.slug && S.board && !S.dragging && !document.querySelector('.slideshow')) render();
    else if (document.querySelector('.slideshow')) drawSlide();
  });
}

// 홈에 이미 표시된 가져오기 정보만 사용해요. 직접 연 보드에 출처가 없으면 실시간 표시를 유지해요.
function columnByline(board, st) {
  if (board.layout !== 'columns' || !st.showAuthor) return '';
  const card = isAdmin() ? homeNav?.root.querySelector(`.recent-board[data-slug="${CSS.escape(board.slug)}"]`) : null;
  const owner = card?.querySelector('.bi-author')?.textContent || board.author || st.author;
  if (typeof owner !== 'string' || !owner.trim()) return '';
  const names = new Set();
  for (const p of S.posts.values()) {
    if (isPublic(p) && p.author_name) names.add(p.author_name.trim());
  }
  names.delete(owner.trim());
  names.delete('');
  const modified = Date.parse(card?.dataset.modified || board.updated_at);
  const age = st.showTime && modified ? ' • ' + boardAge(modified) : '';
  return `<span class="bh-byline">${esc(owner)}${names.size ? ' + ' + names.size : ''}${age}</span>`;
}

function render() {
  const b = S.board;
  const st = settings();
  const bg = BACKGROUNDS[st.background] || BACKGROUNDS.sky;
  document.title = `${b.icon} ${b.title} · 우리 보드`;

  let page = $('.board-page');
  if (!page) {
    $('#app').innerHTML = `<div class="board-page"><div class="board-scroll"><header class="board-head"></header><main class="board-body"></main></div></div>
      <button class="fab" data-act="compose" title="글쓰기" aria-label="글쓰기"><svg class="ui-icon" aria-hidden="true"><use href="#i-plus"/></svg> 게시</button>`;
    page = $('.board-page');
  }
  const canvas = b.layout === 'canvas';
  if (!canvas && sandbox) leaveSandbox();
  page.dataset.scheme = st.colorScheme === 'dark' ? 'dark' : 'light';
  page.dataset.cardSize = st.cardSize === 'wide' ? 'wide' : 'standard';
  const photo = safeUrl(st.backgroundImage) && /^https?:/.test(st.backgroundImage) ? st.backgroundImage : '';
  page.className = `board-page font-${st.font}${bg.dark || photo ? ' dark' : ''}${photo ? ' photo-bg' : ''}`;
  const columnPhoto = b.layout === 'columns' ? photo : '';
  renderColumnWallpaper(page, columnPhoto);
  page.style.background = photo && !columnPhoto
    ? `linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.25)), ${cssUrl(photo)} center/cover no-repeat` : bg.css;
  page.style.backgroundAttachment = 'fixed';

  const pending = [...S.posts.values()].filter((p) => !p.approved).length;
  const scheduled = [...S.posts.values()].filter((p) => p.approved && isScheduled(p)).length;
  const frozenAdmin = b.layout === 'columns' && st.frozen && isAdmin();
  const searchOpen = S.query || $('.bh-search input') === document.activeElement;
  $('.board-head').innerHTML = `
    <a href="#/" class="board-home" title="처음으로" aria-label="우리 보드 홈">${canvas ? '' : '<svg class="mobile-back" hidden viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'}<img src="assets/${canvas ? 'board' : 'wordmark'}.svg" alt="우리 보드"></a>
    <div class="bh-text" data-wallpaper="${esc(st.background)}">
      <div class="bh-status"${frozenAdmin ? ' title="학생은 보기만 할 수 있어요"' : ''}>
        <span class="bh-icon"${b.icon === '📌' && frozenAdmin ? ' data-default' : ''}>${esc(b.icon)}</span>
        ${frozenAdmin ? '<span class="bh-frozen" role="img" aria-label="학생은 보기만 할 수 있어요">🧊</span>' : ''}
        ${columnByline(b, st)}
        <span class="live" title="${S.live ? '실시간 연결됨' : '연결 중'}"><i class="live-dot ${S.live ? 'on' : ''}"></i><span class="t">${S.live ? '실시간' : '연결 중'}</span></span>
        <span class="viewers" title="지금 보고 있는 사람">· <span class="n">${S.viewers || 1}</span>명</span>
      </div>
      <div class="bh-title">${esc(b.title)}</div>
      ${b.description ? `<div class="bh-desc">${esc(b.description)}</div>` : ''}
    </div>
    <div class="bh-actions">
      ${isAdmin() && pending ? `<button class="pending-chip" data-act="scroll-pending">승인 대기 ${pending}</button>` : ''}
      ${isAdmin() && scheduled ? `<span class="pending-chip sched" title="예약된 글">🕒 예약 ${scheduled}</span>` : ''}
      ${canvas ? `<span class="sb-history">
        <button class="icon-btn" data-sb-history="undo" title="실행 취소" aria-label="실행 취소"><svg class="ui-icon" aria-hidden="true"><use href="#sb-undo"/></svg></button>
        <button class="icon-btn" data-sb-history="redo" title="다시 실행" aria-label="다시 실행"><svg class="ui-icon" aria-hidden="true"><use href="#sb-undo"/></svg></button>
      </span>` : ''}
      <span class="bh-search ${searchOpen ? 'open' : ''}"><input type="search" placeholder="게시물 검색" value="${esc(S.query)}" aria-label="보드에서 찾기" /></span>
      <button class="icon-btn" data-act="search" title="찾기" aria-label="찾기"><svg class="ui-icon" aria-hidden="true"><use href="#i-search"/></svg></button>
      <button class="icon-btn" data-act="slideshow" title="슬라이드쇼" aria-label="슬라이드쇼"><svg class="ui-icon" aria-hidden="true"><use href="#i-play"/></svg><span>슬라이드쇼</span></button>
      <button class="icon-btn" data-act="share" title="공유" aria-label="공유"><svg class="ui-icon" aria-hidden="true"><use href="#i-share"/></svg><span>공유</span></button>
      ${isAdmin() ? `<button class="icon-btn" data-act="settings" title="보드 설정" aria-label="보드 설정"><svg class="ui-icon" aria-hidden="true"><use href="#i-settings"/></svg></button>` : ''}
      ${!canvas ? '<button class="icon-btn" data-act="activity" title="활동" aria-label="활동"><svg class="ui-icon" aria-hidden="true"><use href="#bh-bell"/></svg></button>' : ''}
      ${document.fullscreenEnabled ? '<button class="icon-btn" data-act="board-full" title="전체 화면" aria-label="전체 화면"><svg class="ui-icon" aria-hidden="true"><use href="#bh-full"/></svg></button>' : ''}
      <button class="icon-btn" data-act="board-menu" title="더 보기" aria-label="더 보기"><svg class="ui-icon" aria-hidden="true"><use href="#i-more"/></svg></button>
      ${api.mode === 'demo' ? `<button class="user-chip" data-act="demo-name" title="내 이름" aria-label="내 이름">${avatarHtml(S.name || '나', '', 'ava sm')}</button>` : loginHtml()}
    </div>`;
  const si = $('.bh-search input');
  si.oninput = () => {
    S.query = si.value;
    renderBody();
  };
  if (searchOpen && S.query) {
    si.focus();
    si.setSelectionRange(si.value.length, si.value.length);
  }

  const fab = $('.fab');
  fab.classList.toggle('hidden', !canWrite());
  if (b.layout === 'columns') {
    fab.removeAttribute('title');
    fab.setAttribute('aria-description', '아무데나 두 번 클릭하거나, 파일을 드래그하거나, 클립보드에서 붙여넣거나, 여기를 클릭하면 게시됩니다.');
  } else {
    fab.title = '글쓰기';
    fab.removeAttribute('aria-description');
  }
  renderBody();
}

function renderBody() {
  const b = S.board;
  const st = settings();
  const body = $('.board-body');
  if (b.layout === 'map') {
    renderMap(body);
    return;
  }
  if (S.map) {
    S.map.remove();
    S.map = null;
  }
  const scrolls = [...body.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollLeft, el.scrollTop]);
  // 실시간 갱신이 도착해도 같은 게시물의 재생 위치를 유지해요.
  const players = new Map();
  const playerSelector = '.post video, .post audio';
  for (const player of body.querySelectorAll(playerSelector)) {
    const id = player.closest('.post').dataset.id;
    if (id && !player.error && !player.ended) players.set(id, { player, playing: !player.paused });
  }
  body.innerHTML = noticeHtml() + renderLayout();
  for (const next of body.querySelectorAll(playerSelector)) {
    const saved = players.get(next.closest('.post').dataset.id);
    if (!saved || saved.player.src !== next.src || saved.player.tagName !== next.tagName) continue;
    next.replaceWith(saved.player);
    if (saved.playing && saved.player.paused) saved.player.play().catch(() => {});
  }
  scrolls.forEach(([k, l, t]) => {
    const el = body.querySelector(`[data-scroll="${k}"]`);
    if (el) {
      el.scrollLeft = l;
      el.scrollTop = t;
    }
  });
  S.fresh.clear();
  if (b.layout === 'canvas') {
    sandbox.bind();
    autoPlaceCanvas();
    bindCanvas();
    drawConnectors();
  }
  if (b.layout === 'columns' || b.layout === 'rows') bindColumnsDnD();
}

function noticeHtml() {
  const st = settings();
  const notes = [];
  if (st.frozen) {
    // 칸 나누기에서 계속 쓸 수 있는 관리자는 제목 위에 상태만 표시해요.
    if (S.board.layout !== 'columns' || !isAdmin()) notes.push('🧊 이 보드는 얼려 있어요. 보기만 할 수 있어요.');
  } else if (st.locked) notes.push('🔒 지금은 선생님만 글을 쓸 수 있어요');
  else if (needLogin()) notes.push('🔑 이 보드는 구글로 로그인해야 글을 쓸 수 있어요');
  if (S.query) notes.push(`🔍 '${esc(S.query)}' 찾는 중 · ${filteredPosts().length}개`);
  return notes.map((n) => `<div class="locked-note"><span>${n}</span></div>`).join('');
}

function filteredPosts() {
  const q = S.query.trim().toLowerCase();
  const all = [...S.posts.values()];
  if (!q) return all;
  return all.filter((p) =>
    [p.title, bodyText(p), p.author_name, p.place, p.attachment?.name, p.attachment?.question, ...(p.attachment?.options || [])]
      .some((t) => String(t || '').toLowerCase().includes(q))
  );
}

function renderLive() {
  const el = $('.live');
  if (!el) return;
  el.querySelector('.live-dot').classList.toggle('on', S.live);
  el.querySelector('.t').textContent = S.live ? '실시간' : '연결 중';
}

function popularity(p) {
  const r = p.reactions || {};
  return (r.count || 0) * 10 + (r.sum || 0) + (p.comment_count || commentsOf(p.id).length) * 3;
}

function sortedPosts(list, byPosition = false) {
  const st = settings();
  const arr = [...list];
  if (byPosition) arr.sort((a, b) => a.position - b.position);
  else if (st.sort === 'old') arr.sort((a, b) => a.created_at.localeCompare(b.created_at));
  else if (st.sort === 'manual') arr.sort((a, b) => a.position - b.position);
  else if (st.sort === 'popular') arr.sort((a, b) => popularity(b) - popularity(a) || b.created_at.localeCompare(a.created_at));
  else arr.sort((a, b) => b.created_at.localeCompare(a.created_at));
  // 고정한 글은 맨 앞
  return arr.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
}

// 화면에 보이는 순서 (슬라이드쇼, 내보내기에 써요)
function orderedPosts() {
  const b = S.board;
  const posts = filteredPosts();
  if (b.layout === 'columns' || b.layout === 'rows') {
    const out = [];
    sortedSections().forEach((s) => out.push(...sortedPosts(posts.filter((p) => p.section_id === s.id), true)));
    out.push(...sortedPosts(posts.filter((p) => !p.section_id || !S.sections.has(p.section_id)), true));
    return out;
  }
  if (b.layout === 'timeline') return [...posts].sort((a, c) => a.position - c.position);
  if (b.layout === 'canvas' || b.layout === 'map') return [...posts].sort((a, c) => a.created_at.localeCompare(c.created_at));
  if (settings().useSections && S.sections.size) {
    const out = [];
    sortedSections().forEach((s) => out.push(...sortedPosts(posts.filter((p) => p.section_id === s.id))));
    out.push(...sortedPosts(posts.filter((p) => !p.section_id || !S.sections.has(p.section_id))));
    return out;
  }
  return sortedPosts(posts);
}

function sortedSections() {
  return [...S.sections.values()].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
}

function emptyHint() {
  const st = settings();
  if (S.query) return `<div class="empty-hint"><div class="big">🔍</div>찾는 글이 없어요.</div>`;
  if (!canWrite()) return `<div class="empty-hint"><div class="big">📭</div>아직 글이 없어요.</div>`;
  return `<div class="empty-hint"><div class="big">👋</div><b>첫 글을 남겨 보세요!</b>
    <p class="muted">오른쪽 <b>+ 게시</b> 버튼을 누르면 글을 쓸 수 있어요.</p></div>`;
}

function renderLayout() {
  const b = S.board;
  const st = settings();
  const posts = filteredPosts();
  const cls = { wall: 'layout-wall', grid: 'layout-grid-board', stream: 'layout-stream' };

  if (b.layout === 'columns') return renderColumns(posts);
  if (b.layout === 'rows') return renderColumns(posts, true);
  if (b.layout === 'canvas') return renderCanvas(posts);
  if (b.layout === 'timeline') return renderTimeline(posts);
  if (b.layout === 'table') return renderTable(posts);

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

function renderColumns(posts, rows = false) {
  const secs = sortedSections();
  const writable = canWrite();
  const cols = secs
    .map((s) => {
      const list = sortedPosts(posts.filter((p) => p.section_id === s.id), true);
      return `<div class="column" data-section="${s.id}">
        <div class="column-head"><span class="ch-title" title="${esc(s.title)}">${esc(s.title)}</span><span class="ch-count">${list.length}</span>
          ${writable && rows ? `<button class="btn small" data-act="compose" data-section="${s.id}">+ 글쓰기</button>` : ''}
          ${isAdmin() ? `<button class="icon-btn" data-act="section-menu" data-id="${s.id}" aria-label="섹션 메뉴"><svg class="ui-icon" aria-hidden="true"><use href="#i-dots"/></svg></button>` : ''}</div>
        ${writable && !rows ? `<button class="column-add" data-act="compose" data-section="${s.id}" aria-label="글쓰기"><svg class="ui-icon" aria-hidden="true"><use href="#i-plus"/></svg></button>` : ''}
        <div class="column-body" data-drop="${s.id}" data-scroll="section-${s.id}">${list.map(postCard).join('')}</div>
      </div>`;
    })
    .join('');
  const loose = sortedPosts(posts.filter((p) => !p.section_id || !S.sections.has(p.section_id)), true);
  const looseCol = loose.length
    ? `<div class="column" data-section=""><div class="column-head"><span class="ch-title">분류 안 됨</span><span class="ch-count">${loose.length}</span></div>
        <div class="column-body" data-drop="" data-scroll="section-loose">${loose.map(postCard).join('')}</div></div>`
    : '';
  const add = isAdmin() ? `<div class="add-column"><button class="column-add" data-act="add-section">섹션 추가</button></div>` : '';
  return `<div class="${rows ? 'layout-rows' : 'layout-columns'}" data-scroll="columns">${cols}${looseCol}${add}</div>`;
}

function renderCanvas(posts) {
  sandbox ??= createSandbox({
    S, api, isAdmin, isMine, isPublic, canWrite, canEdit, toolVisible, needLogin, loginNeededModal,
    settings, localChange, toast, esc, errMsg, resync, render, scheduleRender, sortedSections,
    settingsModal, shareModal, boardUrl, openPost, postCard, composer, uploadAttachment, drawPad,
    commentsOf, randomHex, confirmDialog: async message => confirm(message),
  });
  return sandbox.html(posts.map(p => isPublic(p) ? p : { ...p, attachment: displayAttachment(p) }));
}

function renderTimeline(posts) {
  if (!posts.length) return emptyHint();
  const list = [...posts].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.position - b.position);
  return `<div class="layout-timeline" data-scroll="timeline"><div class="timeline-track">${list
    .map((p) => `<div class="timeline-item"><div class="timeline-date">${esc(fullDate(p.created_at))}</div>${postCard(p)}</div>`)
    .join('')}</div></div>`;
}

function renderTable(posts) {
  if (!posts.length) return emptyHint();
  const st = settings();
  const secs = S.sections.size > 0;
  const list = orderedPosts();
  const attIcon = (a) => (!a ? '' : { image: '🖼️', album: '🖼️', link: '🔗', video: '🎬', audio: '🎙️', file: fileIcon(a.name, a.mime), poll: '📊' }[a.type] || '📎');
  return `<div class="layout-table" data-scroll="table"><table class="post-table">
    <thead><tr><th></th>${secs ? '<th>섹션</th>' : ''}<th>제목</th><th>내용</th><th>첨부</th>${st.showAuthor ? '<th>작성자</th>' : ''}<th>시간</th>${
      st.reactions !== 'none' ? `<th>${st.reactions === 'grade' ? '점수' : '반응'}</th>` : ''
    }${st.comments ? '<th>💬</th>' : ''}${canEditAny() ? '<th></th>' : ''}</tr></thead>
    <tbody>${list
      .map((p) => {
        const r = p.reactions || {};
        const rx = st.reactions === 'like' ? `❤️ ${r.count || 0}` : st.reactions === 'vote' ? `👍 ${r.up || 0} · 👎 ${r.down || 0}` :
          st.reactions === 'star' ? (r.count ? `★ ${(r.sum / r.count).toFixed(1)}` : '') : st.reactions === 'grade' ? (r.count ? `${r.sum}점` : '') : '';
        return `<tr class="post ${p.approved ? '' : 'pending'} ${isScheduled(p) ? 'scheduled' : ''}" data-id="${p.id}" data-act="open-post">
          <td class="t-pin">${p.pinned ? '📌' : ''}${!p.approved ? '⏳' : ''}${isScheduled(p) ? '🕒' : ''}</td>
          ${secs ? `<td>${esc(S.sections.get(p.section_id)?.title || '')}</td>` : ''}
          <td class="t-title"><button class="row-open" data-act="open-post" title="글 크게 보기"><span class="dot c-${esc(p.color || 'white')}"></span>${esc(p.title || '제목 없음')}</button></td>
          <td class="t-body">${esc((bodyText(p) || p.attachment?.question || '').replace(/\*\*|~~|(^|\s)\*|\*(\s|$)/g, '$1$2').slice(0, 140))}</td>
          <td class="t-att">${attIcon(p.attachment)}</td>
          ${st.showAuthor ? `<td class="t-author">${p.author_name ? avatarHtml(p.author_name, p.author_avatar, 'ava xs') + ' ' + esc(p.author_name) : ''}</td>` : ''}
          <td class="t-time" title="${esc(fullDate(p.created_at))}">${timeAgo(p.created_at)}</td>
          ${st.reactions !== 'none' ? `<td>${rx}</td>` : ''}
          ${st.comments ? `<td>${commentsOf(p.id).length || ''}</td>` : ''}
          ${canEditAny() ? `<td>${canEdit(p) ? '<button class="icon-btn" data-act="post-menu" aria-label="글 메뉴"><svg class="ui-icon" aria-hidden="true"><use href="#i-dots"/></svg></button>' : ''}</td>` : ''}
        </tr>`;
      })
      .join('')}</tbody></table></div>`;
}

const canEditAny = () => isAdmin() || [...S.posts.values()].some(isMine);

// ------------------------------------------------------------------
// 지도 레이아웃 (Leaflet + 오픈스트리트맵)
// ------------------------------------------------------------------

function pinIcon(p) {
  const c = COLORS[p.color || 'white'];
  const label = p.attachment?.type === 'image' || p.attachment?.type === 'album' ? '🖼️' : (p.author_name || p.title || '•').trim().slice(0, 1) || '•';
  return window.L.divIcon({
    className: 'map-pin-wrap',
    html: `<div class="map-pin ${p.approved ? '' : 'pending'}" style="--pin:${c === '#ffffff' ? '#3b5bfd' : c}"><span>${esc(label)}</span></div>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });
}

function renderMap(body) {
  if (!window.L) {
    body.innerHTML = `<div class="empty-hint"><div class="big">🗺️</div>지도를 불러오지 못했어요.</div>`;
    return;
  }
  const posts = filteredPosts();
  const placed = posts.filter((p) => p.lat != null && p.lng != null);
  const loose = sortedPosts(posts.filter((p) => p.lat == null || p.lng == null));
  if (!S.map || !body.querySelector('.map-box')) {
    if (S.map) S.map.remove();
    body.innerHTML = `<div class="map-notes"></div><div class="layout-map"><div class="map-box"></div><aside class="map-side"></aside></div>`;
    const map = window.L.map(body.querySelector('.map-box'), { worldCopyJump: true, zoomControl: true });
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map);
    S.map = map;
    S.mapLayer = window.L.layerGroup().addTo(map);
    S.mapFitted = false;
    map.setView([36.4, 127.8], 7);
    map.on('click', (e) => {
      if (!canWrite()) return;
      if (needLogin()) return loginNeededModal();
      composer({ at: { lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) } });
    });
  }
  body.querySelector('.map-notes').innerHTML = noticeHtml() + (canWrite() ? `<div class="locked-note"><span>📍 지도를 누르면 그 자리에 글을 쓸 수 있어요</span></div>` : '');
  S.mapLayer.clearLayers();
  placed.forEach((p) => {
    const mk = window.L.marker([p.lat, p.lng], { icon: pinIcon(p), title: p.title || p.place || '' });
    const att = displayAttachment(p);
    const thumb = att?.type === 'image' ? safeUrl(att.thumb) || safeUrl(att.url) : att?.type === 'album' ? safeUrl(att.items?.[0]?.thumb) || safeUrl(att.url) : '';
    mk.bindPopup(
      `<div class="map-pop">${thumb ? `<img src="${esc(thumb)}" alt="" />` : ''}
        ${p.place ? `<div class="mp-place">📍 ${esc(p.place)}</div>` : ''}
        ${p.title ? `<b>${esc(p.title)}</b>` : ''}
        ${bodyText(p) ? `<div class="mp-body">${esc(bodyText(p).slice(0, 120))}</div>` : ''}
        <button class="btn small primary" data-act="open-post-id" data-id="${p.id}">크게 보기</button></div>`,
      { maxWidth: 260 }
    );
    mk.addTo(S.mapLayer);
  });
  if (!S.mapFitted && placed.length) {
    S.map.fitBounds(window.L.latLngBounds(placed.map((p) => [p.lat, p.lng])).pad(0.3), { maxZoom: 15 });
    S.mapFitted = true;
  }
  const side = body.querySelector('.map-side');
  side.innerHTML = `<h3>글 ${posts.length}개${loose.length ? ` · 위치 없는 글 ${loose.length}` : ''}</h3>
    ${placed.length ? `<div class="ms-list">${sortedPosts(placed)
      .map((p) => `<button class="ms-item" data-act="map-focus" data-id="${p.id}"><span>📍</span><span><b>${esc(p.title || p.place || '제목 없음')}</b><small>${esc(p.place || '')}</small></span></button>`)
      .join('')}</div>` : ''}
    ${loose.length ? `<div class="ms-loose">${loose.map((p) => postCard(p)).join('')}</div>` : ''}
    ${!posts.length ? emptyHint() : ''}`;
  setTimeout(() => S.map && S.map.invalidateSize(), 0);
}

// ------------------------------------------------------------------
// 첨부 보여 주기
// ------------------------------------------------------------------

function isVideoFile(att) {
  return /^video\//.test(att.mime || '') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(att.url || '');
}

function creditHtml(att) {
  return att.credit ? `<div class="att-credit">${esc(att.credit)}</div>` : '';
}

function pollHtml(p, big) {
  const a = p.attachment;
  const counts = p.poll_counts || {};
  const total = Object.values(counts).reduce((x, y) => x + Number(y || 0), 0);
  const mine = S.myVotes[p.id];
  const voted = mine != null;
  return `<div class="post-att poll ${big ? 'big' : ''}">
    ${a.question ? `<div class="poll-q">📊 ${esc(a.question)}</div>` : ''}
    ${a.options
      .map((o, i) => {
        const n = Number(counts[i] || 0);
        const pct = total ? Math.round((n / total) * 100) : 0;
        return `<button class="poll-opt ${mine === i ? 'on' : ''}" data-act="vote" data-choice="${mine === i ? -1 : i}" ${isPublic(p) ? '' : 'disabled'}>
          <span class="bar" style="width:${voted || isAdmin() ? pct : 0}%"></span>
          <span class="lab">${mine === i ? '✔ ' : ''}${esc(o)}</span>${voted || isAdmin() ? `<span class="pct">${n}표 · ${pct}%</span>` : ''}</button>`;
      })
      .join('')}
    <div class="poll-total">${total}명 참여${voted ? ' · 다시 누르면 취소돼요' : ''}</div></div>`;
}

function attachmentHtml(att, big = false, p = null) {
  if (!att) return '';
  if (att.type === 'poll') return p ? pollHtml(p, big) : '';
  att = displayAttachment(p, att);
  const url = safeUrl(att.url);
  if (!url && !/^blob:/.test(att.url || '')) return '';
  if (att.type === 'album') {
    const items = (att.items || []).filter((i) => safeUrl(i.url));
    if (big) {
      return `<div class="post-att album-big">${items
        .map((it, i) => `<img src="${esc(safeUrl(it.thumb) || it.url)}" alt="앨범 사진 ${i + 1}" loading="lazy" data-act="zoom" data-src="${esc(it.url)}" data-album="${i}" />`)
        .join('')}</div>`;
    }
    const show = items.slice(0, 4);
    return `<div class="post-att album n${show.length}">${show
      .map((it, i) => `<img src="${esc(safeUrl(it.thumb) || it.url)}" alt="" loading="lazy" draggable="false" data-act="zoom" data-src="${esc(it.url)}" data-album="${i}" />`)
      .join('')}${items.length > 4 ? `<span class="more">+${items.length - 4}</span>` : ''}</div>`;
  }
  if (att.type === 'image') {
    const src = big ? url : safeUrl(att.thumb) || url;
    return `<div class="post-att"><img src="${esc(src)}" alt="${esc(att.name || '첨부 사진')}" loading="lazy" draggable="false" data-act="zoom" data-src="${esc(url)}" />${creditHtml(att)}</div>`;
  }
  if (att.type === 'audio') {
    return `<div class="post-att audio"><span class="au-ico">🎙️</span><audio controls preload="none" src="${esc(url)}"></audio></div>`;
  }
  const yt = youtubeId(url);
  if (yt) {
    if (big) {
      return `<div class="post-att post-video"><iframe src="https://www.youtube-nocookie.com/embed/${yt}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen title="동영상"></iframe></div>`;
    }
    return `<div class="post-att post-video" data-act="open-post"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="동영상 미리보기" loading="lazy" draggable="false" /><span class="play">▶</span></div>`;
  }
  if (att.type === 'video' && isVideoFile(att)) {
    return `<div class="post-att video-file"><video controls playsinline preload="metadata" src="${esc(url)}#t=0.1"></video></div>`;
  }
  if (att.type === 'file') {
    const isPdf = att.mime === 'application/pdf' || /\.pdf(\?|$)/i.test(att.name || url);
    const office = /\.(docx?|xlsx?|pptx?)$/i.test(att.name || '');
    const preview = big && isPdf ? `<iframe class="pdf-view" src="${esc(url)}" title="${esc(att.name || '문서')}"></iframe>` : '';
    const link = `<a class="file-card" href="${esc(url)}" target="_blank" rel="noopener noreferrer" download="${esc(att.name || '')}">
      <span class="fc-ico">${fileIcon(att.name, att.mime)}</span><span class="fc-text"><b>${esc(att.name || '파일')}</b><small>${esc(fileSize(att.size))} · 열기</small></span></a>`;
    if (!big && isPdf && p) {
      return `<pdf-thumbnail class="post-att file-att"${!p.title && !bodyText(p) ? ' data-caption' : ''}>${link}</pdf-thumbnail>`;
    }
    return `<div class="post-att file-att">${preview}${link}
      ${big && office && p && isPublic(p) ? `<a class="btn small" style="margin-top:6px" target="_blank" rel="noopener noreferrer" href="https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(url)}">👀 온라인으로 미리 보기</a>` : ''}</div>`;
  }
  return `<a class="post-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
    <span class="pl-ico">🔗</span><span class="pl-text"><div class="pl-host">${esc(att.name || hostOf(url))}</div><div class="pl-url">${esc(url)}</div></span></a>`;
}

function reactionsHtml(p) {
  const st = settings();
  const r = p.reactions || {};
  const mine = S.myRx[p.id] || 0;
  if (!isPublic(p) || st.reactions === 'none') return '';
  if (st.reactions === 'like') {
    return `<button class="rx-btn ${mine ? 'on' : ''}" data-act="react" data-v="${mine ? 0 : 1}" aria-label="좋아요" aria-pressed="${!!mine}"><svg class="ui-icon" aria-hidden="true"><use href="#${mine || r.count ? 'i-heart' : 'i-smile'}"/></svg>${r.count || '<span class="sr">0</span>'}</button>`;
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
  if (st.reactions === 'grade') {
    const g = r.count ? r.sum : null;
    if (isAdmin()) return `<button class="rx-btn grade ${g != null ? 'on' : ''}" data-act="grade">💯 ${g != null ? g + '점' : '점수 주기'}</button>`;
    return g != null ? `<span class="rx-btn grade on">💯 ${g}점</span>` : '';
  }
  return '';
}

function cardAvatar(p, layout) {
  if (layout !== 'columns' || /^https:\/\//.test(p.author_avatar || '')) {
    return avatarHtml(p.author_name, p.author_avatar, 'ava xs');
  }
  // 원래 사진이 없는 경우에만 이름마다 같은 기본 그림을 사용해요.
  const faces = ['cat', 'bear', 'chick', 'frog', 'rabbit'];
  let seed = 0;
  for (const ch of p.author_name) seed = (seed * 31 + ch.codePointAt(0)) >>> 0;
  return `<svg class="ava xs" aria-hidden="true" viewBox="0 0 32 32"><use href="assets/avatars.svg#${faces[seed % faces.length]}"/></svg>`;
}

function postCard(p, style = '') {
  const st = settings();
  const n = commentsOf(p.id).length;
  const lay = S.board.layout;
  const movable = (lay === 'canvas' || lay === 'columns' || lay === 'rows') && canEdit(p) && canWrite();
  const classes = ['post', 'c-' + (p.color || 'white')];
  if (!p.approved) classes.push('pending');
  if (isScheduled(p)) classes.push('scheduled');
  if (p.pinned) classes.push('pinned');
  if (S.fresh.has(p.id)) classes.push('fresh');
  if (movable) classes.push('movable');
  if (S.connectFrom === p.id) classes.push('connecting');
  return `<article class="${classes.join(' ')}" data-id="${p.id}" ${style ? `style="${style}"` : ''} ${
    movable && (lay === 'columns' || lay === 'rows') ? 'draggable="true"' : ''
  }>
    ${!p.approved ? `<div class="pending-bar"><span>⏳ ${isAdmin() ? '승인 대기 중' : '선생님 확인 뒤 보여요'}</span>${
      isAdmin() ? `<button class="btn small primary" data-act="approve">승인</button>` : ''
    }</div>` : ''}
    ${p.approved && isScheduled(p) ? `<div class="pending-bar sched"><span>🕒 ${esc(fullDate(p.publish_at))}에 공개돼요</span></div>` : ''}
    <div class="post-inner" data-act="open-post">
      <div class="post-meta">
        ${p.pinned ? '<span class="pin" title="고정된 글">📌</span>' : ''}
        ${st.showAuthor && p.author_name ? cardAvatar(p, lay) : ''}
        <div class="post-byline">
          ${st.showAuthor && p.author_name ? `<span class="author">${esc(p.author_name)}</span>` : ''}
          ${st.showTime ? `<span class="time" title="${esc(fullDate(p.created_at))}">${timeAgo(p.created_at, lay === 'columns' ? 30 : 7)}</span>` : ''}
        </div>
        <button class="icon-btn open-detail" data-act="open-post" aria-label="글 크게 보기"><svg class="ui-icon" aria-hidden="true"><use href="#i-open"/></svg></button>
        <button class="icon-btn" data-act="post-menu" aria-label="글 메뉴"><svg class="ui-icon" aria-hidden="true"><use href="#i-dots"/></svg></button>
      </div>
      ${p.title ? `<h3 class="post-title">${esc(p.title)}</h3>` : ''}
    </div>
    ${previewObject(p) || attachmentHtml(p.attachment, false, p)}
    <div class="post-copy" data-act="open-post">
      ${bodyText(p) ? `<div class="post-body clamp">${fmt(bodyText(p))}</div>` : ''}
      ${p.place ? `<div class="post-place">📍 ${esc(p.place)}</div>` : ''}
    </div>
    ${
      isPublic(p) && (st.reactions !== 'none' || st.comments)
        ? `<footer class="post-foot">${reactionsHtml(p)}${
            st.comments ? `<button class="rx-btn comment-btn" data-act="open-post" aria-label="댓글"><svg class="ui-icon" aria-hidden="true"><use href="#i-chat"/></svg> ${n}</button>
              <button class="add-comment" data-act="open-post"><svg class="ui-icon" aria-hidden="true"><use href="#i-plus"/></svg> 댓글 추가</button>` : ''
          }</footer>`
        : ''
    }
  </article>`;
}

// 캔버스: 자리를 안 정한 글은 높이를 재서 겹치지 않게 차곡차곡 놓아요.
function autoPlaceCanvas() {
  const area = $('.layout-canvas');
  const auto = [...area.querySelectorAll('.post[data-auto]')];
  if (!auto.length) return;
  const cols = Math.max(1, Math.min(6, Math.floor((area.clientWidth - 40) / 300) || 1));
  const heights = new Array(cols).fill(40);
  // 자리를 정한 글이 있는 곳은 피해요: 정한 글 아래부터 시작
  area.querySelectorAll('.post:not([data-auto])').forEach((el) => {
    const c = Math.floor((el.offsetLeft - 40) / 300);
    if (c >= 0 && c < cols) heights[c] = Math.max(heights[c], el.offsetTop + el.offsetHeight + 20);
  });
  auto.forEach((el) => {
    const c = heights.indexOf(Math.min(...heights));
    el.style.left = 40 + c * 300 + 'px';
    el.style.top = heights[c] + 'px';
    heights[c] += el.offsetHeight + 20;
  });
}

// 캔버스: 이어진 글 사이에 선을 그려요.
function drawConnectors() {
  const area = $('.layout-canvas');
  if (!area) return;
  let svg = area.querySelector('svg.connectors');
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('connectors');
    area.prepend(svg);
  }
  const box = (id) => {
    const el = area.querySelector(`.post[data-id="${id}"]`);
    return el ? { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + Math.min(el.offsetHeight, 160) / 2, el } : null;
  };
  let w = 0;
  let h = 0;
  area.querySelectorAll('.post').forEach((el) => {
    w = Math.max(w, el.offsetLeft + el.offsetWidth + 40);
    h = Math.max(h, el.offsetTop + el.offsetHeight + 40);
  });
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5b6475"/></marker></defs>` +
    [...S.posts.values()]
      .filter((p) => p.connect_to)
      .map((p) => {
        const a = box(p.id);
        const b = box(p.connect_to);
        if (!a || !b) return '';
        // 카드 가장자리에서 끝나게
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const cut = Math.min(len / 2 - 4, 120);
        const bx = b.x - (dx / len) * cut;
        const by = b.y - (dy / len) * cut;
        return `<line x1="${a.x}" y1="${a.y}" x2="${bx}" y2="${by}" stroke="#5b6475" stroke-width="2.5" stroke-dasharray="6 4" marker-end="url(#arrow)" />`;
      })
      .join('');
}

// ------------------------------------------------------------------
// 캔버스 끌어서 옮기기
// ------------------------------------------------------------------

function bindCanvas() {
  const area = $('.layout-canvas');
  if (!area) return;
  area.onpointerdown = (e) => {
    const card = e.target.closest('.post.movable');
    if (!card || e.button !== 0 || e.target.closest('button, a, iframe, input, textarea, audio, video, .poll')) return;
    const p = S.posts.get(card.dataset.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const ox = card.offsetLeft;
    const oy = card.offsetTop;
    let moved = false;
    // 움직이기 시작했을 때만 포인터를 붙잡아요. 그래야 그냥 누르면 글이 열려요.
    const move = (ev) => {
      const scale = area.getBoundingClientRect().width / area.offsetWidth;
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        S.dragging = true;
        card.classList.add('dragging');
        try {
          card.setPointerCapture(ev.pointerId);
        } catch {}
      }
      card.style.left = Math.max(0, ox + dx) + 'px';
      card.style.top = Math.max(0, oy + dy) + 'px';
      drawConnectors();
    };
    const up = async () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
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
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  };
}

// ------------------------------------------------------------------
// 칸 사이 끌어서 옮기기
// ------------------------------------------------------------------

// 게시 안내에 있는 바로가기는 글쓰기 창만 열어요. 게시는 직접 눌러야 해요.
function columnComposerAvailable() {
  return S.board?.layout === 'columns' && $('.layout-columns') && canWrite() && toolVisible('compose') &&
    !$('.modal-back, .lightbox, .slideshow, .qr-full, .menu, .bh-search.open');
}

document.addEventListener('paste', (e) => {
  if (e.defaultPrevented || !(e.target instanceof Element) || !columnComposerAvailable() || e.target.isContentEditable ||
      e.target.closest('input, textarea, select, [popover]')) return;
  const file = e.clipboardData?.files[0];
  const text = file ? '' : e.clipboardData?.getData('text/plain');
  if (file ? !toolVisible('upload') : !text?.trim()) return;
  e.preventDefault();
  if (text.length > 5000) return toast('본문은 5,000자까지 붙여넣을 수 있어요.', true);
  composer({ sectionId: e.target.closest('.column')?.dataset.section, file, text });
});

function bindColumnsDnD() {
  const root = $('.layout-columns') || $('.layout-rows');
  if (!root) return;
  let dragId = null;
  const marker = document.createElement('div');
  marker.className = 'drop-marker';

  const horizontal = root.classList.contains('layout-rows');
  if (!horizontal) {
    root.ondblclick = (e) => {
      if (!columnComposerAvailable() || e.target.closest('.post, .column-head, button, a')) return;
      composer({ sectionId: e.target.closest('.column')?.dataset.section });
    };
  }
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
  const afterEl = (body, y, x) => {
    const cards = [...body.querySelectorAll('.post:not([style*="opacity"])')];
    return cards.find((c) => {
      const r = c.getBoundingClientRect();
      return horizontal ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
    }) || null;
  };
  root.ondragover = (e) => {
    if (!horizontal && !dragId && e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = columnComposerAvailable() && toolVisible('upload') ? 'copy' : 'none';
      return;
    }
    const body = e.target.closest('.column-body');
    if (!body || !dragId) return;
    e.preventDefault();
    root.querySelectorAll('.drop-on').forEach((x) => x !== body && x.classList.remove('drop-on'));
    body.classList.add('drop-on');
    const after = afterEl(body, e.clientY, e.clientX);
    if (after) body.insertBefore(marker, after);
    else body.appendChild(marker);
  };
  root.ondrop = async (e) => {
    if (!horizontal && !dragId && e.dataTransfer.files.length) {
      e.preventDefault();
      if (!columnComposerAvailable() || !toolVisible('upload')) return;
      composer({ sectionId: e.target.closest('.column')?.dataset.section, file: e.dataTransfer.files[0] });
      return;
    }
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
    <div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-close aria-label="닫기"><svg class="ui-icon" aria-hidden="true"><use href="#i-close"/></svg></button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose && onClose();
  };
  const onKey = (e) => {
    if (e.key !== 'Escape' || e.isComposing || e.repeat || e.defaultPrevented) return;
    // 여러 창을 겹쳐 연 경우 한 번에 맨 위의 창만 닫아요.
    const dialogs = document.querySelectorAll('.modal-back');
    if (dialogs[dialogs.length - 1] !== back) return;
    const tools = $('#cp-all-tools', back);
    if (tools?.hidePopover && tools.matches(':popover-open')) {
      e.preventDefault();
      tools.hidePopover();
      $('.cp-quick [popovertarget="cp-all-tools"]', back).focus({ preventScroll: true });
      return;
    }
    close();
  };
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
  const quick = ['section-menu', 'post-menu'].includes(anchor.dataset.act);
  if (quick) el.classList.add('quick-menu', anchor.dataset.act);
  const buttons = items
    .map((it, i) =>
      it === '-' ? '<hr>'
        : it.label ? `<div class="menu-label">${esc(it.label)}</div>`
        : it.palette ? `<div class="menu-colors" data-i="${i}" role="group" aria-label="카드 색">${it.palette}</div>`
        : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.text}</button>`
    )
    .join('');
  el.innerHTML = anchor.dataset.act === 'board-menu'
    ? `<details class="board-options" open>
        <summary aria-label="추가 옵션 닫기"><svg class="ui-icon" aria-hidden="true"><use href="#i-close"/></svg>추가 옵션</summary>
        <div class="option-list${sandbox ? ' canvas-options' : ''}">${buttons}</div>
      </details>`
    : buttons;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const x = quick ? r.left + r.width / 2 + (anchor.dataset.act === 'post-menu' ? 18 : -1) : r.right - w;
  const y = quick ? (h >= window.innerHeight * .8 ? 10 : r.top + r.height / 2 - 3.5)
    : r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4;
  el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x)) + 'px';
  el.style.top = Math.max(10, Math.min(window.innerHeight - h - 10, y)) + 'px';
  const outside = (e) => {
    if (!el.contains(e.target)) close();
  };
  function close() {
    document.removeEventListener('pointerdown', outside);
    el.remove();
  }
  el.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const item = items[+b.dataset.i];
    const color = e.target.closest('[data-color]')?.dataset.color;
    if (item.palette && !color) return;
    close();
    if (color) item.run(color);
    else item.run();
  };
  document.addEventListener('pointerdown', outside);
  el.querySelector('.board-options')?.addEventListener('toggle', (e) => {
    if (!e.target.open) {
      close();
      anchor.focus({ preventScroll: true });
    }
  });
  el.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      anchor.focus({ preventScroll: true });
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const choices = [...el.querySelectorAll('summary,button')];
    const i = choices.indexOf(document.activeElement);
    const next = (i + (e.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length;
    choices[e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : next]?.focus();
  };
  el.querySelector('summary,button')?.focus({ preventScroll: true });
}

// ------------------------------------------------------------------
// 글쓰기 / 고치기
// ------------------------------------------------------------------

const MAX_FILE = 25 * 1024 * 1024;

// 파일 하나를 올리고 첨부 정보를 돌려줘요.
async function uploadAttachment(f, name) {
  const board = S.board.id;
  const access = { adminKey: isAdmin() ? S.adminKey : null };
  const fname = (name || f.name || 'file').slice(0, 200);
  if (f.size > MAX_FILE) throw new Error('파일이 너무 커요. 25MB까지 올릴 수 있어요.');
  let type = (f.type || '').split(';')[0].toLowerCase();
  // 모바일 파일 선택기가 MIME 형식을 주지 않는 경우에도 사진과 동영상을 바로 표시해요.
  if (!type || type === 'application/octet-stream') {
    const suffix = /[.]([a-z0-9]+)$/i.exec(fname)?.[1].toLowerCase();
    const bySuffix = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
      mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    };
    if (Object.hasOwn(bySuffix, suffix)) type = bySuffix[suffix];
  }
  if (type.startsWith('image/') && type !== 'image/svg+xml') {
    const big = await shrinkImage(f, 1600, 0.82);
    const small = big.ext === 'gif' ? null : await shrinkImage(f, 480, 0.72);
    const [url, thumb] = await Promise.all([
      api.uploadImage(board, big.blob, big.ext, null, access),
      small ? api.uploadImage(board, small.blob, small.ext, null, access) : null,
    ]);
    return { type: 'image', url, thumb: thumb || null, name: fname };
  }
  let ext = (fname.includes('.') ? fname.split('.').pop() : '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6);
  if (!ext) ext = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'audio/ogg': 'ogg' }[type] || 'bin';
  if (['html', 'htm', 'svg', 'js', 'xhtml'].includes(ext)) throw new Error('이 종류의 파일은 올릴 수 없어요.');
  const url = await api.uploadImage(board, f, ext, type || 'application/octet-stream', access);
  const kind = type.startsWith('audio/') ? 'audio' : type.startsWith('video/') ? 'video' : 'file';
  return { type: kind, url, name: fname, mime: type || null, size: f.size };
}

function composer({ post = null, sectionId = null, at = null, neighbor = null, text = '', file = null } = {}) {
  if (readObject(post) && S.board.layout === 'canvas') return toast('샌드박스에서 개체를 선택해 편집해 주세요.');
  // 다른 레이아웃에서 그리기 개체를 고치면 글자만 고치고 그리기 정보는 그대로 붙여 둬요.
  const objTail = readObject(post) ? post.body.slice(post.body.lastIndexOf('<!--cb:canvas:1 ')) : '';
  if (!post && !toolVisible('compose')) return toast('이 보드에서 글쓰기 도구는 꺼져 있어요.');
  if (!post && needLogin()) return loginNeededModal();
  if (!post && !canWrite()) return toast('지금은 글을 쓸 수 없어요.', true);
  const st = settings();
  const editing = !!post;
  let color = post?.color || 'white';
  let att = post?.attachment || null;
  let loc = post && post.lat != null ? { lat: post.lat, lng: post.lng, place: post.place || '' } : at ? { ...at, place: '' } : null;
  let busy = '';
  const secs = sortedSections();
  const lay = S.board.layout;
  const sectioned = lay === 'columns' || lay === 'rows';
  const showSections = lay !== 'canvas' && secs.length && (sectioned || st.useSections);
  // ‘분류 안 됨’ 칸에서 연 경우에는 첫 번째 칸으로 옮기지 않아요.
  const ungrouped = sectioned && (sectionId === '' || (editing && !post.section_id));
  const chosenSection = ungrouped ? '' : post?.section_id || sectionId || (sectioned ? secs[0]?.id : '') || '';
  const toLocal = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const p2 = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  const tools = [
    ['upload', '📁', '파일 올리기'],
    ['link', '🔗', '링크'],
    ['camera', '📷', '카메라'],
    ['video', '🎥', '동영상 녹화'],
    ['audio', '🎙️', '녹음'],
    ['screen', '🖥️', '화면 녹화'],
    ['draw', '✏️', '그리기'],
    ['poll', '📊', '투표'],
    ['album', '🖼️', '사진 앨범'],
    ['images', '🔍', '이미지 검색'],
    ['gif', '🎞️', 'GIF 검색'],
    ['youtube', '▶️', 'YouTube'],
    ['place', '📍', '위치'],
  ];

  const m = modal({
    title: editing ? '글 고치기' : '새 글',
    wide: true,
    body: `
      <div class="cp-heading">
        <input type="text" id="cp-title" class="title-input" maxlength="200" placeholder="제목" aria-label="제목" ${st.showAuthor && !editing && S.user ? `aria-describedby="cp-author" title="${esc(userName())} 이름으로 올라가요"` : ''} value="${esc(post?.title || '')}" />
        ${st.showAuthor && !editing ? (S.user
        ? `<span id="cp-author" class="sr">${esc(userName())} 이름으로 올라가요</span>`
        : `<div class="field"><label class="sr" for="cp-name">이름</label>
        <input type="text" id="cp-name" maxlength="40" placeholder="이름 (선택)" value="${esc(S.name)}" /></div>`) : ''}
      </div>
      <div class="att-preview" id="cp-att" aria-live="polite"></div>
      <div class="loc-preview" id="cp-loc"></div>
      <div id="cp-tools">
        <div class="cp-quick" role="group" aria-label="첨부하기">
          <button type="button" data-tool="upload" title="파일 올리기" aria-label="파일 올리기"><svg class="ui-icon" aria-hidden="true"><use href="#cp-ico-upload"/></svg></button>
          <button type="button" data-tool="camera" title="카메라" aria-label="카메라"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M4 6h2.5L8 3.5Q8.5 2.5 10 2.5h4q1.5 0 2 1L17.5 6H20q3 0 3 3v9.5q0 3-3 3H4q-3 0-3-3V9q0-3 3-3ZM7 13.5a5 5 0 1 0 10 0 5 5 0 1 0-10 0Zm1.5 0a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0Z"/></svg></button>
          <button type="button" data-tool="album" title="사진 여러 장" aria-label="사진 여러 장"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path stroke="none" fill="currentColor" d="M3.5 20.5 10 15q1-.9 2 0l6.5 5.5Q20 22 18 22H4q-2 0-.5-1.5ZM16 2q.6 0 1 1.5 1 2.4 3 3 3 1 0 2-2 .6-3 3-1 3-2 0-1-2.4-3-3-3-1 0-2 2-.6 3-3Q15.4 2 16 2Z"/><circle cx="4" cy="13" r="2" stroke="none" fill="currentColor"/></svg></button>
          <button type="button" data-tool="link" title="링크" aria-label="링크"><svg class="ui-icon" aria-hidden="true"><use href="#cp-ico-link"/></svg></button>
          <button type="button" data-tool="images" title="이미지 검색" aria-label="이미지 검색"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path stroke="none" fill="currentColor" d="M3.5 20.5 10 15q1-.9 2 0l6.5 5.5Q20 22 18 22H4q-2 0-.5-1.5Z"/><circle cx="4" cy="13" r="2" stroke="none" fill="currentColor"/><g stroke-width="1.7"><circle cx="14" cy="7.5" r="4.5"/><path d="m17.5 10.5 4 3.5"/></g></svg></button>
          <button type="button" popovertarget="cp-all-tools" aria-label="모든 도구">모든<br />도구</button>
        </div>
        <div id="cp-all-tools" popover role="dialog" aria-label="모든 도구">
          <div class="cp-tool-head">
            <button type="button" class="icon-btn" popovertarget="cp-all-tools" popovertargetaction="hide" aria-label="모든 도구 닫기"><svg class="ui-icon" aria-hidden="true"><use href="#i-close"/></svg></button>
            <div id="cp-link-row" class="copy-row hidden">
              <input type="url" id="cp-link" aria-label="링크나 유튜브 주소" placeholder="링크 또는 YouTube URL 붙여넣기" autofocus />
              <button type="button" class="icon-btn" id="cp-link-ok" title="링크 넣기" aria-label="링크 넣기" popovertarget="cp-all-tools" popovertargetaction="hide"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1" fill="white"/><path d="M9 14h6m-3-3v6"/></svg></button>
            </div>
          </div>
          <div class="att-grid">${tools
            .map(([k, i, t]) => `<button type="button" data-tool="${k}" popovertarget="cp-all-tools" popovertargetaction="hide"><svg class="ui-icon" aria-hidden="true"><use href="#cp-ico-${k}"/></svg>${t}</button>`)
            .join('')}</div>
        </div>
        <p class="cp-hint">다음 항목을 추가하세요: 이미지, 비디오, 오디오, 링크 또는 파일.</p>
        <input type="file" id="cp-file" class="sr" tabindex="-1" aria-label="첨부 파일" />
        <input type="file" id="cp-files" class="sr" tabindex="-1" aria-label="첨부 파일" accept="image/*" multiple />
        <input type="file" id="cp-cam" class="sr" tabindex="-1" aria-label="첨부 파일" accept="image/*" capture="environment" />
      </div>
      <textarea id="cp-body" maxlength="5000" placeholder="아름다운 내용을 적어보세요..." aria-label="내용">${esc(post ? bodyText(post) : text)}</textarea>
      <div class="cp-options">
        <details class="cp-palette"><summary><span class="sr">카드 색</span><span class="cp-color-name"></span></summary>
          <div class="color-pick" id="cp-colors">${Object.entries(COLORS)
          .map(([k, v]) => `<button type="button" data-c="${k}" class="${k === color ? 'on' : ''}" style="background:${v}" aria-label="${k}"></button>`)
          .join('')}</div>
        </details>
        ${showSections ? `<div class="field cp-section"><label class="sr" for="cp-section">섹션</label><select id="cp-section">
        ${ungrouped ? '<option value="">분류 안 됨</option>' : !sectioned ? '<option value="">선택 안 함</option>' : ''}
        ${secs.map((s) => `<option value="${s.id}" ${s.id === chosenSection ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
        </select></div>` : ''}
        ${isAdmin() ? `<details class="field admin-opts" ${post?.pinned ? 'open' : ''}><summary aria-label="선생님 맞춤 설정">맞춤 설정</summary>
        <label class="switch-row"><span class="sw-text"><b>맨 위에 고정</b><span>이 글을 항상 맨 앞에 보여요</span></span>
          <span class="toggle"><input type="checkbox" id="cp-pin" ${post?.pinned ? 'checked' : ''}/><span></span></span></label>
        </details>` : ''}
      </div>
      ${st.approval && !isAdmin() && !editing ? `<p class="muted">✋ 이 보드는 선생님이 확인한 뒤에 글이 보여요.</p>` : ''}`,
    foot: `<div class="cp-window">
          <label title="글쓰기 창 크게 보기"><input type="checkbox" id="cp-wide" aria-label="글쓰기 창 크게 보기" />
            <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 18 6 6m0 10V6h10"/></svg></label>
          <label title="글쓰기 창 접기"><input type="checkbox" id="cp-fold" aria-label="글쓰기 창 접기" />
            <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18h14"/></svg></label>
        </div>
        <div class="fmt-bar" id="cp-fmt">
          <button type="button" data-wrap="**" title="굵게" aria-label="굵게"><b>B</b></button>
          <button type="button" data-wrap="*" title="기울임" aria-label="기울임"><i>I</i></button>
          <button type="button" data-wrap="~~" title="취소선" aria-label="취소선"><s>S</s></button>
          <button type="button" data-list="1" title="목록" aria-label="목록"><svg class="ui-icon" aria-hidden="true"><use href="#cp-list"/></svg></button>
        </div>
      ${isAdmin() ? `<details class="cp-schedule" ${post?.publish_at ? 'open' : ''}>
        <summary aria-label="게시 시간 예약" title="게시 시간 예약"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8.5"/><path d="M11 6v5H8"/><circle cx="17.5" cy="17.5" r="5" fill="currentColor" stroke="var(--cp-bg)"/><path d="M14.5 17.5h6m-3-3v6" stroke="var(--cp-bg)" stroke-width="1.2"/></svg></summary>
        <div class="field"><label for="cp-when">예약 게시 (비우면 바로 공개)</label>
          <input type="datetime-local" id="cp-when" value="${esc(toLocal(post?.publish_at))}" /></div>
      </details>` : ''}
      <button class="btn" data-close>취소</button>
      <button class="btn primary" id="cp-go">${editing ? '저장' : '게시'}</button>`,
  });
  m.querySelector('.modal').classList.add('composer');
  if (lay === 'canvas') {
    m.querySelectorAll('[data-tool]').forEach(el => {
      if (!toolVisible(el.dataset.tool)) el.remove();
    });
    if (!toolVisible('link')) $('#cp-link-row',m).hidden = true;
    if (!tools.some(([k]) => toolVisible(k))) $('#cp-tools',m).hidden = true;
  }

  const publish = $('#cp-go', m);
  const titleInput = $('#cp-title', m);
  const bodyInput = $('#cp-body', m);
  let saving = false;
  const updatePublish = () => {
    publish.disabled = saving || !!busy || (!titleInput.value.trim() && !bodyInput.value.trim() && !att);
  };
  titleInput.addEventListener('input', updatePublish);
  bodyInput.addEventListener('input', updatePublish);

  const setAtt = (a) => {
    att = a;
    drawAtt();
  };
  const drawAtt = () => {
    updatePublish();
    const box = $('#cp-att', m);
    if (busy) {
      box.innerHTML = `<div class="upload-progress">⏳ ${esc(busy)}</div>`;
      return;
    }
    if (!att) {
      box.innerHTML = '';
      return;
    }
    const x = `<button type="button" class="att-x" id="cp-att-x">✕ 빼기</button>`;
    if (att.type === 'image') {
      const preview = displayAttachment(att === post?.attachment ? post : null, att);
      box.innerHTML = `<img src="${esc(safeUrl(preview.thumb) || safeUrl(preview.url))}" alt="" />${x}`;
    } else if (att.type === 'poll') {
      box.innerHTML = `<div class="poll-edit">${x}<b>📊 ${esc(att.question || '투표')}</b><ol>${att.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ol>
        <button type="button" class="btn small" id="cp-poll-edit">투표 고치기</button></div>`;
      $('#cp-poll-edit', m).onclick = () => pollBuilder(att, setAtt);
    } else box.innerHTML = `<div style="position:relative;padding-top:30px">${x}${attachmentHtml(att, false, att === post?.attachment ? post : null)}</div>`;
    $('#cp-att-x', m).onclick = () => setAtt(null);
  };
  const drawLoc = () => {
    const box = $('#cp-loc', m);
    box.innerHTML = loc
      ? `<div class="loc-chip">📍 ${esc(loc.place || `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`)}
          <button type="button" class="btn ghost small" id="cp-loc-edit">바꾸기</button><button type="button" class="btn ghost small" id="cp-loc-x">빼기</button></div>`
      : '';
    if (loc) {
      $('#cp-loc-edit', m).onclick = () => placePicker(loc, (v) => ((loc = v), drawLoc()));
      $('#cp-loc-x', m).onclick = () => ((loc = null), drawLoc());
    }
  };
  drawAtt();
  drawLoc();

  const run = async (label, fn) => {
    busy = label;
    drawAtt();
    try {
      const a = await fn();
      if (a) att = a;
    } catch (err) {
      toast(errMsg(err), true);
    }
    busy = '';
    drawAtt();
  };
  const uploadFile = (f, name) => run(f.type.startsWith('image/') ? '사진을 올리는 중…' : '파일을 올리는 중…', () => uploadAttachment(f, name));
  m._upload = uploadFile;
  if (file && toolVisible('upload')) uploadFile(file);

  $('#cp-fmt', m).onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const ta = bodyInput;
    const [a, z] = [ta.selectionStart, ta.selectionEnd];
    const v = ta.value;
    if (b.dataset.list) {
      const ls0 = v.lastIndexOf('\n', a - 1) + 1;
      const block = v.slice(ls0, z).split('\n').map((l) => (l.startsWith('- ') ? l : '- ' + l)).join('\n');
      ta.value = v.slice(0, ls0) + block + v.slice(z);
    } else {
      const w = b.dataset.wrap;
      const sel = v.slice(a, z) || '글자';
      ta.value = v.slice(0, a) + w + sel + w + v.slice(z);
      ta.setSelectionRange(a + w.length, a + w.length + sel.length);
    }
    updatePublish();
    ta.focus();
  };
  $('#cp-colors', m).onclick = (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    color = b.dataset.c;
    m.querySelectorAll('#cp-colors button').forEach((x) => x.classList.toggle('on', x === b));
  };
  const addLink = () => {
    if (!toolVisible('link')) return;
    let u = $('#cp-link', m).value.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    const isImg = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(u);
    setAtt({ type: isImg ? 'image' : youtubeId(u) ? 'video' : 'link', url: u, name: '' });
    $('#cp-link-row', m).classList.add('hidden');
    $('#cp-link', m).value = '';
  };
  $('#cp-link-ok', m).onclick = addLink;
  $('#cp-link', m).onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    addLink();
  };
  $('#cp-file', m).onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) uploadFile(f);
  };
  $('#cp-cam', m).onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) uploadFile(f);
  };
  $('#cp-files', m).onchange = (e) => {
    const files = [...e.target.files].filter((f) => f.type.startsWith('image/')).slice(0, 10);
    e.target.value = '';
    if (!files.length) return;
    if (files.length === 1) return uploadFile(files[0]);
    run(`사진 ${files.length}장을 올리는 중…`, async () => {
      const items = [];
      for (const f of files) {
        busy = `사진 올리는 중… (${items.length + 1}/${files.length})`;
        drawAtt();
        const a = await uploadAttachment(f);
        items.push({ url: a.url, thumb: a.thumb });
      }
      return { type: 'album', url: items[0].url, items, name: `사진 ${items.length}장` };
    });
  };
  $('#cp-tools', m).onclick = (e) => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    const t = b.dataset.tool;
    if (t === 'upload') $('#cp-file', m).click();
    else if (t === 'album') $('#cp-files', m).click();
    else if (t === 'camera') {
      if (navigator.mediaDevices?.getUserMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)) recorder('photo', uploadFile);
      else $('#cp-cam', m).click();
    } else if (t === 'draw') drawPad(uploadFile);
    else if (t === 'audio' || t === 'video' || t === 'screen') recorder(t, uploadFile);
    else if (t === 'link') {
      $('#cp-link-row', m).classList.toggle('hidden');
      $('#cp-link', m).focus();
    } else if (t === 'images' || t === 'gif' || t === 'youtube') searchModal(t, setAtt);
    else if (t === 'poll') pollBuilder(att?.type === 'poll' ? att : null, setAtt);
    else if (t === 'place') placePicker(loc, (v) => ((loc = v), drawLoc()));
  };
  // 붙여 넣기로 사진 올리기
  m.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData?.files || [])][0];
    if (f) {
      e.preventDefault();
      if (!toolVisible('upload')) return;
      uploadFile(f);
    }
  });
  // 끌어다 놓기로 올리기
  m.addEventListener('dragover', (e) => e.preventDefault());
  m.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) {
      e.preventDefault();
      if (!toolVisible('upload')) return;
      uploadFile(f);
    }
  });

  setTimeout(() => {
    if (m.isConnected && !m.contains(document.activeElement)) titleInput.focus();
  }, 30);

  publish.onclick = async () => {
    if (busy || saving) return;
    const title = titleInput.value.trim();
    const body = bodyInput.value.trim();
    if (!title && !body && !att) return toast('내용을 써 주세요.', true);
    const sectionSel = $('#cp-section', m);
    const section_id = sectionSel ? sectionSel.value || null : post?.section_id || (lay === 'canvas' ? sandbox?.pages.id : null) || null;
    const extra = {};
    if (isAdmin()) {
      extra.pinned = !!$('#cp-pin', m)?.checked;
      const w = $('#cp-when', m)?.value;
      extra.publish_at = w ? new Date(w).toISOString() : null;
    }
    const where = loc ? { lat: loc.lat, lng: loc.lng, place: loc.place || '' } : { lat: null, lng: null, place: '' };
    saving = true;
    updatePublish();
    try {
      if (editing) {
        const full = objTail ? (body ? body + '\n' : '') + objTail : body;
        if (full.length > 5000) throw new Error('글이 너무 길어요. 조금 줄여 주세요.');
        const row = await api.updatePost(post.id, S.token, { title, body: full, attachment: att, color, section_id, ...where, ...extra }, S.adminKey);
        localChange({ type: 'post', op: 'UPSERT', row });
        if (!row.approved && post.approved) toast('고운 말로 다시 써 주세요. 선생님이 확인한 뒤 다시 보여요.', true);
      } else {
        const nameEl = $('#cp-name', m);
        if (nameEl) {
          S.name = nameEl.value.trim();
          ls.set('cb-name', S.name);
        }
        const payload = { title, body, attachment: att, color, section_id, author_name: S.name, ...where, ...extra };
        if (lay === 'canvas') {
          const wrap = $('.layout-canvas-wrap');
          const stage = $('.layout-canvas');
          const scale = stage ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
          const pos = at && at.x != null ? at : {
            x: Math.round((wrap?.scrollLeft || 0)/scale + Math.random() * Math.max(40, (wrap?.clientWidth || 600)/scale - 320)),
            y: Math.round((wrap?.scrollTop || 0)/scale + 30 + Math.random() * 120),
          };
          Object.assign(payload, { x: pos.x, y: pos.y });
        }
        if (sectioned || lay === 'timeline') {
          const sib = [...S.posts.values()].filter((p) => lay === 'timeline' || (p.section_id || null) === section_id);
          const insertAt = neighbor && nextTo(sib.sort((a, b) => a.position - b.position), neighbor.id, neighbor.direction);
          payload.position = insertAt ?? (sib.length ? Math.max(...sib.map((p) => p.position)) + 1 : Date.now() / 1000);
        }
        const row = await api.createPost(S.slug, S.token, payload, S.adminKey);
        localChange({ type: 'post', op: 'UPSERT', row });
        if (!row.approved) toast(st.approval ? '올렸어요! 선생님이 확인하면 모두에게 보여요.' : '선생님이 확인한 뒤에 보여요. 고운 말을 써 주세요.');
        else if (isScheduled(row)) toast(`예약했어요. ${fullDate(row.publish_at)}에 공개돼요.`);
      }
      m._close();
    } catch (err) {
      toast(errMsg(err), true);
      saving = false;
      updatePublish();
    }
  };
}

function loginNeededModal() {
  const m = modal({
    title: '🔑 로그인이 필요해요',
    body: `<p>이 보드는 구글 계정으로 로그인해야 글을 쓰고, 댓글을 달고, 반응할 수 있어요.</p>`,
    foot: `<button class="btn" data-close>닫기</button><button class="btn primary google-btn" data-act="login"><span class="g">G</span> 구글로 로그인</button>`,
  });
  return m;
}

// ------------------------------------------------------------------
// 녹음, 녹화, 카메라
// ------------------------------------------------------------------

function pickMime(kind) {
  const list = kind === 'audio'
    ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
    : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return list.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function recorder(kind, done) {
  const titles = { audio: '🎙️ 녹음', video: '🎥 동영상 녹화', screen: '🖥️ 화면 녹화', photo: '📷 사진 찍기' };
  const limit = kind === 'audio' ? 300 : 120;
  const m = modal({
    title: titles[kind],
    body: `<div class="rec">
        ${kind === 'audio' ? '<div class="rec-wave" id="rc-wave">🎙️</div>' : '<video id="rc-live" autoplay muted playsinline></video>'}
        <div class="rec-time" id="rc-time">${kind === 'photo' ? '' : `00:00 / ${Math.floor(limit / 60)}:${String(limit % 60).padStart(2, '0')}`}</div>
        <div id="rc-result"></div>
        <p class="muted" id="rc-msg">${kind === 'screen' ? '시작을 누르고 녹화할 화면을 골라 주세요.' : '권한을 묻는 창이 뜨면 허용을 눌러 주세요.'}</p>
      </div>`,
    foot: `<button class="btn" data-close>취소</button>
      <button class="btn primary" id="rc-go">${kind === 'photo' ? '📸 찍기' : '⏺ 시작'}</button>
      <button class="btn primary hidden" id="rc-use">넣기</button>`,
    onClose: () => stopAll(),
  });
  let stream = null;
  let rec = null;
  let chunks = [];
  let timer = null;
  let blob = null;
  let started = 0;
  const live = $('#rc-live', m);
  const stopAll = () => {
    clearInterval(timer);
    if (rec && rec.state !== 'inactive') rec.stop();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };
  const fail = (e) => {
    $('#rc-msg', m).textContent =
      e?.name === 'NotAllowedError' ? '권한을 허용해야 쓸 수 있어요. 주소창 옆 자물쇠를 눌러 허용해 주세요.' :
      e?.name === 'NotFoundError' ? '마이크나 카메라를 찾지 못했어요.' : '이 기기에서는 쓸 수 없어요. ' + (e?.message || '');
  };
  const open = async () => {
    if (kind === 'screen') return;
    try {
      stream = await navigator.mediaDevices.getUserMedia(
        kind === 'audio' ? { audio: true } : { audio: kind === 'video', video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' } }
      );
      if (live) live.srcObject = stream;
      $('#rc-msg', m).textContent = '';
    } catch (e) {
      fail(e);
    }
  };
  if (!navigator.mediaDevices) fail();
  else open();

  const tick = () => {
    const sec = Math.floor((Date.now() - started) / 1000);
    $('#rc-time', m).textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} / ${Math.floor(limit / 60)}:${String(limit % 60).padStart(2, '0')}`;
    if (sec >= limit) stop();
  };
  const stop = () => {
    clearInterval(timer);
    if (rec && rec.state !== 'inactive') rec.stop();
  };
  $('#rc-go', m).onclick = async (e) => {
    const btn = e.target.closest('button');
    if (kind === 'photo') {
      if (!live?.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = live.videoWidth;
      c.height = live.videoHeight;
      c.getContext('2d').drawImage(live, 0, 0);
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      $('#rc-result', m).innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="찍은 사진" class="rec-shot" />`;
      $('#rc-use', m).classList.remove('hidden');
      btn.textContent = '📸 다시 찍기';
      return;
    }
    if (rec && rec.state === 'recording') return stop();
    try {
      if (kind === 'screen') {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: true });
        try {
          const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
          mic.getAudioTracks().forEach((t) => stream.addTrack(t));
        } catch {}
        live.srcObject = stream;
        stream.getVideoTracks()[0].onended = stop;
      }
      if (!stream) return fail();
      const mime = pickMime(kind === 'audio' ? 'audio' : 'video');
      rec = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        ...(kind === 'audio' ? { audioBitsPerSecond: 64000 } : { videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 }),
      });
      chunks = [];
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      rec.onstop = () => {
        const type = (rec.mimeType || mime || (kind === 'audio' ? 'audio/webm' : 'video/webm')).split(';')[0];
        blob = new Blob(chunks, { type });
        const u = URL.createObjectURL(blob);
        $('#rc-result', m).innerHTML = kind === 'audio' ? `<audio controls src="${u}"></audio>` : `<video controls playsinline src="${u}" class="rec-shot"></video>`;
        $('#rc-msg', m).textContent = `${fileSize(blob.size)} · 마음에 들면 넣기를 눌러요.`;
        $('#rc-use', m).classList.remove('hidden');
        btn.textContent = '⏺ 다시 하기';
        if (kind === 'screen') {
          stream?.getTracks().forEach((t) => t.stop());
          stream = null;
        }
        if (kind === 'screen') btn.onclick = $('#rc-go', m).onclick;
      };
      rec.start(1000);
      started = Date.now();
      timer = setInterval(tick, 300);
      btn.textContent = '⏹ 멈추기';
      $('#rc-use', m).classList.add('hidden');
      $('#rc-result', m).innerHTML = '';
      $('#rc-msg', m).textContent = '녹화하고 있어요…';
      if (kind === 'audio') $('#rc-wave', m).classList.add('on');
    } catch (err) {
      fail(err);
    }
  };
  $('#rc-use', m).onclick = () => {
    if (!blob) return;
    const ext = blob.type.includes('mp4') ? (kind === 'audio' ? 'm4a' : 'mp4') : blob.type.includes('ogg') ? 'ogg' : kind === 'photo' ? 'jpg' : 'webm';
    const label = { audio: '녹음', video: '동영상', screen: '화면 녹화', photo: '사진' }[kind];
    const d = new Date();
    const file = new File([blob], `${label} ${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}${String(d.getMinutes()).padStart(2, '0')}.${ext}`, { type: blob.type });
    m._close();
    done(file);
  };
}

// ------------------------------------------------------------------
// 그리기
// ------------------------------------------------------------------

function drawPad(done) {
  const PENS = ['#1f2430', '#ef4b4b', '#f59f00', '#2fb344', '#3b5bfd', '#9b59f6', '#ff6eb4', '#8a5a2b', '#ffffff'];
  const m = modal({
    title: '그리기',
    wide: true,
    body: `<div class="draw">
      <div class="draw-tools">
        <div class="pens">${PENS.map((c, i) => `<button type="button" data-pen="${c}" class="${i ? '' : 'on'}" style="background:${c}" aria-label="${['검정', '빨강', '주황', '초록', '파랑', '보라', '분홍', '갈색', '하양'][i]}"></button>`).join('')}</div>
        <div class="seg" id="dw-size"><button type="button" data-size="3" title="가늘게" aria-label="가늘게">가늘게</button><button type="button" data-size="7" title="보통" aria-label="보통" class="on">보통</button><button type="button" data-size="16" title="굵게" aria-label="굵게">굵게</button></div>
        <button type="button" class="btn small" id="dw-eraser" title="지우개" aria-label="지우개"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 19H6l-3-3a2 2 0 0 1 0-3L14 2a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L12 20H6M8 8l8 8m-6 4h12"/></svg></button>
        <button type="button" class="btn small" id="dw-undo" title="되돌리기" aria-label="되돌리기"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4 3 9l5 5M3 9h12a5 5 0 0 1 0 10h-4"/></svg></button>
        <button type="button" class="btn small" id="dw-clear" title="모두 지우기" aria-label="모두 지우기"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-trash"/></svg></button>
      </div>
      <canvas id="dw-canvas" width="1200" height="800"></canvas></div>`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="dw-done">넣기</button>`,
  });
  const cv = $('#dw-canvas', m);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let pen = PENS[0];
  let size = 7;
  let eraser = false;
  const undo = [];
  const snap = () => {
    undo.push(ctx.getImageData(0, 0, cv.width, cv.height));
    if (undo.length > 25) undo.shift();
  };
  const pt = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height];
  };
  let drawing = false;
  let last = null;
  cv.onpointerdown = (e) => {
    snap();
    drawing = true;
    cv.setPointerCapture(e.pointerId);
    last = pt(e);
    ctx.beginPath();
    ctx.fillStyle = eraser ? '#fff' : pen;
    ctx.arc(last[0], last[1], (eraser ? size * 3 : size) / 2, 0, Math.PI * 2);
    ctx.fill();
  };
  cv.onpointermove = (e) => {
    if (!drawing) return;
    const p2 = pt(e);
    ctx.strokeStyle = eraser ? '#fff' : pen;
    ctx.lineWidth = (eraser ? size * 3 : size) * (e.pressure && e.pointerType === 'pen' ? 0.5 + e.pressure : 1);
    ctx.beginPath();
    ctx.moveTo(last[0], last[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.stroke();
    last = p2;
  };
  cv.onpointerup = cv.onpointercancel = () => (drawing = false);
  m.querySelector('.pens').onclick = (e) => {
    const b = e.target.closest('[data-pen]');
    if (!b) return;
    pen = b.dataset.pen;
    eraser = false;
    $('#dw-eraser', m).classList.remove('primary');
    m.querySelectorAll('[data-pen]').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#dw-size', m).onclick = (e) => {
    const b = e.target.closest('[data-size]');
    if (!b) return;
    size = +b.dataset.size;
    m.querySelectorAll('[data-size]').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#dw-eraser', m).onclick = (e) => {
    eraser = !eraser;
    e.target.classList.toggle('primary', eraser);
  };
  $('#dw-undo', m).onclick = () => undo.length && ctx.putImageData(undo.pop(), 0, 0);
  $('#dw-clear', m).onclick = () => {
    snap();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
  };
  $('#dw-done', m).onclick = async () => {
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    m._close();
    done(new File([blob], '그림.png', { type: 'image/png' }));
  };
}

// ------------------------------------------------------------------
// 투표 만들기
// ------------------------------------------------------------------

function pollBuilder(cur, done) {
  const opts = cur?.options?.length ? [...cur.options] : ['', ''];
  const m = modal({
    title: '📊 투표 만들기',
    body: `<div class="field"><label for="pl-q">질문</label><input type="text" id="pl-q" maxlength="300" placeholder="예: 다음 체험학습 장소는?" value="${esc(cur?.question || '')}" /></div>
      <div class="field"><span class="label">보기 (2~8개)</span><div id="pl-opts"></div>
      <button type="button" class="btn small" id="pl-add">+ 보기 더하기</button></div>`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="pl-ok">넣기</button>`,
  });
  const draw = () => {
    $('#pl-opts', m).innerHTML = opts
      .map((o, i) => `<div class="copy-row" style="margin-bottom:6px"><input type="text" maxlength="100" data-i="${i}" placeholder="보기 ${i + 1}" value="${esc(o)}" />
        ${opts.length > 2 ? `<button type="button" class="btn small" data-del="${i}">✕</button>` : ''}</div>`)
      .join('');
  };
  draw();
  $('#pl-opts', m).oninput = (e) => {
    if (e.target.dataset.i != null) opts[+e.target.dataset.i] = e.target.value;
  };
  $('#pl-opts', m).onclick = (e) => {
    const d = e.target.closest('[data-del]');
    if (!d) return;
    opts.splice(+d.dataset.del, 1);
    draw();
  };
  $('#pl-add', m).onclick = () => {
    if (opts.length >= 8) return toast('보기는 8개까지예요.');
    opts.push('');
    draw();
    m.querySelector(`[data-i="${opts.length - 1}"]`).focus();
  };
  $('#pl-ok', m).onclick = () => {
    const clean = opts.map((o) => o.trim()).filter(Boolean);
    if (clean.length < 2) return toast('보기를 2개 이상 써 주세요.', true);
    m._close();
    done({ type: 'poll', question: $('#pl-q', m).value.trim(), options: clean });
  };
}

// ------------------------------------------------------------------
// 위치 고르기
// ------------------------------------------------------------------

function placePicker(cur, done) {
  if (!window.L) return toast('지도를 불러오지 못했어요.', true);
  let pick = cur ? { ...cur } : null;
  const m = modal({
    title: '📍 위치 고르기',
    wide: true,
    body: `<form class="copy-row" id="pp-form"><input type="search" id="pp-q" placeholder="장소 이름이나 주소 (예: 경복궁, 부산역)" /><button class="btn primary">찾기</button></form>
      <div id="pp-results" class="pp-results"></div>
      <div id="pp-map" class="pp-map"></div>
      <div class="field" style="margin-top:8px"><label for="pp-name">장소 이름</label><input type="text" id="pp-name" maxlength="200" value="${esc(cur?.place || '')}" placeholder="지도를 누르거나 찾아서 고르세요" /></div>`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="pp-ok">고르기</button>`,
  });
  const map = window.L.map($('#pp-map', m)).setView(pick ? [pick.lat, pick.lng] : [36.4, 127.8], pick ? 15 : 7);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  let mk = null;
  const setPin = (lat, lng, name) => {
    pick = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), place: name ?? $('#pp-name', m).value };
    if (name != null) $('#pp-name', m).value = name;
    if (mk) mk.setLatLng([lat, lng]);
    else mk = window.L.marker([lat, lng], { icon: pinIcon({ color: 'red', title: '' }) }).addTo(map);
  };
  if (pick) setPin(pick.lat, pick.lng, pick.place);
  map.on('click', (e) => setPin(e.latlng.lat, e.latlng.lng, null));
  setTimeout(() => map.invalidateSize(), 50);
  $('#pp-form', m).onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#pp-q', m).value.trim();
    if (!q) return;
    const box = $('#pp-results', m);
    box.innerHTML = '<span class="muted">찾는 중…</span>';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ko&q=${encodeURIComponent(q)}`);
      const list = await r.json();
      box.innerHTML = list.length
        ? list.map((x, i) => `<button type="button" data-i="${i}">📍 ${esc(x.display_name.split(',').slice(0, 3).join(','))}</button>`).join('')
        : '<span class="muted">찾지 못했어요. 지도를 직접 눌러 주세요.</span>';
      box.onclick = (ev) => {
        const b = ev.target.closest('[data-i]');
        if (!b) return;
        const x = list[+b.dataset.i];
        setPin(x.lat, x.lon, x.name || x.display_name.split(',')[0]);
        map.setView([x.lat, x.lon], 16);
        box.innerHTML = '';
      };
    } catch {
      box.innerHTML = '<span class="muted">장소 찾기가 잠시 안 돼요. 지도를 직접 눌러 주세요.</span>';
    }
  };
  $('#pp-ok', m).onclick = () => {
    if (!pick) return toast('지도를 눌러 위치를 골라 주세요.', true);
    pick.place = $('#pp-name', m).value.trim();
    map.remove();
    m._close();
    done(pick);
  };
}

// ------------------------------------------------------------------
// 이미지, GIF, 유튜브 검색
// ------------------------------------------------------------------

function searchModal(kind, done) {
  const titles = { images: '이미지 검색', gif: 'GIF 검색', youtube: '유튜브 검색' };
  const m = modal({
    title: titles[kind],
    wide: true,
    body: `<div class="seg" id="sr-tabs">${Object.entries(titles).map(([k, t]) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}"><svg class="ui-icon" aria-hidden="true"><use href="#cp-ico-${k}"/></svg>${t}</button>`).join('')}</div>
      <form class="copy-row" id="sr-form" style="margin-top:10px"><input type="search" id="sr-q" aria-label="찾을 낱말" placeholder="찾을 낱말 (예: 고양이, 우주, 가을)" /><button class="btn primary">찾기</button></form>
      <div class="sr-note muted" id="sr-note"></div>
      <div class="sr-grid" id="sr-grid"></div>`,
  });
  const note = () => {
    $('#sr-note', m).innerHTML = kind === 'youtube'
      ? '유튜브 영상을 찾아 바로 붙여요.'
      : '자유롭게 쓸 수 있는 사진(CC 라이선스, Openverse)만 찾아요. 출처가 함께 붙어요.';
  };
  note();
  $('#sr-tabs', m).onclick = (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    kind = b.dataset.k;
    m.querySelectorAll('#sr-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('#sr-grid', m).innerHTML = '';
    note();
    if ($('#sr-q', m).value.trim()) $('#sr-form', m).requestSubmit();
  };
  setTimeout(() => $('#sr-q', m).focus(), 30);
  $('#sr-form', m).onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#sr-q', m).value.trim();
    if (!q) return;
    const grid = $('#sr-grid', m);
    grid.innerHTML = '<p class="muted">찾는 중…</p>';
    try {
      if (kind === 'youtube') {
        let items;
        try {
          items = await api.youtubeSearch(q);
        } catch (err) {
          if (!err.noKey) throw err;
          grid.innerHTML = `<div class="warn-box">유튜브 검색은 아직 연결되지 않았어요. 아래 버튼으로 유튜브에서 찾은 뒤, 영상 주소를 복사해서 <b>🔗 링크</b>에 붙여 넣어 주세요.</div>
            <a class="btn" style="margin-top:8px" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}">▶️ 유튜브에서 '${esc(q)}' 찾기</a>`;
          return;
        }
        grid.innerHTML = items.length
          ? items.map((v, i) => `<button type="button" class="sr-item yt" data-i="${i}"><img src="${esc(safeUrl(v.thumb))}" alt="" loading="lazy" /><span>${esc(v.title)}</span><small>${esc(v.channel || '')}</small></button>`).join('')
          : '<p class="muted">찾지 못했어요.</p>';
        grid.onclick = (ev) => {
          const b = ev.target.closest('[data-i]');
          if (!b) return;
          const v = items[+b.dataset.i];
          m._close();
          done({ type: 'video', url: 'https://www.youtube.com/watch?v=' + v.id, name: v.title });
        };
        return;
      }
      const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=30&mature=false${kind === 'gif' ? '&extension=gif' : ''}`);
      if (!r.ok) throw new Error('검색이 잠시 안 돼요. 조금 뒤에 다시 해 주세요.');
      const list = ((await r.json()).results || []).filter((x) => /^https:/.test(x.thumbnail || ''));
      grid.innerHTML = list.length
        ? list.map((x, i) => `<button type="button" class="sr-item" data-i="${i}" title="${esc(x.title || '')}"><img src="${esc(kind === 'gif' && /^https:/.test(x.url) ? x.url : x.thumbnail)}" alt="${esc(x.title || '')}" loading="lazy" referrerpolicy="no-referrer" /></button>`).join('')
        : '<p class="muted">찾지 못했어요. 다른 낱말로 찾아 보세요.</p>';
      grid.onclick = (ev) => {
        const b = ev.target.closest('[data-i]');
        if (!b) return;
        const x = list[+b.dataset.i];
        const lic = x.license ? `CC ${String(x.license).toUpperCase()}${x.license_version ? ' ' + x.license_version : ''}` : '';
        m._close();
        done({
          type: 'image',
          url: /^https:/.test(x.url) ? x.url : x.thumbnail,
          thumb: kind === 'gif' ? null : x.thumbnail,
          name: (x.title || '').slice(0, 200),
          source: 'openverse',
          credit: [x.title, x.creator, lic].filter(Boolean).join(' · ').slice(0, 200),
        });
      };
    } catch (err) {
      grid.innerHTML = `<p class="muted">${esc(errMsg(err))}</p>`;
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
    wide: !!p.attachment || !!p.place,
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
  const player = $('.video-file video, .post-att audio', pd);
  const mediaUrl = displayAttachment(p)?.url;
  const keepPlayer = player && player.getAttribute('src')?.split('#')[0] === mediaUrl;
  const vid = keepPlayer ? player : $('.post-video iframe', pd);
  const card = `<article class="post c-${p.color || 'white'}" data-id="${p.id}">
      ${vid && !first ? '' : previewObject(p) || attachmentHtml(p.attachment, true, p)}
      <div class="post-inner">
        <div class="post-meta">${p.pinned ? '<span class="pin">📌</span>' : ''}${st.showAuthor && p.author_name ? `${avatarHtml(p.author_name, p.author_avatar, 'ava xs')}<span class="author">${esc(p.author_name)}</span>` : ''}
          <span class="time">${esc(fullDate(p.created_at))}</span><span class="spacer"></span>
          <button class="icon-btn" data-act="post-menu" aria-label="글 메뉴"><svg class="ui-icon" aria-hidden="true"><use href="#i-dots"/></svg></button></div>
        ${p.title ? `<h3 class="post-title">${esc(p.title)}</h3>` : ''}
        ${bodyText(p) ? `<div class="post-body">${fmt(bodyText(p))}</div>` : ''}
        ${p.place || p.lat != null ? `<a class="post-place" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=16/${p.lat}/${p.lng}">📍 ${esc(p.place || '지도에서 보기')}</a>` : ''}
      </div>
      ${isPublic(p) && st.reactions !== 'none' ? `<footer class="post-foot">${reactionsHtml(p)}</footer>` : ''}
    </article>`;
  const commentForm = needLogin()
    ? `<div class="comment-form"><button type="button" class="btn google-btn" data-act="login"><span class="g">G</span> 구글로 로그인하고 댓글 달기</button></div>`
    : st.frozen ? '' : `<form class="comment-form" data-form="comment">
          ${S.user ? `<div class="cf-row as-user">${avatarHtml(userName(), userAvatar(), 'ava xs')} <b>${esc(userName())}</b></div>`
            : `<div class="cf-row"><input type="text" id="cm-name" aria-label="이름" maxlength="40" placeholder="이름 (선택)" value="${esc(S.name)}" /></div>`}
          <textarea id="cm-body" aria-label="댓글" maxlength="1000" placeholder="댓글을 남겨 주세요"></textarea>
          <div style="text-align:right"><button class="btn primary small">댓글 달기</button></div>
        </form>`;
  const commentsHtml = st.comments && isPublic(p)
    ? `<div class="comments"><b>댓글 ${comments.length}</b>
        ${comments
          .map(
            (c) => `<div class="comment">${avatarHtml(c.author_name || '?', c.author_avatar, 'c-ava')}
            <div class="c-main"><div class="c-top"><b>${esc(c.author_name || '이름 없음')}</b><span>${timeAgo(c.created_at)}</span>
            ${isAdmin() || isMine(c) ? `<button class="btn ghost small danger" data-act="del-comment" data-id="${c.id}">지우기</button>` : ''}</div>
            <div class="c-body">${linkify(c.body)}</div></div></div>`
          )
          .join('')}
        ${commentForm}</div>`
    : '';

  if (vid && !first) {
    // 동영상이 다시 처음부터 재생되지 않게 동영상은 그대로 두고 나머지만 바꿔요.
    const old = $('.post', pd);
    const tmp = document.createElement('div');
    tmp.innerHTML = card;
    const fresh = tmp.firstElementChild;
    // 플레이어를 DOM에서 떼어 내면 모바일 브라우저가 영상을 다시 불러와요.
    old.className = fresh.className;
    for (const child of [...old.children]) if (!child.contains(vid)) child.remove();
    old.append(...fresh.children);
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
  const st = { colorScheme: 'light', cardSize: 'standard', ...settings() };
  const draft = { title: b.title, description: b.description, icon: b.icon, layout: b.layout, settings: { ...st } };
  const sw = (key, title, sub) => `<label class="switch-row"><span class="sw-text"><b>${title}</b><span>${sub}</span></span>
      <span class="toggle"><input type="checkbox" data-sw="${key}" ${st[key] ? 'checked' : ''}/><span></span></span></label>`;
  const seg = (key, opts) =>
    `<div class="seg" data-seg="${key}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(key === 'layout' ? b.layout : st[key]) === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;

  const m = modal({
    title: '설정',
    wide: true,
    body: `
      <section class="st-group" data-label="머리글">
        <h4>머리글</h4>
        <div class="panel-block">
          <div class="field"><label for="st-title">제목</label><input type="text" id="st-title" maxlength="200" value="${esc(b.title)}" /></div>
          <div class="field"><label for="st-desc">설명</label><input type="text" id="st-desc" placeholder="보드 설명을 적어 주세요" maxlength="1000" value="${esc(b.description)}" /></div>
          <div class="field"><label for="st-icon">아이콘</label><input type="text" id="st-icon" placeholder="없음" maxlength="16" value="${esc(b.icon)}" /></div>
        </div>
      </section>
      <section class="st-group" data-label="디자인">
        <h4>디자인</h4>
        <div class="panel-block">
          <div class="field st-picker">
            <label><input type="checkbox" class="sr" aria-controls="st-bg" />배경 화면<span class="sr"> 선택지 펼치기</span></label>
            <div class="bg-pick" id="st-bg">${Object.entries(BACKGROUNDS)
              .map(([k, v]) => `<button type="button" class="${k === st.background ? 'on' : ''}" data-bg="${k}" style="background:${v.css}" title="${k}"></button>`)
              .join('')}</div></div>
          <div class="field"><span class="label">색상 구성</span>${seg('colorScheme', [['dark', '다크'], ['light', '라이트']])}</div>
          <div class="field"><span class="label">글꼴</span>${seg('font', [['sans', '기본'], ['serif', '명조'], ['hand', '손글씨'], ['mono', '고정폭']])}</div>
          <div class="field"><span class="label">게시물 크기</span>${seg('cardSize', [['standard', '표준'], ['wide', '넓게']])}</div>
        </div>
      </section>
      <section class="st-group" data-label="레이아웃">
        <h4>레이아웃</h4>
        <div class="panel-block">
          <div class="field st-picker">
            <label><input type="checkbox" class="sr" />형식<span class="sr"> 선택지 펼치기</span><small>게시물의 배치 방식을 선택하세요.</small></label>
            ${seg('layout', Object.entries(LAYOUTS).map(([k, v]) => [k, v.name]))}
          </div>
        </div>
        <div class="panel-block">
          <div class="field st-picker">
            <label><input type="checkbox" class="sr" />정렬 기준<span class="sr"> 선택지 펼치기</span><small>담벼락, 그리드, 스트림</small></label>
            ${seg('sort', [['new', '새 글 먼저'], ['old', '먼저 쓴 글 먼저'], ['popular', '인기순']])}
          </div>
          ${sw('useSections', '섹션으로 묶기', '담벼락, 그리드, 스트림에서도 섹션별로 모아 보여요')}
          ${b.layout !== 'columns' && b.layout !== 'rows' ? `<div class="field"><span class="label">섹션</span><button class="btn small" type="button" id="st-secs">섹션 관리</button></div>` : ''}
        </div>
      </section>
      <section class="st-group" data-label="게시물">
        <h4>게시물</h4>
        <div class="panel-block">
          ${sw('showAuthor', '작성자 이름 보이기', '글과 댓글에 이름을 적고 보여 줘요')}
          ${sw('showTime', '쓴 시간 보이기', '카드에 "3분 전" 같은 시간을 보여 줘요')}
        </div>
      </section>
      <section class="st-group" data-label="참여도">
        <h4>참여도</h4>
        <div class="panel-block">
          ${sw('comments', '댓글', '글마다 댓글을 달 수 있어요')}
          <div class="field st-picker">
            <label><input type="checkbox" class="sr" />반응<span class="sr"> 선택지 펼치기</span><small>종류를 바꾸면 기존 반응이 지워져요.</small></label>
            ${seg('reactions', [['like', '❤️ 좋아요'], ['vote', '👍 찬반'], ['star', '⭐ 별점'], ['grade', '💯 점수 (선생님만)'], ['none', '없음']])}
          </div>
        </div>
      </section>
      <section class="st-group" data-label="콘텐츠">
        <h4>콘텐츠</h4>
        <div class="panel-block">
          ${sw('approval', '선생님 승인 후 공개', '학생 글은 선생님이 승인해야 모두에게 보여요')}
          ${sw('filter', '나쁜 말 거르기', '욕설이 들어간 글은 선생님 확인 뒤에 보이고, 댓글은 막아요')}
        </div>
      </section>
      <section class="st-group" data-label="고급">
        <h4>고급</h4>
        <div class="panel-block">
          <div class="field st-address"><label for="st-url">URL</label>
            <input type="text" readonly id="st-url" value="${esc(boardUrl())}">
            <div class="copy-row"><span>링크를 아는 사람이 보드를 볼 수 있어요.</span><button class="btn small" type="button" id="st-copy">복사</button></div>
          </div>
        </div>
        <div class="panel-block">
          <div class="field"><span class="label">배경 사진</span>
            <div class="bg-photo">${st.backgroundImage ? `<img src="${esc(safeUrl(st.backgroundImage))}" alt="" id="st-photo-img" />` : '<span class="muted" id="st-photo-img">없음</span>'}
              <label class="btn small">사진 올리기<input type="file" accept="image/*" id="st-photo" class="sr" /></label>
              <button type="button" class="btn small" id="st-photo-x">빼기</button></div></div>

          ${api.auth.available ? sw('loginRequired', '구글 로그인한 사람만 참여', '글, 댓글, 반응, 투표를 하려면 구글로 로그인해야 해요') : ''}
          ${sw('locked', '글쓰기 잠그기', '선생님만 글을 쓸 수 있어요 (보기, 반응, 댓글은 가능)')}
          ${sw('frozen', '보드 얼리기', '방문자는 글을 읽을 수만 있어요.')}
        </div>
      </section>`,
    foot: `<button class="btn" data-close>취소</button><button class="btn primary" id="st-save">저장</button>`,
  });

  if (b.layout === 'canvas') {
    const shell = $('.modal', m);
    const body = $('.modal-body', m);
    shell.classList.add('canvas-config');
    // 기존 필드와 저장 로직은 재사용하고 샌드박스의 다섯 묶음으로 정리합니다.
    const [, design, layout, posts, participation, content, advanced] = body.querySelectorAll('.st-group');
    const pageKey = sandbox?.pages.id || 'first';
    const papers = {
      plain: '빈 페이지', white: '흰색', cream: '크림', rose: '분홍', green: '민트',
      blue: '하늘', purple: '보라', dark: '칠판', dots: '점선', lines: '줄 노트', grid: '모눈', sunset: '노을',
    };
    const select = (id, title, values, active) => `<label class="switch-row">${title}<select id="${id}">
      ${Object.entries(values).map(([k,name]) => `<option value="${k}" ${k === active ? 'selected' : ''}>${name}</option>`).join('')}
    </select></label>`;
    const theme = document.createElement('section');
    theme.className = 'st-group';
    theme.dataset.label = '테마';
    theme.innerHTML = `<h4>테마</h4>
      <div class="panel-block">
        ${select('canvas-font', '글꼴', { sans:'기본', serif:'명조', hand:'손글씨', mono:'고정폭' }, st.font)}
        ${select('canvas-paper', '카드 배경', papers, st.canvasPageBackgrounds?.[pageKey] || 'plain')}
      </div>`;
    $('#canvas-font', theme).onchange = e => { draft.settings.font = e.target.value; };
    $('#canvas-paper', theme).onchange = e => {
      draft.settings.canvasPageBackgrounds = { ...settings().canvasPageBackgrounds, [pageKey]: e.target.value };
    };
    const more = document.createElement('details');
    more.className = 'canvas-extra';
    more.innerHTML = '<summary>기타 설정</summary>';
    const extra = document.createElement('div');
    extra.className = 'panel-block';
    const moveField = selector => extra.append($(selector, body).closest('.field'));
    moveField('#st-desc');
    moveField('[data-seg=colorScheme]');
    moveField('[data-seg=cardSize]');
    $('[data-seg=font]', body).closest('.field').remove();
    posts.dataset.label = '공동작업';
    $('h4', posts).textContent = '공동작업';
    extra.append($('[data-sw=showTime]', posts).closest('label'), $('[data-sw=showAuthor]', posts).closest('label'));
    $('.panel-block', posts).innerHTML = sw('canvasCursors', '커서', '편집 중인 사람의 커서와 레이저를 이름 없이 표시해요.');
    more.append(extra, layout, participation, advanced);
    for (const group of [layout, participation, advanced]) group.classList.remove('st-group');
    content.append(more);
    design.after(theme);
    const tools = document.createElement('div');
    tools.className = 'panel-block canvas-tools-entry';
    tools.innerHTML = `<button type="button" class="switch-row" aria-haspopup="dialog" aria-controls="canvas-tool-view">
      <span class="sw-text"><b>허용되는 도구</b><span>학생 화면의 표시만 바꿔요. 권한은 유지돼요.</span></span>
      <span id="canvas-tool-count"></span></button>`;
    $('h4', content).after(tools);

    const groups = [
      [['laser','포인터'], ['pen','그리기'], ['text','텍스트'], ['note','메모'], ['shape','도형'], ['arrow','커넥터']],
      [['compose','게시물'], ['upload','업로드'], ['link','링크'], ['image','이미지 올리기']],
      [['camera','카메라'], ['video','비디오 레코더'], ['audio','오디오 레코더'], ['screen','화면 녹화']],
      [['poll','투표'], ['album','사진 여러 장'], ['draw','게시물에 그림 첨부'], ['paint','그림을 그려 이미지로 넣기']],
      [['images','이미지 검색'], ['sticker','스티커'], ['gif','GIF'], ['youtube','YouTube'], ['place','위치']],
    ];
    const paths = {
      laser:'M10 11l8 9 2-2-9-8zM7 3v2m-4 3H1m2-5 1.5 1.5m7-1.5L10 5m-5 6-2 2m4 0v3m6-9h3',
      pen:'M2 16Q6-1 9 11t6 0q2 6 7 3', text:'M4 7V4h16v3M12 4v16m-3 0h6',
      note:'M4 4h10l6 6v10H4zM14 4v6h6', shape:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
      arrow:'M4 20 18 6M11 6h7v7', image:'M3 5h18v14H3zM3 17l6-7 5 6 2-2 5 5M16 9v.1',
      sticker:'M13 3a9 9 0 1 0 8 10q-7 1-8-10zM8 12v.3M12 12v.3M9 16q3 2 5-1',
      paint:'M4 19l3-6 10-10 4 4-10 10-7 2zm4-7 4 4M3 22h18',
      compose:'M4 4h16v16H4zM8 9h8m-8 4h5',
    };
    const hidden = new Set(Array.isArray(st.canvasHiddenTools) ? st.canvasHiddenTools : []);
    const view = document.createElement('div');
    view.id = 'canvas-tool-view';
    view.hidden = true;
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-label', '허용되는 도구');
    view.innerHTML = `<header><button type="button" class="icon-btn" aria-label="설정으로 돌아가기">${panelIcon('left')}</button>
        <h3>허용되는 도구</h3></header>
      <div class="canvas-tool-list">
        <div class="canvas-tool-title">도구<button type="button" id="canvas-tools-all"></button></div>
        ${groups.map(group => `<div class="panel-block">${group.map(([key,label]) => `<label class="switch-row">
          <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
            ${paths[key] ? `<path d="${paths[key]}"/>` : `<use href="#cp-ico-${key}"/>`}
          </svg><span>${label}</span>
          <span class="toggle"><input type="checkbox" data-canvas-tool="${key}" ${hidden.has(key) ? '' : 'checked'}/><span></span></span>
        </label>`).join('')}</div>`).join('')}
        <p class="muted">학생 화면에 표시할 도구만 바뀌어요. 접근 권한은 공유 메뉴에서 설정하세요. 설정으로 돌아가 저장하면 반영돼요.</p>
      </div>`;
    shell.append(view);
    const open = $('button', tools);
    const back = $('header button', view);
    const all = $('#canvas-tools-all', view);
    const inputs = [...view.querySelectorAll('[data-canvas-tool]')];
    function updateTools(write = true) {
      const count = inputs.filter(input => input.checked).length;
      $('#canvas-tool-count', tools).textContent = count === inputs.length ? '모두' : count + '개';
      all.textContent = count === inputs.length ? '모두 선택 취소' : '모두 선택';
      for (const input of inputs) {
        if (input.checked) hidden.delete(input.dataset.canvasTool);
        else hidden.add(input.dataset.canvasTool);
      }
      if (write) draft.settings.canvasHiddenTools = [...hidden];
    }
    function showTools(show) {
      for (const el of shell.children) if (el !== view) el.inert = show;
      view.hidden = !show;
      (show ? back : open).focus({ preventScroll: true });
    }
    open.onclick = () => showTools(true);
    back.onclick = () => showTools(false);
    view.onkeydown = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        showTools(false);
      }
    };
    all.onclick = () => {
      const enable = inputs.some(input => !input.checked);
      inputs.forEach(input => { input.checked = enable; });
      updateTools();
    };
    view.onchange = () => updateTools();
    updateTools(false);
  }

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
  $('#st-copy', m).onclick = () => copyText(boardUrl());
  const secBtn = $('#st-secs', m);
  if (secBtn) secBtn.onclick = () => sectionsModal();
  $('#st-photo', m).onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const box = $('#st-photo-img', m);
    box.outerHTML = '<span class="muted" id="st-photo-img">올리는 중…</span>';
    try {
      const big = await shrinkImage(f, 1920, 0.8);
      draft.settings.backgroundImage = await api.uploadImage(b.id, big.blob, big.ext, null, { adminKey: S.adminKey });
      $('#st-photo-img', m).outerHTML = `<img src="${esc(api.media?.display(draft.settings.backgroundImage) || draft.settings.backgroundImage)}" alt="" id="st-photo-img" />`;
    } catch (err) {
      toast(errMsg(err), true);
      $('#st-photo-img', m).textContent = '없음';
    }
  };
  $('#st-photo-x', m).onclick = () => {
    draft.settings.backgroundImage = '';
    $('#st-photo-img', m).outerHTML = '<span class="muted" id="st-photo-img">없음</span>';
  };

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
      // 열어 둔 동안 다른 사람이 수정한 설정과 샌드박스 내용은 그대로 둡니다.
      const changes = Object.fromEntries(Object.entries(draft.settings).filter(([k,v]) => st[k] !== v));
      const row = await api.updateBoard(S.slug, S.adminKey, { ...draft, settings: changes });
      localChange({ type: 'board', op: 'UPSERT', row });
      if (st.reactions !== draft.settings.reactions) {
        S.myRx = {};
        await resync();
      }
      if ((draft.layout === 'columns' || draft.layout === 'rows') && !S.sections.size) await resync();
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

async function addSection(title, position = null) {
  try {
    const row = await api.saveSection(S.slug, S.adminKey, null, title, position);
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
  const position = nextTo(list, list[j].id, dir);
  try {
    const row = await api.saveSection(S.slug, S.adminKey, a.id, a.title, position);
    localChange({ type: 'section', op: 'UPSERT', row });
  } catch (err) {
    toast(errMsg(err), true);
  }
}

// ------------------------------------------------------------------
// 공유, QR, 내보내기
// ------------------------------------------------------------------

// 관리자 링크에는 이 보드 전용 열쇠만 넣어요. 선생님 코드는 절대 링크에 넣지 않아요.
function boardKey() {
  return sessionBoardKeys.get(S.slug) || ls.get('cb-admin-' + S.slug);
}
function boardUrl(withKey = false) {
  const base = location.origin + location.pathname + (api.mode === 'demo' ? '?demo' : '');
  const k = withKey ? boardKey() : null;
  return `${base}#/b/${S.slug}${k ? '?k=' + k : ''}`;
}

function embedCode() {
  return `<iframe src="${boardUrl()}" width="100%" height="640" style="border:0;border-radius:12px" allow="camera;microphone;clipboard-write" title="${S.board.title.replace(/"/g, '')}"></iframe>`;
}

function qrSvg(text, cell = 6) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

function panelIcon(name, quick = false) {
  const paths = {
    activity: 'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5l-2 3Zm6 3q2 3 4 0',
    info: 'M12 16v-5m0-4v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    freeze: 'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M3 10l4-1-1-4m12 0-1 4 4 1M3 14l4 1-1 4m12 0-1-4 4-1',
    full: 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5',
    photo: 'M3 4h18v16H3zM3 17l6-7 5 6 2-2 5 5M16 7a1.5 1.5 0 1 0 .01 0Z',
    star: 'M12 3l2.8 5.8 6.4.9-4.6 4.5 1 6.4L12 17.5l-5.6 3.1 1-6.4-4.6-4.5 6.4-.9Z',
  };
  return `<svg class="ui-icon${quick ? ' quick' : ''}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] ? `<path d="${paths[name]}"/>` : `<use href="#i-${name}"/>`}</svg>`;
}

// 실제 서버가 지원하는 범위에서만 권한을 변경합니다.
async function updateAccess(changes) {
  const slug = S.slug;
  const row = await api.updateBoard(slug, S.adminKey, { settings: changes });
  if (S.slug === slug) localChange({ type: 'board', op: 'UPSERT', row });
}

async function downloadPage() {
  try {
    if (!sandbox) return;
    const rows = sandbox.pages.visible([...S.posts.values()].filter(isPublic)).sort((a,b) => a.position - b.position);
    const bg = sandbox.pages.background();
    const title = S.board.title + ' - ' + sandbox.pages.list().find(p => p.id === sandbox.pages.id).title;
    const { saveCanvasPng } = await import('./canvas-png.js');
    await saveCanvasPng(rows, bg, title);
  } catch (err) { toast(errMsg(err), true); }
}

function shareModal() {
  const canvas = S.board.layout === 'canvas';
  const url = boardUrl();
  const st = settings();
  const admin = isAdmin();
  const role = st.frozen ? 'frozen' : st.locked ? 'locked' : 'writer';
  const roles = { writer: '작성자', locked: '새 글 제한', frozen: '열람자' };
  const help = {
    writer: '방문자가 새 글을 쓸 수 있어요.',
    locked: '새 글은 선생님만 쓸 수 있어요. 댓글과 반응은 보드 설정을 따라요.',
    frozen: '보드를 얼려서 방문자가 글을 읽을 수만 있어요.',
  };
  const sw = (key, name) => `<label class="switch-row"><span>${name}</span>
    <span class="toggle"><input type="checkbox" data-access="${key}" ${st[key] ? 'checked' : ''}/><span></span></span></label>`;
  const m = modal({
    title: canvas ? '이 샌드박스 공유' : '이 보드 공유하기',
    body: `
      <div class="share-actions">
        <button type="button" data-copy="${esc(url)}" autofocus>${panelIcon('link')}링크 복사</button>
        <button type="button" data-act="qr-full" title="QR 코드 크게 띄우기">${panelIcon('qr')}QR 코드</button>
        ${canvas ? '' : `<button type="button" data-csv>${panelIcon('download')}CSV로 내보내기</button>`}
        <button type="button" data-copy="${esc(embedCode())}">${panelIcon('code')}삽입<span class="sr"> 코드 복사</span></button>
        ${canvas ? `<button type="button" data-png title="이 카드의 공개된 개체를 이미지로 저장">${panelIcon('photo')}이미지로 내보내기</button>` : ''}
        <button type="button" data-print>${panelIcon('print')}PDF로 내보내기</button>
      </div>
      <div class="field">
        <span class="label">권한</span>
        <div class="panel-block">
          <label class="switch-row">링크가 있는 방문자
            ${admin ? `<select id="share-role" aria-describedby="role-help">${Object.entries(roles).map(([k,v]) =>
              `<option value="${k}" ${k === role ? 'selected' : ''}>${v}</option>`).join('')}</select>` : `<span>${roles[role]}</span>`}
          </label>
          <p class="muted" id="role-help">${help[role]}</p>
        </div>
      </div>
      ${admin && api.auth.available ? `<div class="field">
        <span class="label">프라이버시 옵션</span>
        <div class="panel-block">
          ${sw('loginRequired', '참여하려면 구글 로그인 필요')}
        </div>
      </div>` : ''}
      <div class="field">
        <span class="label">공유</span>
        <div class="panel-block share-links">
          <button type="button" data-copy="${esc(url)}">${panelIcon('link')}${canvas ? '샌드박스' : '보드'} 링크 복사</button>
          <button type="button" data-act="qr-full">${panelIcon('qr')}QR 코드</button>
          <button type="button" data-copy="${esc(embedCode())}">${panelIcon('code')}삽입 코드 복사</button>
          ${navigator.share ? `<button type="button" data-native-share>${panelIcon('share')}다른 앱으로 공유하기</button>` : ''}
        </div>
      </div>
      <div class="field">
        <span class="label">내보내기</span>
        <div class="panel-block share-links">
          ${canvas ? `<button type="button" data-png>${panelIcon('photo')}이미지로 내보내기</button>` : ''}
          <button type="button" data-print>${panelIcon('print')}인쇄 · PDF로 저장</button>
          ${canvas ? '' : `<button type="button" data-csv>${panelIcon('download')}CSV로 내보내기</button>`}
        </div>
      </div>
      ${admin && !S.googleOwner && !boardKey() ? '<p class="muted">선생님 코드로 관리하고 있어요. 다른 컴퓨터에서도 홈 화면에서 선생님 코드를 넣으면 돼요.</p>' : ''}
      ${admin && boardKey() ? `<details class="field"><summary>관리자 링크 (다른 컴퓨터나 동료 선생님용)</summary>
        <div class="warn-box">이 링크를 연 사람은 누구나 이 보드를 고치고 지울 수 있어요. 학생에게는 주지 마세요.</div>
        <div class="copy-row"><input id="share-admin" type="text" aria-label="관리자 링크" readonly value="${esc(boardUrl(true))}" />
        <button class="btn" data-copy="${esc(boardUrl(true))}" aria-label="관리자 링크 복사">복사</button></div></details>` : ''}`,
    foot: admin ? '<button id="share-save" class="btn primary" hidden>권한 저장</button>' : '',
  });
  m.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) copyText(c.dataset.copy);
    if (e.target.closest('[data-png]')) return downloadPage();
    if (e.target.closest('[data-csv]')) return exportCsv();
    if (e.target.closest('[data-native-share]')) {
      navigator.share({title:S.board.title, url}).catch(e => { if (e.name !== 'AbortError') toast(errMsg(e), true); });
    }
    if (e.target.closest('[data-print]')) {
      m._close();
      window.print();
    }
  });
  if (!admin) return;
  const save = $('#share-save', m);
  const current = $('#share-role', m);
  const pending = () => {
    const changes = {};
    if (current.value !== role) {
      const freeze = current.value === 'frozen';
      const lock = current.value === 'locked';
      if (freeze !== st.frozen) changes.frozen = freeze;
      if (!freeze && lock !== st.locked) changes.locked = lock;
    }
    for (const input of m.querySelectorAll('[data-access]')) {
      const key = input.dataset.access;
      if (input.checked !== st[key]) changes[key] = input.checked;
    }
    return changes;
  };
  m.addEventListener('change', () => {
    $('#role-help', m).textContent = help[current.value];
    save.hidden = !Object.keys(pending()).length;
  });
  save.onclick = async () => {
    save.disabled = true;
    try {
      await updateAccess(pending());
      m._close();
      toast('권한을 저장했어요.');
    } catch (err) {
      save.disabled = false;
      toast(errMsg(err), true);
    }
  };
}

function qrFull() {
  const el = document.createElement('div');
  el.className = 'qr-full';
  el.innerHTML = `<div class="qf-title">${esc(S.board.icon)} ${esc(S.board.title)}</div>${qrSvg(boardUrl(), 10)}<div class="qf-url">${esc(
    boardUrl()
  )}</div><button type="button" class="btn" autofocus><svg class="ui-icon" aria-hidden="true"><use href="#i-close"/></svg>닫기</button>`;
  el.onclick = () => el.remove();
  document.body.appendChild(el);
}

function exportCsv() {
  const st = settings();
  const rows = [['섹션', '제목', '내용', '첨부', '장소', '작성자', '작성 시각', '승인', '반응', '댓글']];
  const q = S.query;
  S.query = '';
  const posts = orderedPosts();
  S.query = q;
  posts.forEach((p) => {
    const r = p.reactions || {};
    const rx =
      st.reactions === 'like' ? `좋아요 ${r.count || 0}` :
      st.reactions === 'vote' ? `찬성 ${r.up || 0} / 반대 ${r.down || 0}` :
      st.reactions === 'star' ? (r.count ? `별점 ${(r.sum / r.count).toFixed(1)} (${r.count}명)` : '') :
      st.reactions === 'grade' ? (r.count ? `${r.sum}점` : '') : '';
    const a = p.attachment;
    const attText = !a ? '' : a.type === 'poll'
      ? `투표: ${a.question} / ` + a.options.map((o, i) => `${o} ${(p.poll_counts || {})[i] || 0}표`).join(', ')
      : a.type === 'album' ? a.items.map((x) => x.url).join('\n') : a.url?.startsWith('data:') ? '(첨부)' : a.url || '';
    rows.push([
      S.sections.get(p.section_id)?.title || '',
      p.title,
      bodyText(p),
      attText,
      p.place || (p.lat != null ? `${p.lat}, ${p.lng}` : ''),
      p.author_name,
      fullDate(p.created_at),
      p.approved ? (isScheduled(p) ? '예약 ' + fullDate(p.publish_at) : '예') : '대기',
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
    const summary = await api.react(p.id, S.token, v, S.adminKey);
    if (!v) delete S.myRx[p.id];
    localChange({ type: 'post', op: 'PATCH', id: p.id, patch: { reactions: summary } });
  } catch (err) {
    S.myRx[p.id] = before.rx;
    toast(errMsg(err), true);
    scheduleRender();
  }
}

// 공개 주소에는 관리자 열쇠를 넣지 않아요.
function itemUrl(kind, id) {
  return boardUrl() + '?' + new URLSearchParams({ [kind]: id });
}

function quickAction(icon, label, run, danger = false) {
  return { text: `<svg class="ui-icon" aria-hidden="true"><use href="#i-${icon}"/></svg>${esc(label)}`, run, danger };
}

// 기존 글을 다시 쓰지 않고 앞뒤 두 항목의 중간 순서를 사용해요.
function nextTo(items, id, direction) {
  const i = items.findIndex((item) => item.id === id);
  if (i < 0) return null;
  const other = items[i + direction];
  return other ? (items[i].position + other.position) / 2 : items[i].position + direction;
}

function sectionMenu(anchor) {
  const id = anchor.dataset.id;
  const sections = sortedSections();
  const i = sections.findIndex((s) => s.id === id);
  if (i < 0 || !isAdmin()) return;
  const first = orderedPosts().find((p) => p.section_id === id);
  const [before, after] = S.board.layout === 'rows' ? ['위쪽', '아래쪽'] : ['왼쪽', '오른쪽'];
  const insert = (direction) => {
    const name = prompt('새 섹션 이름', `섹션 ${sections.length + 1}`);
    if (name?.trim()) addSection(name.trim(), nextTo(sections, id, direction));
  };
  const items = [quickAction('plus', '게시물 추가', () => composer({ sectionId: id }))];
  if (first) items.push(quickAction('play', '이 섹션부터 슬라이드쇼 시작', () => slideshow(first.id)));
  items.push('-',
    quickAction('section-before', `새 섹션을 ${before}에`, () => insert(-1)),
    quickAction('section-after', `새 섹션을 ${after}에`, () => insert(1)));
  if (sections.length > 1) items.push('-');
  if (i > 0) items.push(quickAction('left', `섹션 ${before}으로 이동`, () => moveSection(id, -1)));
  if (i < sections.length - 1) items.push(quickAction('right', `섹션 ${after}으로 이동`, () => moveSection(id, 1)));
  items.push('-',
    quickAction('edit', '섹션 이름 변경', () => renameSection(id)),
    quickAction('copy', '섹션 이름 복사', () => copyText(sections[i].title)),
    quickAction('link', '섹션 링크 복사', () => copyText(itemUrl('section', id))),
    '-', quickAction('trash', '섹션 삭제', () => deleteSection(id), true));
  menu(anchor, items);
}

async function duplicateCard(p) {
  if (!canWrite() || !canEdit(p) || !isPublic(p)) return;
  if (needLogin()) return loginNeededModal();
  const slug = S.slug;
  const siblings = [...S.posts.values()]
    .filter((row) => S.board.layout === 'timeline' || row.section_id === p.section_id)
    .sort((a, b) => a.position - b.position);
  try {
    const row = await api.createPost(slug, S.token, {
      title: p.title, body: p.body, attachment: p.attachment, color: p.color, section_id: p.section_id,
      author_name: userName() || S.name, position: nextTo(siblings, p.id, 1),
      lat: p.lat, lng: p.lng, place: p.place, x: p.x == null ? null : p.x + 28, y: p.y == null ? null : p.y + 28,
    }, S.adminKey);
    if (S.slug !== slug) return;
    localChange({ type: 'post', op: 'UPSERT', row });
    toast(row.approved ? '게시물을 복제했어요.' : '복제했어요. 선생님의 승인을 기다려 주세요.');
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function saveAttachment(url, name) {
  try {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error();
    downloadBlob(await response.blob(), name || '첨부파일');
  } catch {
    toast('이 파일을 내려받을 수 없어요. 첨부파일을 열어 저장해 주세요.', true);
  }
}

function postMenu(anchor, p) {
  const url = itemUrl('post', p.id);
  const items = [
    quickAction('expand', '게시물 열기', () => openPost(p.id)),
    quickAction('open', '새 탭에서 게시물 열기', () => window.open(url, '_blank', 'noopener,noreferrer')),
    quickAction('link', '게시물 링크 복사', () => copyText(url)),
    quickAction('play', '이 게시물부터 슬라이드쇼 시작', () => slideshow(p.id)),
  ];
  const file = p.attachment;
  const src = safeUrl(file?.url);
  if (src) {
    items.push('-');
    if (['image', 'album', 'audio', 'file'].includes(file.type) || isVideoFile(file)) {
      items.push(quickAction('download', file.type === 'album' ? '첫 사진 다운로드' : '첨부파일 다운로드', () => saveAttachment(safeUrl(displayAttachment(p).url), file.name)));
    }
    if (/^https?:/i.test(src)) items.push(quickAction('paperclip', '첨부파일 링크 복사', () => copyText(src)));
  }
  const report = quickAction('flag', '신고 내용 복사', () => {
    const reason = prompt('선생님께 보낼 신고 이유를 적어 주세요. 내용과 게시물 링크가 복사돼요. 자동으로 전송되지는 않아요.');
    if (reason?.trim()) copyText(`게시물 확인을 부탁드립니다.\n${reason.trim()}\n${url}`);
  });
  if (!canEdit(p) || (!isAdmin() && settings().frozen)) {
    menu(anchor, [...items, '-', report]);
    return;
  }
  const patch = async (ch, msg) => {
    try {
      const row = await api.updatePost(p.id, S.token, ch, S.adminKey);
      localChange({ type: 'post', op: 'UPSERT', row });
      if (ch.approved === false || (ch.publish_at && isScheduled(row))) api.broadcast(S.slug, { type: 'post', op: 'DELETE', id: p.id });
      if (msg) toast(msg);
    } catch (err) {
      toast(errMsg(err), true);
    }
  };
  items.push({
    palette: Object.entries(COLORS)
      .map(([k, v], i) => `<button type="button" data-color="${k}" aria-pressed="${k === (p.color || 'white')}"
          aria-label="${['하양', '빨강', '주황', '노랑', '초록', '파랑', '보라', '분홍', '회색'][i]}" style="--swatch:${v}">
          <svg class="ui-icon" aria-hidden="true"><use href="#i-check"/></svg></button>`)
      .join(''),
    run: (color) => patch({ color }),
  }, quickAction('edit', '게시물 편집', () => composer({ post: p })));
  const sectioned = S.board.layout === 'columns' || S.board.layout === 'rows';
  if (canWrite() && !p.pinned && (S.board.layout === 'timeline' || (sectioned && p.section_id))) {
    const add = (direction) => composer({ sectionId: p.section_id, neighbor: { id: p.id, direction } });
    items.push('-', quickAction('insert-before', '이전에 게시물 추가', () => add(-1)), quickAction('insert-after', '다음에 게시물 추가', () => add(1)));
  }
  if (canWrite() && isPublic(p)) {
    items.push('-', quickAction('duplicate', '게시물 복제', () => duplicateCard(p)));
    if (isAdmin()) {
      items.push(quickAction('copy', '다른 보드로 복사', () => copyPostModal(p)),
        quickAction('share', '다른 보드로 링크 전송', () => copyPostModal(p, true)));
      const cover = safeUrl(file?.thumb) || src;
      if (['image', 'album'].includes(file?.type) && (/^https:\/\//i.test(cover) ||
          (api.mode === 'demo' && /^data:image\//i.test(cover) && cover.length < 100000))) {
        const clear = settings().coverImage === cover;
        items.push(quickAction('cover', clear ? '보드 표지 해제' : '보드 표지로 설정', async () => {
          try {
            const row = await api.updateBoard(S.slug, S.adminKey, { settings: { coverImage: clear ? '' : cover } });
            localChange({ type: 'board', op: 'UPSERT', row });
            toast(clear ? '기본 표지로 바꿨어요.' : '홈 화면의 보드 표지로 설정했어요.');
          } catch (err) { toast(errMsg(err), true); }
        }));
      }
    }
  }
  const destinations = sortedSections().filter((s) => s.id !== p.section_id);
  if (destinations.length && (sectioned || settings().useSections)) {
    items.push(quickAction('right', '다른 섹션으로 이동', () => {
      const m = modal({ title: '섹션 옮기기', body: `<div class="board-list">${destinations.map((s) =>
        `<button class="board-item" data-section="${esc(s.id)}">${esc(s.title)}</button>`).join('')}</div>` });
      m.querySelector('.board-list').onclick = (e) => {
        const target = e.target.closest('[data-section]');
        if (target) { m._close(); movePost(p, target.dataset.section); }
      };
    }));
  }
  if (S.board.layout === 'canvas') {
    items.push(p.connect_to
      ? quickAction('unlink', '연결선 지우기', () => patch({ connect_to: null }))
      : quickAction('link', '다른 글과 선으로 잇기', () => {
          S.connectFrom = p.id;
          scheduleRender();
          toast('이을 글을 눌러 주세요. (Esc로 취소)');
        }));
  }
  if (S.board.layout === 'map' || p.lat != null) {
    items.push(quickAction('edit', '위치 바꾸기', () => placePicker(p.lat != null ? { lat: p.lat, lng: p.lng, place: p.place } : null, (v) => patch(v))));
  }
  items.push('-');
  if (isAdmin()) {
    items.push(p.pinned ? quickAction('pin', '고정 풀기', () => patch({ pinned: false })) : quickAction('pin', '게시물 고정', () => patch({ pinned: true }, '고정했어요.')));
    items.push(p.approved ? quickAction('eye-off', '숨기기 (승인 취소)', () => setApproved(p, false)) : quickAction('check', '승인하기', () => setApproved(p, true)));
    if (isScheduled(p)) items.push(quickAction('play', '지금 바로 공개', () => patch({ publish_at: null }, '공개했어요.')));
  }
  items.push(report, quickAction('trash', '게시물 삭제', () => deletePost(p), true));
  menu(anchor, items);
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

function activityModal() {
  const st = settings();
  const m = modal({
    title: '활동',
    body: `<div class="board-panel activity">
      <div class="activity-tabs">
        <button type="button" data-group="author" aria-pressed="true">공동작업자별</button>
        ${st.showTime ? '<button type="button" data-group="date" aria-pressed="false">날짜별</button>' : ''}
      </div>
      <div class="activity-filter">
        <select id="activity-filter" aria-label="표시">
          <option value="all">표시 전체</option><option value="media">첨부가 있는 글</option>
          ${isAdmin() ? '<option value="pending">승인 대기</option><option value="later">예약된 글</option>' : ''}
        </select>
        <select id="activity-sort" aria-label="정렬">
          <option value="name">정렬 A-Z</option><option value="count">글 많은 순</option>
          ${st.showTime ? '<option value="recent">최근순</option>' : ''}
        </select>
        <button id="activity-toggle" type="button">모두 접기</button>
      </div>
      <div id="activity-list"></div>
    </div>`,
  });
  let group = 'author';
  const list = $('#activity-list', m);
  const toggle = $('#activity-toggle', m);
  const draw = () => {
    const filter = $('#activity-filter', m).value;
    const sort = $('#activity-sort', m).value;
    const groups = new Map();
    const posts = [...S.posts.values()].filter(p => isAdmin() || isPublic(p)).sort((a,b) => b.created_at.localeCompare(a.created_at));
    for (const p of posts) {
      if ((filter === 'pending' && p.approved) || (filter === 'later' && !isScheduled(p)) ||
          (filter === 'media' && !p.attachment)) continue;
      const key = group === 'date' ? new Date(p.created_at).toLocaleDateString('ko-KR')
        : st.showAuthor && p.author_name ? p.author_name : '익명';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    const entries = [...groups.entries()];
    if (sort === 'count') entries.sort((a,b) => b[1].length - a[1].length);
    if (sort === 'name' && group === 'author') entries.sort((a,b) => a[0].localeCompare(b[0], 'ko'));
    list.innerHTML = entries.map(([name, rows]) => `
      <details open>
        <summary>${group === 'author' ? avatarHtml(name, '', 'ava xs') : panelIcon('clock')}<b>${esc(name)}</b><span>${panelIcon('grid')} ${rows.length}</span></summary>
        <div class="panel-block">${rows.map(p => {
          const a = displayAttachment(p);
          const src = a?.type === 'image' ? safeUrl(a.thumb) || safeUrl(a.url)
            : a?.type === 'album' ? safeUrl(a.items?.[0]?.thumb) : '';
          return `<button type="button" data-activity-id="${esc(p.id)}"><span>
            <b>${esc(p.title || bodyText(p).slice(0,50) || '게시물')}</b>
            <small>${!p.approved ? '승인 대기' : isScheduled(p) ? '예약' : st.showTime ? timeAgo(p.created_at) : '게시물'}</small>
          </span>${src ? `<img loading="lazy" alt="" src="${esc(src)}" />` : ''}</button>`;
        }).join('')}</div>
      </details>`).join('') || '<p class="muted">표시할 게시물이 없어요.</p>';
    toggle.disabled = entries.length === 0;
    toggle.textContent = '모두 접기';
  };
  toggle.onclick = () => {
    const expand = !list.querySelector('details[open]');
    for (const el of list.querySelectorAll('details')) el.open = expand;
  };
  list.addEventListener('toggle', () => {
    toggle.textContent = list.querySelector('details[open]') ? '모두 접기' : '모두 펼치기';
  }, true);
  m.addEventListener('change', draw);
  m.addEventListener('click', e => {
    const tab = e.target.closest('[data-group]');
    if (tab) {
      group = tab.dataset.group;
      for (const btn of m.querySelectorAll('[data-group]')) btn.setAttribute('aria-pressed', String(tab === btn));
      $('#activity-sort', m).value = group === 'date' ? 'recent' : 'name';
      $('#activity-sort option[value=name]', m).disabled = group === 'date';
      draw();
    }
    const post = e.target.closest('[data-activity-id]');
    if (post) {
      m._close();
      openPost(post.dataset.activityId);
    }
  });
  draw();
}

function boardInfoModal() {
  const b = S.board;
  const posts = [...S.posts.values()].filter(p => isAdmin() || isPublic(p));
  const m = modal({
    title: '세부정보',
    body: `<div class="board-panel board-info">
      <h3>${esc(b.icon)} ${esc(b.title)}</h3>
      <p>${esc(b.description)}</p>
      <div class="panel-block">
        <div class="switch-row">레이아웃 <b>${esc(LAYOUTS[b.layout]?.name)}</b></div>
        <div class="switch-row">게시물 <b>${posts.length}</b></div>
        <div class="switch-row">댓글 <b>${posts.reduce((n,p) => n + commentsOf(p.id).length, 0)}</b></div>
        <div class="switch-row">지금 보고 있는 사람 <b>${S.viewers || 1}명</b></div>
      </div>
      <button type="button" class="btn" id="info-copy">${panelIcon('link')}참여 링크 복사</button>
    </div>`,
  });
  $('#info-copy', m).onclick = () => copyText(boardUrl());
}

async function toggleBoardFreeze() {
  const frozen = !settings().frozen;
  if (!confirm(frozen ? '보드를 동결할까요? 방문자는 글을 읽을 수만 있어요.' : '동결을 풀고 이전 참여 권한을 복원할까요?')) return;
  try {
    await updateAccess({ frozen });
    toast(frozen ? '보드를 동결했어요.' : '동결을 풀었어요.');
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function toggleBoardFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast('이 브라우저에서 전체화면으로 전환할 수 없어요.', true);
  }
}

function boardMenu(anchor) {
  const action = (icon, text, run, quick = false) => ({ text: panelIcon(icon, quick) + text, run });
  const admin = isAdmin();
  const presentation = action('play', '슬라이드쇼', slideshow, true);
  const items = [
    ...(sandbox ? [presentation] : []),
    action('share', '공유', shareModal, true),
    admin ? action('copy', '복제', remakeModal, true) : action('link', '링크 복사', () => copyText(boardUrl()), true),
    ...(sandbox ? [] : [action('activity', '활동', activityModal, true), presentation]),
    admin ? action('settings', '설정', settingsModal, true) : action('qr', 'QR 코드', qrFull, true),
    action('info', '세부정보', boardInfoModal),
    action('star', isBookmarked(S.slug, api.mode) ? '북마크에서 빼기' : '북마크 추가', () => {
      const saved = toggleBookmark(S.slug, api.mode);
      toast(saved ? '이 브라우저의 북마크에 추가했어요.' : '북마크에서 뺐어요.');
    }),
  ];
  if (admin) {
    const noun = sandbox ? '샌드박스' : '보드';
    items.push('-',
      action('freeze', noun + (settings().frozen ? ' 동결 해제' : ' 동결'), toggleBoardFreeze),
      action('archive', '보관하기', () => archiveModal()),
      { ...action('trash', noun + ' 삭제', deleteBoard), danger: true });
  }
  if (document.fullscreenEnabled) {
    items.push('-', action('full', document.fullscreenElement ? '전체화면 종료' : '전체화면으로 전환하기', toggleBoardFullscreen));
  }
  menu(anchor, items);
}

// 복제·복원할 때 섹션 ID가 새로 생기므로 원래 카드 순서로 배경을 연결해요.
async function restorePageSettings(res, original, sections, changes = {}) {
  try {
    if (sections.length && (original.canvasFirstPage || original.canvasPageBackgrounds)) {
      const copy = await api.getBoard(res.slug, S.token, res.admin_key);
      const sorted = list => [...list].sort((a,b) => a.position - b.position);
      const next = sorted(copy.sections);
      if (next.length !== sections.length) throw new Error('카드 수가 달라요.');
      const ids = new Map(sorted(sections).map((s,i) => [s.id,next[i].id]));
      changes.canvasFirstPage = ids.get(original.canvasFirstPage) || next[0].id;
      changes.canvasPageBackgrounds = Object.fromEntries(Object.entries(original.canvasPageBackgrounds || {})
        .filter(([id]) => ids.has(id)).map(([id,color]) => [ids.get(id),color]));
    }
    if (Object.keys(changes).length) await api.updateBoard(res.slug, res.admin_key, {settings:changes});
    return true;
  } catch {
    toast('새 보드는 만들었지만 카드 배경이나 설정을 모두 옮기지 못했어요.', true);
    return false;
  }
}

function remakeModal() {
  const canvas = S.board.layout === 'canvas';
  const m = modal({
    title: canvas ? '샌드박스 복제' : '보드 복제',
    body: `<div class="board-panel">
      <div class="field"><label for="rm-title">${canvas ? '새 샌드박스 제목' : '새 게시판 제목'}</label><input type="text" id="rm-title" maxlength="200" value="${esc(S.board.title + ' 복사본')}" /></div>
      <div class="field"><span class="label">복사 대상</span>
        <div class="panel-block">
          <label class="switch-row"><span class="sw-text"><b>${canvas ? '개체' : '게시물'}</b><span>작성자 정보가 포함된 공개 글을 복사해요.</span></span>
            <span class="toggle"><input type="checkbox" id="rm-posts" ${canvas ? 'checked' : ''} /><span></span></span></label>
          ${canvas ? `<label class="switch-row">배경 화면<span class="toggle"><input type="checkbox" id="rm-wall" checked><span></span></span></label>
          <label class="switch-row">즐겨찾기에 추가<span class="toggle"><input type="checkbox" id="rm-star"><span></span></span></label>` :
          '<div class="switch-row">설정과 배경 화면 <span class="muted">포함</span></div>'}
          <div class="switch-row">${canvas ? '카드와 설정' : '섹션'} <span class="muted">포함</span></div>
          <div class="switch-row">댓글과 반응 <span class="muted">제외</span></div>
        </div>
      </div>
    </div>`,
    foot: `<button class="btn primary" id="rm-go">복제</button>`,
  });
  $('#rm-title', m).focus();
  $('#rm-go', m).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const original = settings(), sections = sortedSections();
      const res = await api.remakeBoard(S.slug, S.adminKey, $('#rm-title', m).value.trim(), $('#rm-posts', m).checked);
      saveBoardKey(res.slug, res.admin_key);
      const ok = await restorePageSettings(res, original, sections, canvas && !$('#rm-wall',m).checked ? { background:'sky', backgroundImage:'' } : {});
      if (canvas && $('#rm-star',m).checked && !isBookmarked(res.slug,api.mode)) toggleBookmark(res.slug,api.mode);
      rememberBoard(res.board, true);
      m._close();
      if (ok) toast('복제했어요!');
      location.hash = '#/b/' + res.slug;
    } catch (err) {
      toast(errMsg(err), true);
      e.target.disabled = false;
    }
  };
}

async function copyPostModal(p, linkOnly = false) {
  const postLink = itemUrl('post', p.id);
  const local = ls.get(recentKey, []).filter((b) => b.slug !== S.slug && (ls.get('cb-admin-' + b.slug) || ls.get(teacherKey)));
  let list = local.map((b) => ({ slug: b.slug, title: b.title, icon: b.icon }));
  const tk = teacherCredential();
  if (teacherAccess()) {
    try {
      list = (await api.teacherBoards(tk)).filter((b) => b.slug !== S.slug);
    } catch {}
  }
  const m = modal({
    title: linkOnly ? '다른 보드로 링크 전송' : '다른 보드로 복사',
    body: list.length
      ? `<div class="board-list">${list.map((b) => `<button class="board-item" data-slug="${esc(b.slug)}"><div class="bi-icon">${esc(b.icon)}</div><div class="bi-text"><div class="bi-title">${esc(b.title)}</div></div></button>`).join('')}</div>`
      : '<p class="muted">복사할 수 있는 다른 보드가 없어요. 내가 관리하는 보드만 고를 수 있어요.</p>',
  });
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-slug]');
    if (!b) return;
    const target = b.dataset.slug;
    if (linkOnly && !confirm('선택한 보드에 이 게시물의 링크를 올릴까요? 링크가 있는 사람은 현재 보드에 들어올 수 있어요.')) return;
    b.disabled = true;
    try {
      await api.createPost(target, S.token, linkOnly ? {
        title: p.title || '게시물 링크', attachment: { type: 'link', url: postLink, name: '게시물 열기' }, author_name: userName() || S.name,
      } : {
        title: p.title, body: p.body, attachment: p.attachment, color: p.color, author_name: p.author_name,
        lat: p.lat, lng: p.lng, place: p.place,
      }, ls.get('cb-admin-' + target) || tk);
      m._close();
      toast(linkOnly ? '링크를 전송했어요.' : '복사했어요.');
    } catch (err) {
      b.disabled = false;
      toast(errMsg(err), true);
    }
  });
}

function gradeModal(p) {
  const r = p.reactions || {};
  const cur = r.count ? r.sum : '';
  const m = modal({
    title: '💯 점수 주기',
    body: `<div class="field"><label for="gr-v">점수 (0~100)</label><input type="number" id="gr-v" min="0" max="100" value="${cur}" /></div>
      <div class="seg" id="gr-quick">${[100, 90, 80, 70, 60, 50].map((v) => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div>`,
    foot: `<button class="btn" id="gr-x">점수 지우기</button><button class="btn primary" id="gr-ok">주기</button>`,
  });
  $('#gr-quick', m).onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (b) $('#gr-v', m).value = b.dataset.v;
  };
  const set = async (v) => {
    try {
      const summary = await api.react(p.id, S.token, v, S.adminKey);
      localChange({ type: 'post', op: 'PATCH', id: p.id, patch: { reactions: summary } });
      m._close();
    } catch (err) {
      toast(errMsg(err), true);
    }
  };
  $('#gr-ok', m).onclick = () => {
    const v = Math.round(Number($('#gr-v', m).value));
    if (!Number.isFinite(v) || v < 0 || v > 100) return toast('0부터 100까지 써 주세요.', true);
    set(v === 0 ? 0 : v);
  };
  $('#gr-x', m).onclick = () => set(0);
  setTimeout(() => $('#gr-v', m).focus(), 30);
}

async function vote(p, choice) {
  const before = S.myVotes[p.id];
  if (choice < 0) delete S.myVotes[p.id];
  else S.myVotes[p.id] = choice;
  scheduleRender();
  try {
    const counts = await api.votePoll(p.id, S.token, choice < 0 ? null : choice);
    localChange({ type: 'post', op: 'PATCH', id: p.id, patch: { poll_counts: counts } });
  } catch (err) {
    if (before == null) delete S.myVotes[p.id];
    else S.myVotes[p.id] = before;
    toast(errMsg(err), true);
    scheduleRender();
  }
}

// ------------------------------------------------------------------
// 슬라이드쇼
// ------------------------------------------------------------------

let slideIdx = 0;
let slideTimer = null;
function slideItems() {
  if (!sandbox) return orderedPosts();
  return sandbox.pages.list();
}

function slideshow(firstId = null) {
  if (sandbox) firstId = S.posts.get(firstId)?.section_id || sandbox.pages.id;
  const list = slideItems();
  if (!list.length) return toast('보여 줄 글이 없어요.');
  closeAll();
  slideIdx = firstId ? Math.max(0, list.findIndex((p) => p.id === firstId)) : 0;
  const el = document.createElement('div');
  el.className = 'slideshow';
  el.tabIndex = -1;
  document.body.appendChild(el);
  el.focus();
  drawSlide();
  el.requestFullscreen?.().catch(() => {});
}

function drawSlide() {
  const el = $('.slideshow');
  if (!el) return;
  const list = slideItems();
  if (!list.length) return closeSlides();
  slideIdx = Math.max(0, Math.min(slideIdx, list.length - 1));
  const p = list[slideIdx];
  const st = settings();
  const sec = S.sections.get(p.section_id)?.title;
  const playing = $('.ss-video iframe, .slideshow video, .slideshow audio', el);
  const keepMedia = playing && el.dataset.post === p.id;
  el.dataset.post = p.id;
  const icon = sandbox ? '<img src="assets/board.svg" width="18" height="18" alt="우리 보드">' : esc(S.board.icon);
  const index = `<span class="ss-index">${slideIdx + 1} / ${list.length}</span>`;
  const top = `<div class="ss-top"><span class="ss-qr" aria-label="보드 참여 QR 코드">${qrSvg(boardUrl())}</span><span class="ss-board">${icon} ${esc(S.board.title)}${sec ? ' · ' + esc(sec) : ''}</span><span class="spacer"></span>
      <details class="ss-cover">
        <summary><span>표지</span><span><img src="assets/wordmark.svg" width="36" alt="우리 보드"> <span class="sr">표지 닫기</span></span></summary>
        <div class="ss-heading">
          <span>${esc(LAYOUTS[S.board.layout]?.name || '우리 보드')}</span>
          <h2>${esc(S.board.title)}</h2>
        </div>
      </details>
      ${sandbox ? '' : `${index}<button class="icon-btn" data-ss="auto" title="자동 넘기기">${slideTimer ? '⏸' : '⏵'}</button>`}
      <button class="icon-btn" data-ss="close" title="닫기 (Esc)"><svg class="ui-icon" aria-hidden="true"><use href="#i-close"/></svg></button></div>`;
  if (sandbox) {
    const chevron = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 4 8 8-8 8"/></svg>';
    el.innerHTML = `${top}<div class="ss-stage sb-stage">${sandbox.slide(p.id)}</div>
      <div class="sb-playback" role="group" aria-label="카드 발표">
        <button data-ss="auto" aria-pressed="${!!slideTimer}" title="자동 넘기기">
          <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${slideTimer ? '<path d="M8 5v14m8-14v14"/>' : '<use href="#i-play"/>'}</svg>자동
        </button>
        <div class="sb-progress" aria-hidden="true" style="--pages:${list.length};--through:${100 * (slideIdx + 1) / list.length}%"></div>
        <button class="ss-nav prev" data-ss="prev" aria-label="이전 카드" ${slideIdx === 0 ? 'disabled' : ''}>${chevron}</button>
        ${index}
        <button class="ss-nav next" data-ss="next" aria-label="다음 카드" ${slideIdx === list.length - 1 ? 'disabled' : ''}>${chevron}</button>
      </div>`;
    return;
  }
  const att = p.attachment ? `<div class="ss-att ${youtubeId(p.attachment.url || '') ? 'ss-video' : ''}">${attachmentHtml(p.attachment, true, p)}</div>` : '';
  const text = `<div class="ss-text c-${esc(p.color || 'white')}">
      ${p.title ? `<h2>${esc(p.title)}</h2>` : ''}
      ${bodyText(p) ? `<div class="ss-body">${fmt(bodyText(p))}</div>` : ''}
      ${p.place ? `<div class="post-place">📍 ${esc(p.place)}</div>` : ''}
      <div class="ss-meta">${st.showAuthor && p.author_name ? avatarHtml(p.author_name, p.author_avatar, 'ava sm') + ' <b>' + esc(p.author_name) + '</b>' : ''}
        ${isPublic(p) ? `<span class="post-foot" data-id="${p.id}">${reactionsHtml(p)}</span>` : ''}</div></div>`;
  if (keepMedia) {
    el.querySelector('.ss-top').outerHTML = top;
    el.querySelector('.ss-text').outerHTML = text;
    return;
  }
  el.innerHTML = `${top}<div class="ss-stage ${p.attachment ? '' : 'text-only'}" data-id="${p.id}">${att}${text}</div>
    <button class="ss-nav prev" data-ss="prev" aria-label="이전">‹</button><button class="ss-nav next" data-ss="next" aria-label="다음">›</button>`;
}

function closeSlides() {
  clearInterval(slideTimer);
  slideTimer = null;
  $('.slideshow')?.remove();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  scheduleRender();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ss]');
  if (!b) return;
  const a = b.dataset.ss;
  if (a === 'close') return closeSlides();
  if (a === 'prev') slideIdx--;
  if (a === 'next') slideIdx++;
  if (a === 'auto') {
    if (slideTimer) {
      clearInterval(slideTimer);
      slideTimer = null;
    } else {
      slideTimer = setInterval(() => {
        slideIdx = (slideIdx + 1) % Math.max(1, slideItems().length);
        drawSlide();
      }, 6000);
    }
  }
  drawSlide();
});

document.addEventListener('keydown', (e) => {
  if ($('.slideshow')) {
    if (e.key === 'Escape') closeSlides();
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') (slideIdx++, drawSlide(), e.preventDefault());
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') (slideIdx--, drawSlide(), e.preventDefault());
    return;
  }
  if (e.key === 'Escape' && S.connectFrom) {
    S.connectFrom = null;
    scheduleRender();
  }
  if ($('.lightbox') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    $(e.key === 'ArrowRight' ? '.lightbox .lb-next' : '.lightbox .lb-prev')?.click();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && $('.slideshow')) closeSlides();
});

async function deleteBoard() {
  const t = prompt(`보드를 지우면 글, 댓글이 모두 사라지고 되돌릴 수 없어요.\n지우려면 보드 제목 '${S.board.title}'을(를) 그대로 써 주세요.`);
  if (t == null) return;
  if (t.trim() !== S.board.title.trim()) return toast('제목이 달라서 지우지 않았어요.', true);
  try {
    await removeBoardNow();
    toast('보드를 지웠어요.');
  } catch (err) {
    toast(errMsg(err), true);
  }
}

async function removeBoardNow() {
  const id = S.board.id;
  const slug = S.slug;
  await api.deleteBoard(slug, S.adminKey);
  sessionBoardKeys.delete(slug);
  ls.del('cb-admin-' + slug);
  ls.set(recentKey, ls.get(recentKey, []).filter((b) => b.slug !== slug));
  api.cleanup(id); // 이 보드 사진 파일도 저장 공간에서 비워요
  location.hash = '#/';
}

// ------------------------------------------------------------------
// 보관하기 (구글 드라이브 · 내 컴퓨터) / 보관함 불러오기
// ------------------------------------------------------------------

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 4000);
}

// 구글 계정 연결(드라이브 권한) 화면으로 갔다가 돌아오면 하던 일을 이어서 해요.
async function goDrive(pending, fresh) {
  const tries = fresh ? 0 : +(sessionStorage.getItem('cb-drive-tries') || 0);
  if (tries >= 2) {
    sessionStorage.removeItem('cb-drive-tries');
    throw new Error('구글 드라이브에 연결하지 못했어요. 연결 화면에서 드라이브 항목에 체크했는지 확인하고 다시 해 주세요.');
  }
  sessionStorage.setItem('cb-drive-tries', String(tries + 1));
  sessionStorage.setItem('cb-drive-pending', JSON.stringify({ ...pending, userId: S.user?.id || null }));
  sessionStorage.setItem('cb-return', location.hash || '#/');
  await api.auth.signInDrive();
}

function archiveModal({ auto = null, del = false } = {}) {
  const canDrive = api.auth.available;
  const m = modal({
    title: '보관하기',
    body: `<div class="panel-block archive-info"><svg class="ui-icon" aria-hidden="true"><use href="#i-archive"/></svg><p>글, 사진, 파일, 댓글을 <b>파일 한 개</b>로 묶어 저장해요. 인터넷 없이도 열어 볼 수 있고, 나중에 홈 화면의 <b>보관함 불러오기</b>로 다시 보드로 만들 수 있어요.</p>
      ${canDrive ? '<p class="muted">구글 드라이브에 보관하면 <b>"우리 보드 보관함"</b> 폴더에 저장돼요. 처음 한 번은 구글 계정 연결 화면이 나와요.</p>' : ''}
      </div>
      <label class="switch-row panel-block"><span class="sw-text"><b>보관한 뒤 이 보드 지우기</b><span>저장 공간을 비워요. 보관 파일로 언제든 다시 만들 수 있어요.</span></span>
        <span class="toggle"><input type="checkbox" id="ar-del" ${del ? 'checked' : ''} /><span></span></span></label>
      <div class="ar-msg" id="ar-msg" aria-live="polite"></div>`,
    foot: `<button class="btn" id="ar-down"><svg class="ui-icon" aria-hidden="true"><use href="#i-download"/></svg>내 컴퓨터에 내려받기</button>${canDrive ? '<button class="btn primary" id="ar-drive"><svg class="ui-icon" aria-hidden="true"><use href="#i-archive"/></svg>구글 드라이브에 보관</button>' : ''}`,
  });
  const msgEl = $('#ar-msg', m);
  const msg = (t, err = false) => {
    msgEl.textContent = t;
    msgEl.classList.toggle('bad', err);
  };
  const busy = (v) => m.querySelectorAll('.modal-foot .btn').forEach((b) => (b.disabled = v));

  async function run(where, isAuto) {
    const deleteIt = $('#ar-del', m).checked;
    const pending = { act: 'archive', slug: S.slug, del: deleteIt };
    if (deleteIt && !isAuto && !confirm(`보관한 뒤 '${S.board.title}' 보드를 지워요. 계속할까요?`)) return;
    busy(true);
    try {
      let token = null;
      if (where === 'drive') {
        token = await api.auth.googleToken();
        if (!token) {
          msg('구글 계정 연결 화면으로 가요…');
          return await goDrive(pending, !isAuto);
        }
      }
      await resync();
      const file = await buildArchive({
        storageBase: api.storageBase,
        media: api.media,
        board: S.board,
        sections: sortedSections(),
        posts: [...S.posts.values()],
        comments: [...S.comments.values()],
        onProgress: msg,
      });
      if (where === 'drive') {
        let info;
        try {
          info = await drive.upload(token, file, { boardTitle: S.board.title, onProgress: msg });
        } catch (err) {
          if (!err.reauth) throw err;
          msg(err.message);
          return await goDrive(pending, false);
        }
        sessionStorage.removeItem('cb-drive-tries');
        msgEl.classList.remove('bad');
        msgEl.innerHTML = `✅ 드라이브에 보관했어요: <b>${esc(info.name)}</b> (${fileSize(file.blob.size)})
          ${info.webViewLink ? ` <a href="${esc(info.webViewLink)}" target="_blank" rel="noopener">드라이브에서 보기</a>` : ''}`;
      } else {
        downloadBlob(file.blob, file.filename);
        msg(`✅ 내려받았어요: ${file.filename} (${fileSize(file.blob.size)})`);
        if (deleteIt && !file.missing && !confirm('파일이 잘 저장됐나요? 확인을 누르면 보드를 지워요.')) return busy(false);
      }
      if (file.missing) {
        toast(`파일 ${file.missing}개는 원래 주소로 남겼어요.${deleteIt ? ' 원본 보드는 삭제하지 않았어요.' : ''}`, true);
        return busy(false);
      }
      if (deleteIt) {
        await removeBoardNow();
        m._close();
        toast('보관하고 보드를 지웠어요.');
        return;
      }
      busy(false);
    } catch (err) {
      msg(errMsg(err), true);
      busy(false);
    }
  }
  $('#ar-down', m).onclick = () => run('down');
  if (canDrive) $('#ar-drive', m).onclick = () => run('drive');
  if (auto === 'drive') run('drive', true);
}

async function restoreFlow(getText) {
  const m = modal({
    title: '📂 보관함 불러오기',
    body: '<div class="ar-msg" id="ar-msg" aria-live="polite">파일을 읽는 중…</div>',
    foot: '<button class="btn" data-close>닫기</button>',
  });
  const msgEl = $('#ar-msg', m);
  const msg = (t, err = false) => {
    msgEl.textContent = t;
    msgEl.classList.toggle('bad', err);
  };
  try {
    const data = parseArchive(await getText(msg));
    const nFiles = Object.keys(data.assets).length;
    msgEl.innerHTML = `<div class="ar-preview"><span class="ap-icon">${esc(data.board.icon || '📌')}</span>
        <div><b>${esc(data.board.title)}</b><div class="muted">${esc(LAYOUTS[data.board.layout]?.name || '')} · 글 ${data.posts.length}개 · 댓글 ${data.comments.length}개 · 사진·파일 ${nFiles}개</div>
        <div class="muted">보관한 날 ${fullDate(data.saved_at)}</div></div></div>
      <p class="muted">새 보드로 만들어요. 반응(좋아요)과 투표 수는 0부터 다시 시작해요.</p>`;
    $('.modal-foot', m).innerHTML = '<button class="btn" data-close>취소</button><button class="btn primary" id="ar-go">보드로 불러오기</button>';
    $('#ar-go', m).onclick = async (e) => {
      e.target.disabled = true;
      try {
        const res = await restoreArchive({ api, data, onProgress: msg });
        saveBoardKey(res.slug, res.admin_key);
        const ok = await restorePageSettings(res, data.board.settings || {}, data.sections || []);
        rememberBoard(res.board, true);
        m._close();
        if (ok) toast(res.failed ? `불러왔어요. 파일 ${res.failed}개는 올리지 못했어요.` : '보드로 불러왔어요!', !!res.failed);
        location.hash = '#/b/' + res.slug;
      } catch (err) {
        msg(errMsg(err), true);
        e.target.disabled = false;
      }
    };
  } catch (err) {
    msg(errMsg(err), true);
  }
}

async function driveListModal(isAuto) {
  try {
    const token = await api.auth.googleToken();
    if (!token) return await goDrive({ act: 'list' }, !isAuto);
    const m = modal({ title: '☁️ 드라이브 보관함', body: '<p class="muted">불러오는 중…</p>', wide: true });
    let files;
    try {
      files = await drive.list(token);
    } catch (err) {
      if (!err.reauth) throw Object.assign(err, { m });
      m._close();
      return await goDrive({ act: 'list' }, false);
    }
    sessionStorage.removeItem('cb-drive-tries');
    $('.modal-body', m).innerHTML = files.length
      ? `<div class="board-list">${files
          .map(
            (f) => `<div class="board-item">
          <div class="bi-icon">🗄️</div>
          <div class="bi-text"><div class="bi-title">${esc(f.appProperties?.cbTitle || f.name)}</div>
            <div class="bi-sub">${esc(f.name)} · ${fileSize(+f.size || 0)} · ${fullDate(f.createdTime)}</div></div>
          ${f.webViewLink ? `<a class="btn small" href="${esc(f.webViewLink)}" target="_blank" rel="noopener">열기</a>` : ''}
          <button class="btn small primary" data-file="${esc(f.id)}">불러오기</button></div>`
          )
          .join('')}</div>`
      : '<p class="muted">드라이브 보관함이 비어 있어요. 보드 메뉴의 <b>보관하기</b>로 먼저 보관해 보세요.</p>';
    m.querySelectorAll('[data-file]').forEach((b) => {
      b.onclick = () => {
        m._close();
        restoreFlow((msg) => drive.download(token, b.dataset.file, msg));
      };
    });
  } catch (err) {
    if (err.m) $('.modal-body', err.m).innerHTML = `<p class="bad">${esc(errMsg(err))}</p>`;
    else toast(errMsg(err), true);
  }
}

document.addEventListener('change', (e) => {
  if (e.target.id !== 'ar-file' || !e.target.files?.[0]) return;
  const f = e.target.files[0];
  e.target.value = '';
  restoreFlow(() => f.text());
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const card = el.closest('.post');
  const p = card ? S.posts.get(card.dataset.id) : S.posts.get(el.closest('.ss-stage, .post-foot[data-id]')?.dataset.id) || null;

  // 캔버스 선 잇기: 이을 글을 고르는 중이면 카드 클릭을 가로채요.
  if (S.connectFrom && card && p && act !== 'post-menu') {
    e.preventDefault();
    e.stopPropagation();
    const from = S.connectFrom;
    S.connectFrom = null;
    if (from === p.id) return scheduleRender();
    try {
      const row = await api.updatePost(from, S.token, { connect_to: p.id }, S.adminKey);
      localChange({ type: 'post', op: 'UPSERT', row });
      toast('선으로 이었어요.');
    } catch (err) {
      toast(errMsg(err), true);
      scheduleRender();
    }
    return;
  }

  switch (act) {
    case 'new-board':
      return newBoardModal(el.dataset.layout, el.dataset.template, el.dataset.starter);
    case 'login':
      return login();
    case 'demo-name': {
      if (api.mode !== 'demo') return;
      const m = modal({
        title: '체험 모드',
        body: `<div class="field"><label for="demo-name">새 글에 표시할 이름</label><input type="text" id="demo-name" maxlength="40" value="${esc(S.name)}" placeholder="이름 (선택)"><small>이 브라우저에만 저장돼요.</small></div>`,
        foot: '<button class="btn" data-close>취소</button><button class="btn primary" id="demo-save">저장</button>',
      });
      $('#demo-save', m).onclick = () => {
        S.name = $('#demo-name', m).value.trim();
        ls.set('cb-name', S.name);
        m._close();
        render();
      };
      return;
    }
    case 'user-menu':
      return menu(el, [
        { label: `${userName()} (${S.user?.email || ''})` },
        { text: '🚪 로그아웃', run: async () => {
          try {
            await api.auth.signOut();
          } catch (e) {
            toast(errMsg(e), true);
          }
        } },
      ]);
    case 'search': {
      const box = $('.bh-search');
      box.classList.toggle('open');
      if (box.classList.contains('open')) box.querySelector('input').focus();
      else {
        S.query = '';
        box.querySelector('input').value = '';
        renderBody();
      }
      return;
    }
    case 'slideshow':
      return slideshow();
    case 'vote':
      e.stopPropagation();
      if (needLogin()) return loginNeededModal();
      return p && vote(p, Number(el.dataset.choice));
    case 'grade':
      e.stopPropagation();
      return p && gradeModal(p);
    case 'open-post-id':
      return openPost(el.dataset.id);
    case 'map-focus': {
      const t = S.posts.get(el.dataset.id);
      if (t && S.map) {
        S.map.setView([t.lat, t.lng], Math.max(S.map.getZoom(), 15));
        S.mapLayer.eachLayer((l) => {
          const ll = l.getLatLng();
          if (ll.lat === t.lat && ll.lng === t.lng) l.openPopup();
        });
      }
      return;
    }
    case 'teacher-logout':
      teacherVisits.clear();
      ls.del(teacherKey);
      return renderHome();
    case 'forget-board':
      e.preventDefault();
      ls.set(recentKey, ls.get(recentKey, []).filter((b) => b.slug !== el.dataset.slug));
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
      if (needLogin()) return loginNeededModal();
      return p && react(p, Number(el.dataset.v));
    case 'approve':
      return p && setApproved(p, true);
    case 'zoom': {
      if (card?.dataset.justDragged) return;
      const post = p || S.posts.get(el.closest('[data-id]')?.dataset.id);
      const album = post?.attachment?.type === 'album' ? displayAttachment(post).items.map((x) => x.url) : [el.dataset.src];
      let i = Math.max(0, +(el.dataset.album || 0));
      const lb = document.createElement('div');
      lb.className = 'lightbox';
      const draw = () => {
        lb.innerHTML = `<img src="${esc(safeUrl(album[i]))}" alt="" />${album.length > 1
          ? `<button class="lb-prev" aria-label="이전">‹</button><button class="lb-next" aria-label="다음">›</button><span class="lb-count">${i + 1} / ${album.length}</span>` : ''}`;
      };
      draw();
      lb.onclick = (ev) => {
        if (ev.target.closest('.lb-prev')) i = (i - 1 + album.length) % album.length;
        else if (ev.target.closest('.lb-next')) i = (i + 1) % album.length;
        else return lb.remove();
        draw();
      };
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
    case 'activity':
      return activityModal();
    case 'board-full':
      return toggleBoardFullscreen();
    case 'board-menu':
      return boardMenu(el);
    case 'drive-list':
      return driveListModal();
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
    case 'section-menu':
      if (isAdmin()) return sectionMenu(el);
      return;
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
      const list = await api.teacherBoards(code);
      if (!form.isConnected) return;
      ls.set(teacherKey, code);
      toast('선생님 코드를 확인했어요.');
      renderHome(list);
    } catch (err) {
      toast(errMsg(err), true);
    }
  }
  if (form.dataset.form === 'comment') {
    const body = $('#cm-body', form).value.trim();
    const name = $('#cm-name', form)?.value.trim() ?? userName();
    if (!body) return;
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      if (!S.user && name !== S.name) {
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
  if (api.auth.available) {
    try {
      S.user = await api.auth.user();
    } catch {}
    // 구글 로그인에서 돌아왔으면 원래 보던 곳으로
    const back = sessionStorage.getItem('cb-return');
    if (location.search.includes('code=') || location.search.includes('error=')) {
      if (/error=/.test(location.search)) toast('로그인하지 못했어요. 다시 해 주세요.', true);
      history.replaceState(null, '', location.pathname + (back || location.hash || '#/'));
      sessionStorage.removeItem('cb-return');
    } else if (back && S.user) {
      sessionStorage.removeItem('cb-return');
    }
    api.auth.onChange((u) => {
      if ((u?.id || null) === (S.user?.id || null)) return;
      // 계정을 바꾸면 이전 보드의 실시간 채널, 대기 글과 작업 중인 요청도 버려요.
      api.media?.clear();
      S.unsub?.();
      clearInterval(S.resyncTimer);
      teacherVisits.clear();
      sessionBoardKeys.clear();
      if (S.googleOwner) ls.del(teacherKey);
      sessionStorage.removeItem('cb-drive-pending');
      sessionStorage.removeItem('cb-drive-tries');
      document.body.replaceChildren();
      location.reload();
    });
    if (S.user) {
      try {
        S.googleOwner = (await api.isGoogleOwner()) === true;
      } catch {
        toast('계정 권한을 확인하지 못했어요. 새로고침해서 다시 시도해 주세요.', true);
      }
    }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('storage', (event) => {
    if (event.key !== teacherKey && event.key !== null) return;
    teacherVisits.clear();
    if (!S.slug && $('.home')) renderHome();
  });
  await route();

  // 구글 드라이브 연결 화면에서 돌아왔으면 하던 일(보관하기, 보관함 보기)을 이어서 해요.
  const pend = JSON.parse(sessionStorage.getItem('cb-drive-pending') || 'null');
  sessionStorage.removeItem('cb-drive-pending');
  if (pend && api.auth.available) {
    // 로그인 없이 시작한 첫 연결은 허용하되 다른 계정의 보관·삭제 요청은 이어받지 않아요.
    if (!S.user || (pend.userId !== null && pend.userId !== S.user.id)) {
      sessionStorage.removeItem('cb-drive-tries');
      toast('구글 계정을 확인하고 드라이브 작업을 다시 시작해 주세요.', true);
      return;
    }
    if (!(await api.auth.googleToken())) toast('구글 드라이브에 연결하지 못했어요. 다시 해 주세요.', true);
    else if (pend.act === 'archive' && S.slug === pend.slug && isAdmin()) archiveModal({ auto: 'drive', del: !!pend.del });
    else if (pend.act === 'list' && !S.slug) driveListModal(true);
  }
})();
