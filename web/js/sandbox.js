import { createCursors } from './canvas-cursors.js';
import { createPages } from './canvas-pages.js';
import { createTools, editText, objectContent } from './canvas-tools.js';
import { selectionBar } from './canvas-selection.js';
import { W, H, clamp, cleanObject, readObject, objectPayload } from './canvas-model.js';

const round = v => Math.round(v * 10) / 10;
const layer = p => Number.isFinite(p.position) ? p.position : 0;
const effects = { grayscale:'grayscale(1)', sepia:'sepia(1)', contrast:'contrast(1.6)', blur:'blur(3px)' };
function geometry(o) {
  return `left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px;transform:rotate(${o.rotation}deg)`;
}

// 예전 캔버스 글(그리기 개체가 아닌 글)까지 한 화면에 들어가려면 얼마나 줄여야 하는지 구해요.
export function legacyFit(posts) {
  let right = W, bottom = H;
  posts.forEach((p, i) => {
    const o = readObject(p);
    const x = o ? o.x + o.w : (p.x ?? 40 + i % 3 * 300) + 290;
    const y = o ? o.y + o.h : (p.y ?? 40 + Math.floor(i / 3) * 220) + 240;
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  });
  return Math.min(W / right, H / bottom);
}

export function previewObject(p) {
  const obj = readObject(p);
  if (!obj || ['text','note','image'].includes(obj.kind)) return '';
  return `<div class="sb-preview" style="aspect-ratio:${obj.w}/${obj.h}">${objectContent(obj)}</div>`;
}

