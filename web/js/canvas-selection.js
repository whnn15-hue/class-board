// 선택한 개체의 도구 모음. 저장과 실행 취소는 캔버스의 action에서 처리해요.
const paths = {
  crop: 'M6 3v15h15M3 6h15v15',
  link: 'M9 7H7a5 5 0 0 0 0 10h2 M15 7h2a5 5 0 0 1 0 10h-2 M8 12h8',
  effect: 'M8 18q2 0 2-5V9q0-3 3-3M7 10h6m0 2 4 5m-4 0 4-5M8 2h8q6 0 6 6v8q0 6-6 6H8q-6 0-6-6V8q0-6 6-6Z',
  remove: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  more: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12h.4m4.4 0h.4m4.4 0h.4',
  forward: 'M3 3h12v12H3zM19 9h2v12H9v-2',
  backward: 'M9 9h12v12H9zM5 15H3V3h12v2',
  copy: 'M8 7h12v14H8zM4 17V3h12',
  cut: 'M6 13a3 3 0 1 1 0 6 3 3 0 1 1 0-6m12 0a3 3 0 1 1 0 6 3 3 0 1 1 0-6M8 14 19 3M5 3l11 11',
  paste: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6m-6 4h4',
  duplicate: 'M6 4h15v14H6zM3 8v13h14M11 11h5m-2.5-2.5v5',
  all: 'M3 6V3h3m4 0h4m4 0h3v3m0 4v4m0 4v3h-3m-4 0h-4m-4 0H3v-3m0-4v-4m5-2h8v8H8z',
  group: 'M2 3h13v13H2zM9 9h13v12H9z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  unlock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0m-4 7v3',
  edit: 'M3 21l2-6L17 3q1-1 3 1t1 3L9 19zM14 6l4 4',
  style: 'M3 19 11 4h2l8 15M6 14h12M4 22h16',
  details: 'M14 3h7v7m0-7L10 14M9 5H4v15h15v-5',
};

