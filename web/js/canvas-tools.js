// 샌드박스 도구. 좌표와 선은 화면 배율과 무관한 작업판 단위로 저장해요.
const WIDTH = 1118, HEIGHT = 630;
const cap = (n, min, max) => Math.min(max, Math.max(min, n));
const num = (n, min, max, fallback) => Number.isFinite(n) ? cap(n, min, max) : fallback;
const str = (value, limit = 1200) => typeof value === 'string' ? value.slice(0, limit) : '';
const esc = (text) => text.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const ink = (c, fallback = '#362a20') => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c) ? c : fallback;
const align = (a) => ['center', 'right'].includes(a) ? a : 'left';
const colors = [
  ['#413c36', '검정'], ['#ed4435', '빨강'], ['#ff7b32', '주황'],
  ['#ffbe00', '노랑'], ['#4fc22f', '초록'], ['#0ab4a6', '청록'],
  ['#348edc', '파랑'], ['#9756db', '보라'], ['#ff4380', '분홍'], ['#ffffff', '하양'],
];
const tint = c => '#' + ink(c).slice(1).match(/../g).map(n => Math.round(parseInt(n, 16) * .24 + 194).toString(16)).join('');
const icons = {
  pan: 'M6 12V7a1.6 1.6 0 0 1 3.2 0v5-9a1.6 1.6 0 0 1 3.2 0v9-7a1.6 1.6 0 0 1 3.2 0v7-4a1.6 1.6 0 0 1 3.2 0v7a7 7 0 0 1-13 4l-4-6Q1 10 4 11l2 3',
  laser: 'M10 11l8 9 2-2-9-8zM7 3v2m-4 3H1m2-5 1.5 1.5m7-1.5L10 5m-5 6-2 2m4 0v3m6-9h3',
  select: 'M6 3l13 11h-7l-6 5zM11 13l4 8',
  pen: 'M5 21l2-5q5 2 10 0l2 5M8 12l4-10 4 10q-4 2-8 0Z',
  text: 'M4 7V4h16v3M12 4v16m-3 0h6',
  note: 'M4 4h9l7 7v9H4zM13 4v7h7',
  shape: 'M14 3l7 11H8zM9 10a6 6 0 1 0 5 5',
  arrow: 'M4 20 20 4M8 4h12v12',
  image: 'M21 12v7a2 2 0 0 1-2 2H5q-2 0-2-2V5q0-2 2-2h7M3 17l6-7 5 6 2-2 5 5M18 2v8m-4-4h8',
  sticker: 'M13 3a9 9 0 1 0 8 10q-7 1-8-10zM8 12v.3M12 12v.3M9 16q3 2 5-1',
  paint: 'M21 13v6a2 2 0 0 1-2 2H5q-2 0-2-2V5q0-2 2-2h6M3 17l6-7 5 6 2-2 5 5M18 1l1.5 4.5L24 7l-4.5 1.5L18 13l-1.5-4.5L12 7l4.5-1.5Z',
  compose: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 12h.2M12 12h.2M16 12h.2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 9v1m8-1v1M7 14q5 7 10 0',
  animal: 'M6 7a3 3 0 1 1 4-3M18 7a3 3 0 1 0-4-3M20 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0M9 11v1m6-1v1m-5 3h4l-2 2z',
  pizza: 'M4 4q13-3 17 11L4 22zM4 8q10-3 13 9M8 12h1m2 3h1',
  ball: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 7l5 4-2 5H9l-2-5zM12 7V2m5 9 4-2M7 11 3 9m6 7-3 4m9-4 3 4',
  car: 'M4 10l2-6h12l2 6M4 10h16l2 3v5H2v-5zM5 18v3m14-3v3M6 14h2m8 0h2',
  heart: 'M12 21C5 15 2 12 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-3 7-10 13z',
  check: 'M5 12l5 5L20 7',
};
const names = {
  pan: '화면 이동', laser: '레이저 포인터', select: '선택', pen: '그리기', text: '텍스트',
  note: '메모', shape: '도형', arrow: '커넥터', image: '이미지 올리기', sticker: '스티커', paint: '그림을 그려 이미지로 넣기', compose: '글쓰기와 더 많은 도구',
};
// sandbox.js에서 이미 지원하는 단축키만 도구 설명에 표시합니다.
const shortcut = {pan:'H', laser:'L', select:'V', pen:'P', text:'T', note:'N', shape:'S', sticker:'E'};
const svgIcon = (key) => `<svg class="sb-glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[key]}"${key === 'select' ? ' fill="currentColor"' : ''}/></svg>`;
const shapes = {
  ellipse: ['원', 'M50 5a45 45 0 1 1 0 90 45 45 0 1 1 0-90Z'],
  rect: ['사각형', 'M5 5H95V95H5Z'],
  cloud: ['구름', 'M22 80C-4 79 0 40 16 39 11 14 41 9 49 23 66 0 92 17 84 37 102 41 101 77 79 78 73 91 48 95 40 81Q30 87 22 80Z'],
  round: ['둥근 사각형', 'M31 13H69C104 13 104 87 69 87H31C-4 87-4 13 31 13Z'],
  right: ['화살표', 'M5 30H53V6L96 50 53 94V70H5Z'],
  star: ['별', 'M50 4L64 35 97 39 73 61 79 94 50 77 21 94 27 61 3 39 36 35Z'],
  heart: ['하트', 'M50 94C37 80 5 56 5 33 5 5 37 1 50 24 63 1 95 5 95 33 95 56 63 80 50 94Z'],
  triangle: ['삼각형', 'M50 6L96 91H4Z'],
  diamond: ['마름모', 'M50 4L96 50 50 96 4 50Z'],
  slant: ['평행사변형', 'M20 8H96L80 92H4Z'],
  hex: ['육각형', 'M50 4L91 26V74L50 96 9 74V26Z'],
  bubble: ['말풍선', 'M12 71Q6 62 6 44C6-9 94-9 94 44Q94 93 32 84L6 94Z'],
};
const emoji = [
  ['웃는 얼굴과 사람', '😀 😃 😄 😁 😆 🥹 😅 😂 🤣 🥲 ☺️ 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🫡 🤭 🤫 😶 😴 👋 👏 🙌 🤝 👍 👎 ✌️ 🤟 🙏 ✍️ 🧑‍🏫 🧑‍🎓 🏃 🕺'],
  ['동물과 자연', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐯 🐮 🐷 🐸 🐵 🐥 🐧 🐢 🐬 🐳 🦕 🦖 🦄 🦋 🐞 🐝 🌱 🌿 🍀 🌳 🌷 🌹 🌻 🌸 ☀️ 🌙 ⭐ 🌟 ✨ ⚡ 🌈 ☔ ❄️ 🔥'],
  ['음식', '🍎 🍊 🍋 🍇 🍓 🍒 🥝 🥕 🥦 🌽 🍞 🥐 🍕 🍔 🍟 🍙 🍜 🍦 🍩 🎂 🍪 🥛 🧃'],
  ['놀이와 학교', '⚽ 🏀 🏈 ⚾ 🎾 🏓 🏆 🏅 🎯 🎨 🎼 🎤 🎧 🎸 🎹 🥁 🎲 🧩 ✏️ 📝 📚 📐 🔍 🎒 🏫 🏠 ☎️ 📷 💡 ⏰ 🎁 🎉 🎈'],
  ['교통과 여행', '🚗 🚕 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🚚 🚜 🏍️ 🚲 🛴 🚂 🚆 🚝 🚇 ✈️ 🚁 🚀 ⛵ 🚢 🛶 🏝️ ⛰️ 🗺️ 🧳'],
  ['기호와 마음', '❤️ 🧡 💛 💚 💙 💜 🤍 🖤 💔 💗 💖 💯 ✅ ❌ ⭕ ❗ ❓ 🔵 🔴 🟢 🟠 🟡 🟣 ⬆️ ⬇️ ⬅️ ➡️ 🔔 📌'],
].map(([title, items]) => [title, items.split(' ')]);
const stickerIcons = ['clock','smile','animal','pizza','ball','car','heart'];
const keywords = {
  '🐶':'강아지 개', '🐱':'고양이', '🐰':'토끼', '🐻':'곰', '🦊':'여우', '🐥':'병아리',
  '🌈':'무지개', '🌸':'벚꽃', '🌷':'튤립 꽃', '☀️':'해 태양', '🌙':'달', '⭐':'별', '🌟':'별',
  '👍':'좋아요 최고', '👏':'박수', '🎉':'축하', '🏆':'우승 상', '💯':'백점', '📚':'책',
  '😂':'눈물', '🥳':'파티 축하', '😢':'슬픔', '😭':'눈물 울음', '😡':'화남', '😴':'잠',
  '✅':'체크 정답', '❌':'오답', '❓':'물음표 질문', '🍎':'사과', '🍕':'피자', '⚽':'축구',
};
const lineStyles = [['solid','실선'], ['dashed','파선'], ['dotted','점선']];
const heads = [['both','양쪽 화살표'], ['end','화살표'], ['none','선']];
const dashes = (key, size) => key === 'dashed' ? `${size*3} ${size*2}` : key === 'dotted' ? `0.01 ${size*2.2}` : 'none';

// 저장된 내용은 외부 입력이므로 숫자 범위, 색상, URL, 도형의 종류를 제한합니다.
export function objectContent(input) {
  const o = input && typeof input === 'object' ? input : {};
  const w = num(o.w, 1, 4096, 100), h = num(o.h, 1, 4096, 100);
  const stroke = ink(o.stroke), fill = ink(o.fill, 'none');
  const size = num(o.size, 1, 30, 3);
  const svg = (content, view = `0 0 ${w} ${h}`) => `<svg class="sb-art" aria-hidden="true" viewBox="${view}" preserveAspectRatio="none" stroke="${stroke}" stroke-width="${size}" fill="none" stroke-linecap="round" stroke-linejoin="round">${content}</svg>`;
  if (o.kind === 'image') {
    const url = o.attachment?.url;
    if (typeof url !== 'string' || !/^(?:https?:\/\/|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(url)) return '';
    return `<img class="sb-art" src="${esc(url)}" alt="${esc(str(o.attachment.name, 200))}" referrerpolicy="no-referrer" draggable="false">`;
  }
  if (o.kind === 'text' || o.kind === 'note') {
    const sticky = o.kind === 'note';
    const bg = ink(o.fill, sticky ? '#fff1ab' : 'transparent');
    return `<div class="sb-writing ${sticky ? 'sb-paper' : ''}" style="background:${bg};color:${stroke};font-size:${num(o.size, 10, 150, 24)}px;font-weight:${o.bold ? 700 : 400};text-align:${align(o.align)}">${esc(str(o.text))}</div>`;
  }
  if (o.kind === 'sticker') {
    return `<svg class="sb-art" aria-hidden="true" viewBox="0 0 100 100"><text x="50" y="78" text-anchor="middle" font-size="78">${esc(str(o.text, 16))}</text></svg>`;
  }
  if (o.kind === 'shape') {
    const shape = str(o.shape, 10);
    const path = Object.hasOwn(shapes, shape) ? shapes[shape][1] : shapes.rect[1];
    return svg(`<path d="${path}" fill="${fill}" stroke-dasharray="${dashes(o.dash, size)}" vector-effect="non-scaling-stroke"/>`, '0 0 100 100');
  }
  if (o.kind === 'draw') {
    const points = (Array.isArray(o.points) ? o.points : []).slice(0, 300).filter(Array.isArray)
      .map(p => [num(p[0], 0, 999, 0) * w / 999, num(p[1], 0, 999, 0) * h / 999]);
    if (!points.length) return '';
    return svg(points.length === 1 ? `<circle cx="${points[0][0]}" cy="${points[0][1]}" r="${size/2}" fill="${stroke}" stroke="none"/>`
      : `<polyline points="${points.join(' ')}"/>`);
  }
  if (o.kind === 'arrow') {
    const dx = Math.max(0, w - 12), dy = Math.max(0, h - 12);
    const length = Math.hypot(dx, dy), theta = Math.atan2(dy, dx) * 180 / Math.PI;
    const a = Math.min(length * .35, 8 + size);
    const head = `M${a} ${-a*.62}L0 0 ${a} ${a*.62}`;
    return svg(`<g transform="translate(${o.flipX ? w-6 : 6} ${o.flipY ? h-6 : 6}) scale(${o.flipX ? -1 : 1} ${o.flipY ? -1 : 1}) rotate(${theta})">
      <path d="M0 0H${length}" stroke-dasharray="${dashes(o.dash, size)}"/>
      ${o.head === 'both' ? `<path d="${head}"/>` : ''}
      ${o.head !== 'none' ? `<path d="${head}" transform="translate(${length} 0) scale(-1 1)"/>` : ''}
    </g>`);
  }
  return '';
}

export function editText(obj, onSave) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sb-edit-text';
  const sticky = obj.kind === 'note';
  dialog.innerHTML = `<form method="dialog">
    <h3>${sticky ? '메모' : '텍스트'}</h3>
    <textarea maxlength="1200" aria-label="내용" placeholder="내용을 적어 주세요" autofocus>${esc(str(obj.text))}</textarea>
    <div class="sb-t-row">
      <label>글자 <input type="color" name="ink" value="${ink(obj.stroke)}"></label>
      ${sticky ? `<label>배경 <input type="color" name="bg" value="${ink(obj.fill, '#fff1ab')}"></label>` : ''}
      <label>크기 <input required name="size" type="number" min="10" max="150" value="${Math.round(num(obj.size, 10, 150, 24))}"></label>
      <label><input name="bold" type="checkbox" ${obj.bold ? 'checked' : ''}> 굵게</label>
      <select aria-label="글자 정렬" name="align">${[['left','왼쪽'],['center','가운데'],['right','오른쪽']].map(([id, label]) => `<option value="${id}" ${obj.align === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
    </div>
    <footer><button type="button" class="btn">취소</button><button class="btn primary">완료</button></footer>
  </form>`;
  const form = dialog.querySelector('form');
  const ta = dialog.querySelector('textarea');
  const save = form.querySelector('.primary');
  function preview() {
    save.disabled = !ta.value.trim();
    ta.style.color = form.elements.ink.value;
    ta.style.backgroundColor = form.elements.bg?.value || '#ffffff';
    ta.style.fontWeight = form.elements.bold.checked ? 700 : 400;
    ta.style.textAlign = form.elements.align.value;
    ta.style.fontSize = cap(+form.elements.size.value, 12, 58) + 'px';
  }
  form.oninput = preview;
  form.onsubmit = event => {
    event.preventDefault();
    if (!ta.value.trim()) return;
    const val = new FormData(form);
    dialog.close();
    onSave({...obj, text: ta.value.trim(), stroke: val.get('ink'), fill: val.get('bg') || 'none',
      size: +val.get('size'), bold: val.has('bold'), align: val.get('align')});
  };
  dialog.onkeydown = event => {
    event.stopPropagation();
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) form.requestSubmit();
  };
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  preview();
  dialog.showModal();
}

const colorBlock = (key, value) => `<div class="sb-t-colors sb-t-grid">${colors.map(([c, label]) =>
  option(key, c, label, `<span style="--swatch:${c}"></span>`, c === value)).join('')}</div>`;
const option = (key, value, label, icon, on) => `<button type="button" data-sb-opt="${key}" data-val="${value}" title="${label}" aria-label="${label}" aria-pressed="${!!on}">${icon}</button>`;
const iconLine = (dash, head, diagonal) => `<svg class="sb-glyph" aria-hidden="true" viewBox="0 0 24 24">
  <path d="${diagonal ? 'M5 19L19 5' : 'M3 12h18'}" stroke-dasharray="${dashes(dash, 1.5)}"/>
  ${head === 'both' ? '<path d="M7 8l-4 4 4 4"/>' : ''}
  ${head !== 'none' ? '<path d="M17 8l4 4-4 4"/>' : ''}</svg>`;
const stickerList = (recent, search = '', idx = -1) => {
  const q = search.trim();
  const items = idx === -1 ? (q || !recent.length ? emoji : [['최근', recent], ...emoji]) : [emoji[idx]];
  return items.map(([group, list]) => {
    const matches = list.filter(e => !q || (group + ' ' + e + ' ' + (keywords[e] || '') + (group.includes('마음') ? ' 하트' : '')).includes(q));
    return matches.length ? `<h4>${group}</h4><div>${matches.map(e => `<button type="button" data-sb-emoji="${e}" title="${keywords[e] || e}">${e}</button>`).join('')}</div>` : '';
  }).join('') || '<p>찾는 스티커가 없어요.</p>';
};
const fit = (x, y, w, h) => ({
  x: Math.round(cap(x, 0, WIDTH - w)), y: Math.round(cap(y, 0, HEIGHT - h)), w: Math.round(w), h: Math.round(h),
});
const box = (a, b, defaultW, defaultH) => {
  if (!b) return fit(a.x - defaultW / 2, a.y - defaultH / 2, defaultW, defaultH);
  return fit(Math.min(a.x,b.x), Math.min(a.y,b.y), Math.max(20,Math.abs(a.x-b.x)), Math.max(20,Math.abs(a.y-b.y)));
};
function drawObject(points, style) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const padding = Math.max(6, style.size/2);
  const dims = fit(minX-padding, minY-padding, Math.min(WIDTH,Math.max(...xs)-minX+2*padding), Math.min(HEIGHT,Math.max(...ys)-minY+2*padding));
  const rel = (v, start, extent) => cap(Math.round((v-start)*999/extent), 0, 999);
  return {kind:'draw', ...style, ...dims, points: points.map(p => [rel(p.x,dims.x,dims.w), rel(p.y,dims.y,dims.h)])};
}

export function createTools(ctx) {
  const {S, point, canWrite, toolVisible, addObject, selectObject, toast, errMsg, uploadAttachment, composer} = ctx;
  let active = 'select', root, area, wrap, pop, gesture;
  let recent = [];
  const styles = {
    pen: {stroke:'#413c36', size:4},
    text: {stroke:'#413c36', size:30},
    note: {stroke:'#362a20', fill:'#fff1ab', size:22},
    shape: {stroke:'#348edc', shape:'rect', dash:'solid', surface:'white', size:3},
    arrow: {stroke:'#413c36', head:'end', dash:'solid', size:3},
  };
  function html() {
    if (!toolVisible(active) || (!canWrite() && !['select','pan','laser'].includes(active))) active = 'select';
    const button = key => !toolVisible(key) ? '' : `<button type="button" aria-label="${names[key]}" data-sb-tool="${key}" aria-pressed="${active === key}"${shortcut[key] ? ` aria-keyshortcuts="${shortcut[key]}"` : ''}>
      ${svgIcon(key)}<span class="sb-t-hint" aria-hidden="true">${names[key]}${shortcut[key] ? `<kbd>${shortcut[key]}</kbd>` : ''}</span>
    </button>`;
    return `<aside class="sb-tools" aria-label="작업 도구">
      <div class="sb-t-stack">
        <div class="sb-t-group">${button('pan')}${button('laser')}</div>
        <div class="sb-t-group">${button('select')}${canWrite() ? ['pen','text','note','shape','arrow','image','sticker','paint','compose'].map(button).join('') : ''}</div>
      </div>
      <div class="sb-t-pop" hidden></div>
      <input type="file" accept="image/*" hidden aria-label="이미지 올리기">
    </aside>`;
  }
  function palette() {
    if (active === 'sticker') {
      return `<div class="sb-sticker-search">${svgIcon('search')}<input type="search" aria-label="스티커 검색" placeholder="스티커 검색" maxlength="50"></div>
        <div class="sb-sticker-list">${stickerList(recent)}</div>
        <div class="sb-sticker-nav">${[['모두'], ...emoji].map(([group],i) => option('page', i-1, group, svgIcon(stickerIcons[i]), i===0)).join('')}</div>`;
    }
    const s = styles[active];
    if (!s) return '';
    let content = active === 'note' ? `<div class="sb-t-grid">${colors.map(([c,label]) => option('fill', tint(c), label,
      `<i style="background:${tint(c)}"></i>`, s.fill === tint(c))).join('')}</div>` : colorBlock('stroke', s.stroke);
    const widths = active === 'pen' ? [2,4,7,10,14,20] : ['text','note'].includes(active) ? [16,22,24,30,40,60] : [];
    if (widths.length) {
      content += `<div class="sb-t-grid">${widths.map(n => option('size', n, `${n}px`,
        active === 'pen' ? `<i style="background:currentColor;width:${n}px;height:${n}px"></i>` : n, n===s.size)).join('')}</div>`;
    }
    if (active === 'shape') {
      content += `<div class="sb-t-grid">${[['none','채우지 않기'], ['white','흰색 채우기'], ['tint','색 채우기']].map(([v,label]) =>
        option('surface', v, label, `<i class="sb-t-${v}" style="border-color:${s.stroke};background-color:${v==='tint' ? tint(s.stroke) : 'white'}"></i>`, v===s.surface)).join('')}</div>
        <div class="sb-t-grid">${lineStyles.map(([v,label]) => option('dash',v,label,iconLine(v,'none',true),v===s.dash)).join('')}</div>
        <div class="sb-t-grid">${Object.entries(shapes).map(([v,[label,d]]) => option('shape',v,label,
          `<svg class="sb-glyph" viewBox="-12 -12 124 124" aria-hidden="true"><path d="${d}" stroke-width="9"/></svg>`,v===s.shape)).join('')}</div>`;
    }
    if (active === 'arrow') {
      content += `<div class="sb-t-grid">${lineStyles.map(([v,label]) => heads.map(([head, name]) =>
        option('arrow', v+'-'+head, label+' '+name, iconLine(v,head,false), v===s.dash && head===s.head)).join('')).join('')}</div>`;
    }
    return content;
  }
  function openPalette(key) {
    const content = palette();
    if (!content) return;
    pop.dataset.for = active;
    pop.innerHTML = content;
    pop.hidden = false;
    const current = root.querySelector('[aria-pressed=true][data-sb-tool]').getBoundingClientRect();
    const h = pop.getBoundingClientRect().height;
    const y = active === 'sticker' ? (innerHeight - h) / 2 + 21 : current.top + current.height/2 - h/2;
    pop.style.top = cap(y,8,innerHeight-h-8) + 'px';
    if (key) pop.querySelector(`[data-sb-opt="${key}"][aria-pressed=true]`)?.focus({preventScroll:true});
    else if (active === 'sticker' && matchMedia('(pointer:fine)').matches) pop.querySelector('input').focus();
  }
  function paint() {
    if (!root?.isConnected) return;
    area.dataset.sbMode = active;
    for (const button of root.querySelectorAll('[data-sb-tool]')) button.setAttribute('aria-pressed', String(button.dataset.sbTool === active));
    pop.hidden = true;
  }
  function select(tool = 'select') {
    if (!root?.isConnected || !Object.hasOwn(names, tool) || !toolVisible(tool)) return;
    if (!['select','pan','laser'].includes(tool) && !canWrite()) return;
    if (gesture) finish(null,true);
    if (tool !== 'select') selectObject(null);
    active = ['compose','image','paint'].includes(tool) ? 'select' : tool;
    paint();
    if (tool === 'compose') composer();
    else if (tool === 'paint') ctx.drawPad(file => addImage(file, undefined, 'paint'));
    else if (tool === 'image') root.querySelector('input[type=file]').click();
    else openPalette();
  }
  const boardPoint = event => {
    const {x,y} = point(event);
    return {x: cap(x,0,WIDTH), y: cap(y,0,HEIGHT)};
  };
  const center = () => {
    const box = wrap.getBoundingClientRect(), page = area.getBoundingClientRect();
    return boardPoint({clientX:(Math.max(page.left,box.left)+Math.min(page.right,box.right))/2,
      clientY:(Math.max(page.top,box.top)+Math.min(page.bottom,box.bottom))/2});
  };
  async function save(obj, keepTool = false) {
    if (!canWrite()) return;
    if (!keepTool) select();
    try {
      const created = await addObject(obj);
      if (created?.id && !keepTool && active === 'select') selectObject(created.id);
    } catch (e) { toast(errMsg(e), true); }
  }
  async function addImage(file, at, source = 'image') {
    if (!canWrite() || !file || !toolVisible(source)) return;
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return toast('사진 파일을 선택해 주세요.', true);
    const target = at || center();
    const board = S.board?.id;
    try {
      const attachment = await uploadAttachment(file);
      if (S.board?.id !== board) return;
      const image = new Image();
      image.src = attachment.url;
      await image.decode();
      if (S.board?.id !== board) return;
      const scale = Math.min(1, 360/image.naturalWidth, 290/image.naturalHeight);
      const w = Math.max(12,image.naturalWidth*scale), h = Math.max(12,image.naturalHeight*scale);
      await save({kind:'image', attachment, ...box(target,null,w,h)});
    } catch (e) { toast(errMsg(e), true); }
  }
  function choose(event) {
    const button = event.target.closest('button');
    if (!button) return;
    const {sbTool:tool, sbOpt:key, val, sbEmoji:emojiChar} = button.dataset;
    if (tool) {
      if (tool === active && !pop.hidden) pop.hidden = true;
      else select(tool);
    } else if (emojiChar) {
      recent = [emojiChar, ...recent.filter(x => x!==emojiChar)].slice(0,7);
      save({kind:'sticker',text:emojiChar,...box(center(),null,100,100)});
    } else if (key === 'page') {
      pop.querySelector('input').value = '';
      for (const b of pop.querySelectorAll('[data-sb-opt=page]')) b.setAttribute('aria-pressed',String(b===button));
      pop.querySelector('.sb-sticker-list').innerHTML = stickerList(recent,'',Number(val));
      pop.querySelector('.sb-sticker-list').scrollTop = 0;
    } else if (key && styles[active]) {
      const s = styles[active];
      if (key === 'arrow') [s.dash,s.head] = val.split('-');
      else if (Object.hasOwn(s,key)) s[key] = key === 'size' ? Number(val) : val;
      openPalette(key);
    }
  }

  function build(g) {
    const {mode, start, end, points} = g;
    const to = Math.hypot(start.x-end.x,start.y-end.y) < 5 ? null : end;
    const style = styles[mode];
    if (mode === 'pen') return drawObject(points,style);
    if (mode === 'arrow') {
      const b = to || {x:start.x > WIDTH-140 ? start.x-128 : start.x+128, y:start.y};
      return {kind:mode,...style, flipX:b.x<start.x,flipY:b.y<start.y,
        ...fit(Math.min(start.x,b.x)-6,Math.min(start.y,b.y)-6,
          Math.min(WIDTH,Math.abs(start.x-b.x)+12),Math.min(HEIGHT,Math.abs(start.y-b.y)+12))};
    }
    if (mode === 'shape') {
      const {surface,...shape} = style;
      return {kind:mode,...shape,...box(start,to,130,110),
        fill:surface === 'tint' ? tint(style.stroke) : surface === 'white' ? '#ffffff' : 'none'};
    }
    return {kind:mode,...style,...(mode === 'note' ? box(start,to,198,180) : box(start,to,280,90))};
  }
  function preview(g) {
    if (gesture !== g) return;
    g.frame = null;
    const o = build(g);
    Object.assign(g.ghost.style,{left:o.x+'px', top:o.y+'px', width:o.w+'px', height:o.h+'px'});
    g.ghost.innerHTML = objectContent(o);
  }
  function down(e) {
    if (!pop.hidden) pop.hidden = true;
    if (active === 'sticker') select();
    if (active === 'select' || e.button !== 0 || !e.isPrimary || gesture) return;
    if (!['pan','laser'].includes(active) && !canWrite()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    area.setPointerCapture(e.pointerId);
    const start = boardPoint(e);
    const ghost = document.createElement('div');
    ghost.className = 'sb-draft sb-draft-' + active;
    area.append(ghost);
    S.dragging = true;
    gesture = {mode:active, id:e.pointerId, start, end:start, points:[start],
      cx:e.clientX, cy:e.clientY, ghost, surface:area};
    move(e);
  }
  function move(e) {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    if (g.mode === 'pan') {
      wrap.scrollBy(g.cx-e.clientX,g.cy-e.clientY);
      g.cx=e.clientX;
      g.cy=e.clientY;
      return;
    }
    g.end = boardPoint(e);
    if (g.mode === 'laser') {
      g.ghost.style.left = g.end.x+'px';
      g.ghost.style.top = g.end.y+'px';
      return;
    }
    if (g.mode === 'pen') {
      const last = g.points[g.points.length-1];
      if (Math.hypot(g.end.x-last.x,g.end.y-last.y) >= 1.25) g.points.push(g.end);
      if (g.points.length > 300) g.points = g.points.filter((_,i) => i % 2 === 0);
    }
    if (g.frame == null) g.frame = requestAnimationFrame(() => preview(g));
  }
  function finish(e, cancelled = false) {
    const g = gesture;
    if (!g || (e && e.pointerId !== g.id)) return;
    if (!cancelled && e) move(e);
    gesture = null;
    S.dragging = false;
    if (g.frame != null) cancelAnimationFrame(g.frame);
    if (g.surface.hasPointerCapture(g.id)) g.surface.releasePointerCapture(g.id);
    g.ghost.remove();
    if (cancelled || g.mode === 'pan' || g.mode === 'laser') return;
    const obj = build(g);
    if (g.mode === 'note' || g.mode === 'text') {
      select();
      const board = S.board?.id;
      editText(obj, updated => {
        if (S.board?.id === board) save(updated);
      });
    } else save(obj, g.mode === 'pen');
  }
  function bind() {
    const next = document.querySelector('.sb-tools');
    if (next === root) return;
    if (gesture) finish(null,true);
    root = next;
    if (!root) return;
    area = document.querySelector('.layout-canvas');
    wrap = area.closest('.layout-canvas-wrap');
    pop = root.querySelector('.sb-t-pop');
    paint();
    root.onclick = choose;
    root.oninput = e => {
      if (e.target.type === 'search') {
        const list = pop.querySelector('.sb-sticker-list');
        list.innerHTML = stickerList(recent,e.target.value);
        list.scrollTop = 0;
        for (const b of pop.querySelectorAll('[data-sb-opt=page]')) b.setAttribute('aria-pressed',String(b.dataset.val==='-1'));
      }
    };
    root.querySelector('input[type=file]').onchange = e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) addImage(file);
    };
    const cancel = e => {
      if (e.key !== 'Escape') return;
      if (!pop.hidden) {
        pop.hidden = true;
        root.querySelector('[data-sb-tool][aria-pressed=true]')?.focus();
      } else select();
    };
    root.onkeydown = cancel;
    wrap.addEventListener('keydown',cancel);
    area.addEventListener('pointerdown',down,true);
    area.addEventListener('pointermove',move);
    area.addEventListener('pointerup',e => finish(e));
    area.addEventListener('pointercancel',e => finish(e,true));
    area.addEventListener('lostpointercapture',e => finish(e,true));
  }
  return { html, bind, get active() { return active; }, select, addImage };
}