export function createSandbox(ctx) {
  const { S, api, esc, toast, errMsg, canEdit, canWrite, isAdmin, isPublic, localChange,
    needLogin, loginNeededModal, scheduleRender, openPost, postCard } = ctx;
  const slug = S.slug;
  const selected = new Set();
  const undo = [], redo = [];
  let activePage, area, wrap, bound, observer, zoom = 1, fit = 1, busy = false, copied = [];
  const pages = createPages({ ...ctx, saveSettings, copyPost, objectHtml, clearObjects });
  const tools = createTools({ ...ctx, addObject, selectObject, renderObject, point,
    canWrite: () => canWrite() && !needLogin() });

  const current = () => S.slug === slug && S.board?.layout === 'canvas' && !disposed;
  let disposed = false;
  const writable = () => current() && canWrite() && !needLogin();
  const editable = p => p && writable() && canEdit(p);
  const objects = () => pages.visible([...S.posts.values()]).filter(p => readObject(p) && (!S.query || area?.querySelector('.sb-object[data-id="'+CSS.escape(p.id)+'"]'))).sort((a,b) => layer(a)-layer(b));
  const picked = () => [...selected].map(id => S.posts.get(id)).filter(p => readObject(p));
  const report = e => toast(errMsg(e), true);
  const cursors = createCursors({ S, api, randomHex:ctx.randomHex, point, pages, tools, writable });

  async function saveSettings(patch) {
    if (!isAdmin() || !current()) throw new Error('선생님만 설정할 수 있어요.');
    const row = await api.updateBoard(slug, S.adminKey, { settings: patch });
    if (current()) localChange({ type:'board', op:'UPSERT', row });
    return row;
  }

  // 같은 탭에서 동시에 쓴 값이 서로 덮이지 않도록 여러 개체는 차례로 저장해요.
  async function write(id, data) {
    if (!writable() || (id && !editable(S.posts.get(id)))) throw new Error('수정 권한을 확인해 주세요.');
    if (!data) {
      await api.deletePost(id, S.token, S.adminKey);
      if (current()) localChange({ type:'post', op:'DELETE', id });
      return null;
    }
    const row = id ? await api.updatePost(id, S.token, data, S.adminKey)
      : await api.createPost(slug, S.token, { ...data, author_name:S.name }, S.adminKey);
    if (current()) {
      localChange({ type:'post', op:'UPSERT', row });
      if (!isPublic(row) && !isAdmin()) toast('선생님이 확인한 뒤에 보여요.');
    }
    return row;
  }

  async function copyPost(p, sectionId) {
    const { title, body, color, x, y, attachment, position, pinned, lat, lng, place } = p;
    if (!isPublic(p)) throw new Error('공개된 게시물만 복제할 수 있어요.');
    return write(null, { title, body, color, x, y, attachment, position, pinned, lat, lng, place, section_id:sectionId || null });
  }

  function payload(row) {
    const { title, body, attachment, x, y, position, section_id } = row;
    return { title, body, attachment, x, y, position, section_id };
  }
  function safeDelete(p) {
    return ctx.isMine(p) && isPublic(p) && !p.comment_count && !ctx.commentsOf(p.id).length && !p.reactions?.count;
  }
  // 히스토리에는 개체의 표시 정보만 둡니다. 댓글이나 다른 사용자의 수정을 덮어쓰지 않아요.
  async function commit(changes) {
    if (!changes.length || busy || !writable()) return [];
    const records = [], rows = [], page = pages.id;
    busy = true;
    try {
      for (const {p, data} of changes) {
        if (!current()) break;
        const row = await write(p?.id, data);
        if (row) rows.push(row);
        if (data || safeDelete(p)) records.push({ id:(row || p).id, before:p ? payload(p) : null, after:row ? payload(row) : null });
      }
    } catch (e) { report(e); }
    finally {
      if (records.length) {
        undo.push({ page, records });
        if (undo.length > 40) undo.shift();
        redo.length = 0;
      }
      busy = false;
      if (current()) scheduleRender();
    }
    return rows;
  }

  function latest(stack) {
    return stack.findLastIndex(s => s.page === pages.id || (!s.page && pages.id === ctx.settings().canvasFirstPage));
  }

  async function replay(from, to) {
    const index = latest(from);
    const step = from[index];
    if (busy || !writable() || !step) return;
    const backwards = from === undo;
    const done = [];
    busy = true;
    try {
      for (const r of step.records) {
        const [expected, value] = backwards ? [r.after, r.before] : [r.before, r.after];
        const live = S.posts.get(r.id);
        if (expected && (!live || !editable(live) || !isPublic(live) ||
            live.body !== expected.body || live.x !== expected.x || live.y !== expected.y ||
            live.section_id !== expected.section_id || live.position !== expected.position ||
            (!value && !safeDelete(live)))) {
          throw new Error('내용이 바뀌었거나 반응이 있는 개체는 되돌릴 수 없어요.');
        }
        if (!expected && (live || (value.section_id && !S.sections.has(value.section_id)))) throw new Error('카드 상태가 바뀌었어요.');
      }
      for (const r of step.records) {
        const value = backwards ? r.before : r.after;
        const row = await write(S.posts.has(r.id) ? r.id : null, value);
        if (row && r.id !== row.id) {
          const old = r.id;
          for (const entry of [...undo,...redo]) for (const rec of entry.records) if (rec.id === old) rec.id = row.id;
        }
        done.push(r);
      }
    } catch (e) { report(e); }
    finally {
      from.splice(index,1);
      if (done.length) to.push({ page:step.page, records:done });
      busy = false;
      selected.clear();
      for (const r of done) if (S.posts.has(r.id)) selected.add(r.id);
      if (current()) scheduleRender();
    }
  }

  async function clearObjects(page) {
    if (!current() || !isAdmin() || busy) return;
    const items = pages.visible([...S.posts.values()], page.id).filter(p => readObject(p));
    if (!items.length) return toast('지울 개체가 없어요.');
    if (items.some(p => readObject(p).locked)) return toast('동결된 개체가 있어요. 먼저 동결을 풀어 주세요.');
    const message = items.every(safeDelete) ? '이 카드에서 실행 취소할 수 있어요.'
      : '다른 사람이 올린 개체와 댓글, 반응은 되돌릴 수 없어요.';
    if (!confirm(`‘${page.title}’의 개체 ${items.length}개를 모두 지울까요? 일반 게시물은 남아요.\n${message}`)) return;
    if (pages.id !== page.id) pages.go(page.id);
    await commit(items.map(p => ({p, data:null})));
    selectObject(null);
  }

  async function addObject(input) {
    if (!writable()) {
      if (needLogin()) loginNeededModal();
      return;
    }
    if (busy) return toast('저장 중이에요. 잠시 후 다시 시도해 주세요.');
    const [row] = await commit([{data:{ ...objectPayload(input), section_id:pages.id || null, position:layer(objects().at(-1) || {}) + 1 }}]);
    if (row) {
      selected.clear();
      if (input.kind !== 'draw') selected.add(row.id);
    }
    return row;
  }

  function renderObject(input, p = null, thumbnail = false) {
    const o = cleanObject(input);
    if (!o) return '';
    const attrs = p && !thumbnail ? `data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc((o.text || p.title || '개체').slice(0,80))}"` : '';
    const filter = o.effect ? effects[o.effect] : 'none';
    const crop = o.crop ? 'inset(' + o.crop.map(v => v+'%').join(' ') + ')' : 'none';
    const link = o.link && !thumbnail ? `<a class="sb-link" href="${esc(o.link)}" target="_blank" rel="noopener noreferrer" title="링크 열기" aria-label="링크 열기">↗</a>` : '';
    return `<div class="sb-object${o.locked ? ' sb-locked' : ''}" ${attrs} style="${geometry(o)}">
      <div class="sb-content" style="filter:${filter};clip-path:${crop}">${objectContent(o)}</div>${link}
      ${p && !thumbnail && !isPublic(p) ? '<span class="sb-pending">공개 전</span>' : ''}
    </div>`;
  }

  function objectHtml(p, i, thumbnail = false) {
    const obj = readObject(p);
    if (obj) return renderObject(obj, p, thumbnail);
    const x = p.x ?? 40 + i % 3 * 300, y = p.y ?? 40 + Math.floor(i/3)*220;
    const style = `left:${x}px;top:${y}px`;
    if (thumbnail) return `<div style="position:absolute;${style};background:white;border-radius:8px;padding:16px;width:270px;overflow:hidden">${esc((p.title || p.body || '글').slice(0,50))}</div>`;
    const card = postCard(p, style);
    return p.x == null || p.y == null ? card.replace('<article ', '<article data-auto="1" ') : card;
  }

  function html(posts) {
    if (activePage !== pages.id) {
      activePage = pages.id;
      selected.clear();
    }
    const items = pages.visible(posts).sort((a,b) => layer(a) - layer(b));
    const cards = items.map((p,i) => objectHtml(p,i)).join('');
    return pages.html([...posts].sort((a,b) => layer(a)-layer(b))) + `
      <div class="layout-canvas-wrap" data-scroll="canvas-${esc(activePage)}" tabindex="0" role="region" aria-label="샌드박스">
        <div class="layout-canvas" style="background:${esc(pages.background())}">${cards}</div>
      </div>
      <div class="sb-scale" aria-label="확대와 축소">
        <button data-sb-scale="out" aria-label="축소">−</button>
        <button data-sb-scale="fit" title="화면에 맞추기">100%</button>
        <button data-sb-scale="in" aria-label="확대">+</button>
      </div>
      ${canWrite() && needLogin() ? '<button class="btn sb-sign" data-act="login">로그인하고 참여</button>' : tools.html()}`;
  }

  function point(e) {
    const r = area.getBoundingClientRect();
    return { x:(e.clientX-r.left)*W/r.width, y:(e.clientY-r.top)*H/r.height };
  }
  function fitStage() {
    if (!area?.isConnected || !wrap.clientWidth) return;
    const previous = fit;
    fit = Math.min(wrap.clientWidth/W, wrap.clientHeight/H);
    area.style.zoom = fit * zoom;
    area.style.setProperty('--sb-unit', 1 / (fit * zoom) + 'px');
    if (previous !== fit && selected.size) showSelection();
    document.querySelector('[data-sb-scale=fit]').textContent = Math.round(zoom*100)+'%';
  }
  function changeZoom(factor) {
    const old = zoom;
    zoom = factor ? clamp(zoom * factor, 1, 6) : 1;
    const x = (wrap.scrollLeft+wrap.clientWidth/2)*zoom/old;
    const y = (wrap.scrollTop+wrap.clientHeight/2)*zoom/old;
    fitStage();
    wrap.scrollLeft = x-wrap.clientWidth/2;
    wrap.scrollTop = y-wrap.clientHeight/2;
    showSelection();
  }
  function bounds(items) {
    const x = Math.min(...items.map(o => o.x)), y = Math.min(...items.map(o => o.y));
    return { x, y, w:Math.max(...items.map(o => o.x+o.w))-x, h:Math.max(...items.map(o => o.y+o.h))-y };
  }
  function showSelection() {
    if (!area?.isConnected) return;
    area.querySelectorAll('.sb-selection-bar, .sb-frame').forEach(el => el.remove());
    area.querySelectorAll('.sb-object').forEach(el => el.classList.toggle('sb-selected', selected.has(el.dataset.id)));
    const rows = picked();
    if (!rows.length) return;
    const objs = rows.map(readObject), box = bounds(objs);
    const frame = document.createElement('div');
    frame.className = 'sb-frame';
    frame.style.cssText = geometry({ ...box, rotation:objs.length === 1 ? objs[0].rotation : 0 });
    if (!objs.some(o => o.locked) && rows.every(editable)) {
      for (const handle of ['nw','ne','se','sw', ...(rows.length === 1 ? ['rotate'] : [])]) {
        const el = document.createElement('span');
        el.dataset.handle = handle;
        el.title = handle === 'rotate' ? '회전' : '크기 조절';
        frame.append(el);
      }
    }
    area.append(frame);
    if (rows.every(editable)) area.append(selectionBar({ box, obj:{...objs[0],locked:objs.some(o => o.locked)}, count:rows.length, action }));
  }
  function selectObject(id, additive = false) {
    if (!additive) selected.clear();
    const o = readObject(S.posts.get(id));
    if (o) {
      const remove = selected.has(id);
      for (const p of objects()) {
        if (p.id === id || (o.group && readObject(p).group === o.group && editable(p))) {
          if (remove) selected.delete(p.id);
          else selected.add(p.id);
        }
      }
    }
    showSelection();
  }
  function change(p, patch) {
    const obj = { ...readObject(p), ...patch };
    const { x,y,body,title } = objectPayload(obj);
    return { p, data:{ x,y,body,title } };
  }
  async function paste(list) {
    if (!list.length) return toast('먼저 개체를 복사해 주세요.');
    const start = layer(objects().at(-1) || {});
    const groups = new Map();
    const rows = await commit(list.map((o,i) => {
      if (o.group && !groups.has(o.group)) groups.set(o.group, ctx.randomHex(8));
      const data = objectPayload({ ...o, group:groups.get(o.group), locked:false, x:o.x+20, y:o.y+20 });
      return { data:{ ...data, section_id:pages.id || null, position:start+i+1 } };
    }));
    selected.clear();
    rows.forEach(r => selected.add(r.id));
    showSelection();
  }

  async function action(cmd, patch) {
    try {
      const rows = picked(), first = rows[0];
      if (cmd === 'all') {
        objects().filter(editable).forEach(p => selected.add(p.id));
        return showSelection();
      }
      if (cmd === 'paste') return await paste(copied);
      if (!first) return;
      if (cmd === 'more-post') return openPost(first.id);
      if (!rows.every(editable)) return;
      const objs = rows.map(readObject);
      if (cmd === 'copy' || cmd === 'cut') {
        if (rows.some(p => !isPublic(p))) return toast('공개한 개체만 복사할 수 있어요.');
        copied = objs;
        if (cmd === 'copy') return toast('복사했어요.');
      }
      if (cmd !== 'lock' && objs.some(o => o.locked)) return toast('먼저 잠금을 해제해 주세요.');
      if (cmd === 'cut' || cmd === 'delete') {
        if (rows.some(p => !safeDelete(p)) && !confirm('댓글과 반응도 모두 삭제돼요. 이 작업은 되돌릴 수 없어요. 삭제할까요?')) return;
        await commit(rows.map(p => ({ p, data:null })));
        return selectObject(null);
      }
      if (cmd === 'duplicate') {
        if (rows.some(p => !isPublic(p))) return toast('공개한 개체만 복제할 수 있어요.');
        return await paste(objs);
      }
      if (cmd === 'edit') {
        if (!['note','text'].includes(objs[0].kind)) return openPost(first.id);
        return editText(objs[0], updated => {
          if (S.posts.get(first.id)?.body !== first.body) return toast('개체가 바뀌었어요. 다시 열어 주세요.');
          return commit([change(first, updated)]);
        });
      }
      if (['front','back','forward','backward'].includes(cmd)) {
        const stack = objects().filter(p => !selected.has(p.id));
        const up = ['front','forward'].includes(cmd);
        const values = rows.map(layer);
        let at = up ? stack.length : 0;
        if (cmd === 'forward') {
          const n = stack.findIndex(p => layer(p) > Math.max(...values));
          if (n >= 0) at = n+1;
        }
        if (cmd === 'backward') at = Math.max(0, stack.filter(p => layer(p) < Math.min(...values)).length-1);
        const left = at ? layer(stack[at-1]) : (stack[0] ? layer(stack[0]) : 0) - rows.length-1;
        const right = stack[at] ? layer(stack[at]) : left + rows.length + 1;
        return await commit(rows.sort((a,b) => layer(a)-layer(b)).map((p,i) =>
          ({ p, data:{ position:left+(right-left)*(i+1)/(rows.length+1) } })));
      }
      if (cmd === 'group') patch = { group:ctx.randomHex(8) };
      if (cmd === 'ungroup') patch = { group:null };
      if (cmd === 'lock') patch = { locked:!objs.some(o => o.locked) };
      if (patch) return await commit(rows.map(p => change(p,patch)));
    } catch (e) { report(e); }
  }

  function pointerDown(e) {
    if (busy || e.button !== 0 || tools.active !== 'select' || e.target.closest('.post, .sb-selection-bar, .sb-selection-pop, a, button, input')) return;
    const node = e.target.closest('.sb-object[data-id]');
    const handle = e.target.dataset.handle;
    if (!node && !handle && e.target !== area && !e.target.closest('.connectors')) return;
    if (node) {
      const id = node.dataset.id;
      if (!editable(S.posts.get(id))) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) return selectObject(id,true);
      if (!selected.has(id)) selectObject(id);
    } else if (!handle) selectObject(null);
    const rows = picked(), objs = rows.map(readObject);
    if (objs.some(o => o.locked) || !writable()) return;
    const origin = point(e);
    const box = rows.length && bounds(objs);
    const nodes = rows.map(p => area.querySelector('.sb-object[data-id="'+CSS.escape(p.id)+'"]'));
    let moved = false, next, marquee;
    const stage = area;
    function move(ev) {
      if (ev.pointerId !== e.pointerId) return;
      const pt = point(ev), dx = pt.x-origin.x, dy = pt.y-origin.y;
      if (!moved && Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 3) return;
      if (!moved) {
        moved = true;
        S.dragging = true;
        stage.setPointerCapture(e.pointerId);
        stage.querySelectorAll('.sb-frame,.sb-selection-bar').forEach(el => el.remove());
        if (!box) {
          marquee = document.createElement('div');
          marquee.className = 'sb-frame sb-marquee';
          stage.append(marquee);
        }
      }
      if (!box) {
        const rect = { x:Math.min(origin.x,pt.x), y:Math.min(origin.y,pt.y), w:Math.abs(dx), h:Math.abs(dy) };
        marquee.style.cssText = geometry({ ...rect, rotation:0 });
        selected.clear();
        objects().filter(editable).forEach(p => {
          const o = readObject(p);
          if (o.x < rect.x+rect.w && o.x+o.w > rect.x && o.y < rect.y+rect.h && o.y+o.h > rect.y) selected.add(p.id);
        });
        return;
      }
      next = objs.map((o,i) => {
        const v = { ...o };
        if (handle === 'rotate') {
          const angle = a => Math.atan2(a.y-o.y-o.h/2, a.x-o.x-o.w/2);
          v.rotation = Math.round(o.rotation + (angle(pt)-angle(origin))*180/Math.PI)%360;
        } else if (handle) {
          const west = handle.endsWith('w'), north = handle.startsWith('n');
          const sx = clamp(box.w+(west?-dx:dx), 8, west ? box.x+box.w : W-box.x)/box.w;
          const sy = clamp(box.h+(north?-dy:dy), 8, north ? box.y+box.h : H-box.y)/box.h;
          v.x = round(box.x+(west?box.w*(1-sx):0)+(o.x-box.x)*sx);
          v.y = round(box.y+(north?box.h*(1-sy):0)+(o.y-box.y)*sy);
          v.w = round(o.w*sx);
          v.h = round(o.h*sy);
        } else {
          v.x = round(o.x + clamp(dx,-box.x,W-box.w-box.x));
          v.y = round(o.y + clamp(dy,-box.y,H-box.h-box.y));
        }
        nodes[i].style.cssText = geometry(v);
        return v;
      });
    }
    function end(ev) {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      if (!moved) return;
      S.dragging = false;
      if (ev.type === 'pointercancel') return scheduleRender();
      if (!next) return showSelection();
      if (rows.some(p => S.posts.get(p.id)?.updated_at !== p.updated_at)) {
        toast('다른 사용자가 수정했어요. 다시 선택해 주세요.');
        return scheduleRender();
      }
      commit(rows.map((p,i) => change(p,next[i])));
    }
    const signal = bound.signal;
    window.addEventListener('pointermove',move,{signal});
    window.addEventListener('pointerup',end,{signal});
    window.addEventListener('pointercancel',end,{signal});
  }

  const editing = target => target.closest('input,textarea,select,[contenteditable=true],dialog,.sb-selection-pop,.sb-t-pop,.canvas-pages,.menu') ||
    document.querySelector('.modal-back,.slideshow,.lightbox,.qr-full,dialog[open],.menu:has(.board-options[open])');
  function keys(e) {
    if (!current() || e.defaultPrevented || e.isComposing || editing(e.target)) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (key === 'escape') { tools.select(); return selectObject(null); }
    if (!writable()) return;
    const cmd = ctrl ? ({a:'all',x:'cut',c:'copy',d:'duplicate',z:e.shiftKey?'redo':'undo',y:'redo'})[key] :
      ({'[':'backward',']':'forward',delete:'delete',backspace:'delete',f:e.shiftKey?'lock':null})[key];
    if (cmd) {
      e.preventDefault();
      if (cmd === 'undo') return replay(undo,redo);
      if (cmd === 'redo') return replay(redo,undo);
      return action(cmd);
    }
    if (ctrl || e.altKey) return;
    if (key === 'enter' && e.target.matches('.sb-object')) {
      e.preventDefault();
      selectObject(e.target.dataset.id);
      return action('edit');
    }
    const tool = ({v:'select',p:'pen',t:'text',n:'note',s:'shape',e:'sticker',h:'pan',l:'laser'})[key];
    if (tool) { e.preventDefault(); tools.select(tool); }
    if (selected.size && key.startsWith('arrow')) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      const rows = picked().filter(p => editable(p) && !readObject(p).locked);
      commit(rows.map(p => change(p,{ x:p.x+(key==='arrowleft'?-d:key==='arrowright'?d:0), y:p.y+(key==='arrowup'?-d:key==='arrowdown'?d:0) })));
    }
  }

  function unbind() {
    bound?.abort();
    observer?.disconnect();
  }
  function bind() {
    unbind();
    bound = new AbortController();
    const signal = bound.signal;
    wrap = document.querySelector('.layout-canvas-wrap');
    area = wrap.querySelector('.layout-canvas');
    fitStage();
    observer = new ResizeObserver(fitStage);
    observer.observe(wrap);
    pages.bind();
    cursors.bind(area,signal);
    if (document.querySelector('.sb-tools')) tools.bind();
    const visible = new Set(objects().filter(editable).map(p => p.id));
    selected.forEach(id => { if (!visible.has(id) || !area.querySelector('.sb-object[data-id="'+CSS.escape(id)+'"]')) selected.delete(id); });
    showSelection();
    const u = document.querySelector('[data-sb-history=undo]'), r = document.querySelector('[data-sb-history=redo]');
    if (u && r) {
      u.disabled = latest(undo) < 0 || !writable();
      r.disabled = latest(redo) < 0 || !writable();
      u.onclick = () => replay(undo,redo);
      r.onclick = () => replay(redo,undo);
    }
    document.querySelectorAll('[data-sb-scale]').forEach(b => {
      b.onclick = () => changeZoom(({in:1.25,out:.8,fit:0})[b.dataset.sbScale]);
    });
    area.addEventListener('pointerdown',pointerDown);
    area.ondblclick = e => {
      const el = e.target.closest('.sb-object');
      if (el && tools.active === 'select') { selectObject(el.dataset.id); action('edit'); }
    };
    area.addEventListener('click', e => {
      const el = e.target.closest('.sb-object');
      if (el && !e.target.closest('a') && !editable(S.posts.get(el.dataset.id))) openPost(el.dataset.id);
    });
    wrap.onwheel = e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      changeZoom(e.deltaY < 0 ? 1.15 : 1/1.15);
    };
    wrap.ondragover = e => { if (writable()) e.preventDefault(); };
    wrap.ondrop = e => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file && writable()) tools.addImage(file, point(e));
    };
    document.addEventListener('keydown',keys,{signal});
    document.addEventListener('paste',e => {
      if (!current() || editing(e.target) || !writable()) return;
      const file = e.clipboardData?.files[0];
      if (file?.type.startsWith('image/')) {
        e.preventDefault();
        tools.addImage(file);
      } else if (copied.length) {
        e.preventDefault();
        action('paste');
      }
    },{signal});
  }
  function slide(id) {
    const items = pages.visible([...S.posts.values()].filter(isPublic), id).sort((a,b) => layer(a)-layer(b));
    let content = items.map((p,i) => objectHtml(p,i)).join('');
    // 예전 캔버스 보드의 글은 화면보다 멀리 있을 수 있어요. 잘리지 않게 한 장에 맞춰 줄여요.
    const fitScale = legacyFit(items);
    if (fitScale < 1) content = `<div style="position:absolute;inset:0;transform:scale(${fitScale});transform-origin:0 0">${content}</div>`;
    return `<div class="sb-slide" inert style="background:${esc(pages.background(id))}">${content}</div>`;
  }
  return { html, bind, slide, pages, receiveCursor:cursors.receive, dispose() { disposed = true; unbind(); S.dragging = false; } };
}