function node(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(text, fn, icon, key) {
  const b = node('button');
  b.type = 'button';
  b.title = text;
  if (icon) {
    // 경로와 그림 이름은 이 파일 안의 상수만 사용합니다.
    b.innerHTML = `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[icon]}"/></svg>`;
  }
  b.append(node('span', text));
  if (key) b.append(node('kbd', key));
  b.onclick = fn;
  return b;
}

const clamp = (n, min, max) => Math.max(min, Math.min(max, Number(n) || 0));
const http = value => {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
};

function linkForm(obj, save) {
  const form = node('form');
  const field = node('input');
  field.type = 'url';
  field.placeholder = 'https://';
  field.maxLength = 1000;
  field.setAttribute('aria-label', '링크 주소');
  field.value = http(obj.link);
  const apply = node('button', '적용');
  apply.type = 'submit';
  form.append(node('strong', '링크 추가'), field);
  if (field.value) {
    const open = node('a', '새 탭에서 열기 ↗');
    open.href = field.value;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    form.append(open, button('링크 제거', () => save({ link: '' })));
  }
  form.append(apply);
  field.oninput = () => field.setCustomValidity('');
  form.onsubmit = e => {
    e.preventDefault();
    const link = http(field.value);
    if (!link || link.length > field.maxLength) {
      field.setCustomValidity('http 또는 https로 시작하는 주소를 넣어 주세요.');
      field.reportValidity();
    } else save({ link });
  };
  return form;
}

const effects = {
  none: ['원본', 'none'], grayscale: ['흑백', 'grayscale(1)'], sepia: ['세피아', 'sepia(1)'],
  contrast: ['대비', 'contrast(1.6)'], blur: ['흐리게', 'blur(3px)'],
};

function imageForm(obj, cropMode, save) {
  const panel = node('div');
  const preview = node('div');
  preview.className = 'sb-crop-preview';
  const img = node('img');
  const url = obj.attachment?.thumb || obj.attachment?.url;
  img.alt = '사진 미리 보기';
  img.referrerPolicy = 'no-referrer';
  if (http(url) || /^data:image\/(png|jpeg|webp|gif);base64,/i.test(url)) img.src = url;
  preview.append(img);
  panel.append(node('strong', cropMode ? '자르기' : '특수 효과'), preview);
  const crop = [0, 1, 2, 3].map(i => Math.round(clamp(obj.crop?.[i], 0, 45)));
  const effect = Object.hasOwn(effects, obj.effect) ? obj.effect : 'none';
  const redraw = () => {
    img.style.clipPath = 'inset(' + crop.map(n => n + '%').join(' ') + ')';
  };
  redraw();
  img.style.filter = effects[effect][1];
  if (cropMode) {
    const controls = ['위', '오른쪽', '아래', '왼쪽'].map((name, i) => {
      const input = node('input');
      const output = node('output');
      input.type = 'range';
      input.max = 45;
      input.value = crop[i];
      input.oninput = () => {
        crop[i] = input.valueAsNumber;
        output.textContent = crop[i] + '%';
        redraw();
      };
      input.oninput();
      const label = node('label', name);
      label.append(input, output);
      panel.append(label);
      return input;
    });
    panel.append(button('초기화', () => controls.forEach(c => { c.value = 0; c.oninput(); })));
    panel.append(button('적용', () => save({ crop })));
  } else {
    const select = node('select');
    select.setAttribute('aria-label', '효과');
    for (const [key, [name]] of Object.entries(effects)) select.add(new Option(name, key));
    select.value = effect;
    select.onchange = () => { img.style.filter = effects[select.value][1]; };
    panel.append(select, button('적용', () => save({ effect: select.value })));
  }
  return panel;
}

function styleForm(obj, save) {
  const panel = node('div');
  panel.append(node('strong', '스타일'));
  const patch = {};
  const text = ['note', 'text'].includes(obj.kind);
  const field = (key, title, input, getValue) => {
    const label = node('label', title);
    input.oninput = () => { patch[key] = getValue(input); };
    label.append(input);
    panel.append(label);
  };
  for (const key of ['stroke', 'fill']) {
    if (key === 'fill' && !['note', 'shape'].includes(obj.kind)) continue;
    const input = node('input');
    input.type = 'color';
    input.value = /^#[a-f0-9]{6}$/i.test(obj[key]) ? obj[key] : key === 'fill' ? '#ffffaa' : '#242424';
    field(key, key === 'fill' ? '채우기' : text ? '글자 색' : '선 색', input, e => e.value);
  }
  const size = node('input');
  size.type = 'range';
  size.min = text ? 10 : 1;
  size.max = text ? 96 : 30;
  size.value = clamp(obj.size || (text ? 22 : 3), +size.min, +size.max);
  field('size', text ? '글자 크기' : '선 굵기', size, e => e.valueAsNumber);
  if (text) {
    const bold = node('input');
    bold.type = 'checkbox';
    bold.checked = !!obj.bold;
    field('bold', '굵게', bold, e => e.checked);
    const align = node('select');
    ['왼쪽', '가운데', '오른쪽'].forEach((t, i) => align.add(new Option(t, ['left', 'center', 'right'][i])));
    align.value = obj.align || 'left';
    field('align', '정렬', align, e => e.value);
  }
  panel.append(button('적용', () => save(patch)));
  return panel;
}

// 확대된 캔버스에서도 팝업은 화면 기준 좌표를 써서 가장자리에서 잘리지 않도록 해요.
function placePopup(pop, anchor, menu) {
  const rect = anchor.getBoundingClientRect();
  const scale = pop.getBoundingClientRect().width / pop.offsetWidth || 1;
  pop.style.maxHeight = (innerHeight - 16) / scale + 'px';
  pop.style.maxWidth = (innerWidth - 16) / scale + 'px';
  const { width, height } = pop.getBoundingClientRect();
  const x = menu ? rect.right - 10 : rect.left - (width - rect.width) / 2;
  const y = menu ? rect.top + 12 : rect.bottom + 6;
  pop.style.left = clamp(x, 8, innerWidth - width - 8) / scale + 'px';
  pop.style.top = clamp(y, 8, innerHeight - height - 8) / scale + 'px';
}

export function selectionBar({ box, obj, count, action }) {
  const bar = node('div');
  bar.className = 'sb-selection-bar';
  bar.role = 'group';
  bar.setAttribute('aria-label', '선택한 개체 편집');
  const pop = node('div');
  pop.className = 'sb-selection-pop';
  pop.popover = 'auto';
  pop.role = 'dialog';
  bar.append(pop);
  const run = (cmd, data) => {
    if (pop.matches(':popover-open')) pop.hidePopover();
    action(cmd, data);
  };
  const save = patch => { if (Object.keys(patch).length) run('patch', patch); else pop.hidePopover(); };
  const open = (anchor, content, name, menu = false) => {
    pop.setAttribute('aria-label', name);
    pop.replaceChildren(content);
    if (!pop.matches(':popover-open')) pop.showPopover();
    placePopup(pop, anchor, menu);
    pop.querySelector('input, select, button')?.focus({ preventScroll: true });
  };
  const single = count === 1;
  const image = single && obj.kind === 'image';
  const text = single && ['text', 'note'].includes(obj.kind);
  const mutable = !obj.locked;
  const quick = (icon, name, fn) => {
    const b = button(name, fn, icon);
    b.className = 'sb-quick';
    b.title = name;
    b.setAttribute('aria-label', name);
    bar.append(b);
    return b;
  };
  if (mutable && single) {
    if (image) quick('crop', '자르기', e => open(e.currentTarget, imageForm(obj, true, save), '자르기'));
    if (text) quick('edit', '편집', () => run('edit'));
    if (text || ['draw', 'arrow', 'shape'].includes(obj.kind)) {
      quick('style', '스타일', e => open(e.currentTarget, styleForm(obj, save), '스타일'));
    }
    quick('link', obj.link ? '링크 편집' : '링크 추가', e => open(e.currentTarget, linkForm(obj, save), '링크 추가'));
    if (image) quick('effect', '특수 효과 추가', e => open(e.currentTarget, imageForm(obj, false, save), '특수 효과'));
  }
  if (!single && mutable) quick('group', obj.group ? '그룹 해제' : '그룹으로 묶기', () => run(obj.group ? 'ungroup' : 'group'));
  if (mutable) quick('remove', '삭제', () => run('delete'));
  else quick('unlock', '동결 해제', () => run('lock'));

  const more = quick('more', '추가 옵션', () => {
    const list = node('div');
    list.className = 'sb-selection-list';
    const item = (icon, title, cmd, key) => list.append(button(title, () => run(cmd), icon, key));
    if (mutable) {
      item('forward', '앞으로 보내기', 'forward', ']');
      item('backward', '뒤로 보내기', 'backward', '[');
      list.append(node('hr'));
      if (image) list.append(button('자르기', () => open(more, imageForm(obj, true, save), '자르기'), 'crop'));
      if (single) list.append(button(obj.link ? '링크 편집' : '링크 추가', () => open(more, linkForm(obj, save), '링크 추가'), 'link'));
      if (image) list.append(button('특수 효과 추가', () => open(more, imageForm(obj, false, save), '특수 효과'), 'effect'));
      if (single) list.append(node('hr'));
      item('cut', '잘라내기', 'cut', 'Ctrl+X');
    }
    item('copy', '복사', 'copy', 'Ctrl+C');
    item('paste', '붙여넣기', 'paste', 'Ctrl+V');
    item('duplicate', '복제', 'duplicate', 'Ctrl+D');
    list.append(node('hr'));
    item('all', '모두 선택', 'all', 'Ctrl+A');
    if (single) item('details', '글 크게 보기', 'more-post');
    else if (mutable) item('group', obj.group ? '그룹 해제' : '그룹으로 묶기', obj.group ? 'ungroup' : 'group');
    list.append(node('hr'));
    item(obj.locked ? 'unlock' : 'lock', obj.locked ? '동결 해제' : '동결', 'lock', '⇧F');
    if (mutable) item('remove', '삭제', 'delete', '⌫');
    open(more, list, '추가 옵션', true);
  });
  bar.onpointerdown = e => e.stopPropagation();
  bar.onclick = e => e.stopPropagation();
  bar.onkeydown = e => e.stopPropagation();
  requestAnimationFrame(() => {
    if (!bar.isConnected) return;
    const area = bar.closest('.layout-canvas');
    const wrap = bar.closest('.layout-canvas-wrap') || area;
    if (!area) return;
    const bounds = area.getBoundingClientRect();
    const view = wrap.getBoundingClientRect();
    const scale = bounds.width / area.offsetWidth || 1;
    bar.style.zoom = 1 / scale;
    const width = Math.min(bounds.right, view.right, innerWidth) - Math.max(bounds.left, view.left, 0);
    bar.style.maxWidth = Math.max(40, width - 8) + 'px';
    const x = bounds.left + (box.x + box.w / 2) * scale - bar.offsetWidth / 2;
    const top = bounds.top + box.y * scale - bar.offsetHeight - 5;
    const left = Math.max(0, view.left, bounds.left) + 4;
    const minY = Math.max(0, view.top, bounds.top) + 4;
    const y = top < minY ? bounds.top + (box.y + box.h) * scale + 5 : top;
    bar.style.left = clamp(x, left, left + width - bar.offsetWidth - 8) - bounds.left + 'px';
    bar.style.top = clamp(y, minY, Math.min(view.bottom, bounds.bottom, innerHeight) - bar.offsetHeight - 4) - bounds.top + 'px';
    bar.style.visibility = 'visible';
  });
  return bar;
}
