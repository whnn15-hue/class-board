// 커서는 저장하거나 게시물로 만들지 않아요. 이름 대신 탭마다 다른 색을 사용해요.
import { W, H } from './canvas-model.js';

export function createCursors({ S, api, randomHex, point, pages, tools, writable }) {
  const slug = S.slug, peer = randomHex(6);
  const marks = new Map();
  let stage, channel, last = -Infinity;
  const enabled = () => S.slug === slug && S.board?.settings?.canvasCursors === true;
  function remove(id) {
    const mark = marks.get(id);
    if (!mark) return;
    clearTimeout(mark.timer);
    mark.el.remove();
    marks.delete(id);
  }
  function receive(ev) {
    if (!enabled() || !stage?.isConnected || ev?.type !== 'canvas-cursor' || ev.page !== pages.id ||
        typeof ev.peer !== 'string' || !/^[a-f0-9]{12}$/.test(ev.peer) || ev.peer === peer) return;
    if (ev.leave) return remove(ev.peer);
    if (![ev.x,ev.y].every(Number.isFinite) || ev.x < 0 || ev.y < 0 || ev.x > W || ev.y > H) return;
    if (!marks.has(ev.peer)) {
      if (marks.size >= 50) return;
      const el = document.createElement('span');
      el.setAttribute('aria-hidden','true');
      el.style.color = 'hsl('+parseInt(ev.peer.slice(0,4),16)%360+' 75% 41%)';
      marks.set(ev.peer, { el });
      stage.append(el);
    }
    const mark = marks.get(ev.peer);
    mark.el.className = 'sb-cursor' + (ev.laser === true ? ' is-laser' : '');
    mark.el.style.left = ev.x+'px';
    mark.el.style.top = ev.y+'px';
    clearTimeout(mark.timer);
    mark.timer = setTimeout(() => remove(ev.peer), ev.laser ? 900 : 3200);
  }
  function send(e) {
    if (!enabled() || !writable() || !e.isPrimary) return;
    const leave = e.type === 'pointerleave' || e.type === 'pointercancel';
    const now = performance.now();
    if (!leave && e.type === 'pointermove' && now - last < 100) return;
    last = now;
    const { x,y } = point(e);
    const laser = tools.active === 'laser' && !!(e.buttons & 1);
    const ev = { type:'canvas-cursor', peer, page:pages.id, leave, laser, x:Math.round(x), y:Math.round(y) };
    if (api.mode === 'demo') channel?.postMessage(ev);
    else if (S.live) api.broadcastCursor(slug,ev);
  }
  function bind(area, signal) {
    if (!enabled()) return;
    stage = area;
    if (api.mode === 'demo' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('cb-demo-pointer-'+slug);
      channel.onmessage = e => receive(e.data);
    }
    for (const type of ['pointermove','pointerdown','pointerup','pointerleave','pointercancel']) {
      stage.addEventListener(type, send, {capture:true, signal});
    }
    signal.addEventListener('abort', () => {
      channel?.close();
      marks.forEach((_, id) => remove(id));
      stage = null;
    }, { once:true });
  }
  return { bind, receive };
}
