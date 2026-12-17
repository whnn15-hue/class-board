// 캔버스의 카드는 다른 레이아웃의 섹션과 같은 데이터예요.
const PAPERS = {
  plain: ['빈 페이지', '#f5f6f8'],
  white: ['흰색', '#ffffff'],
  cream: ['크림', '#fff2c8'],
  rose: ['분홍', '#ffdce8'],
  green: ['민트', '#d4f5e7'],
  blue: ['하늘', '#d8edfc'],
  purple: ['보라', '#ece1ff'],
  dark: ['칠판', '#264841'],
  dots: ['점선', 'radial-gradient(#bcbfc9 1.5px,transparent 1.6px) 0 0/20px 20px,#fafafa'],
  lines: ['줄 노트', 'repeating-linear-gradient(#fff 0 30px,#ccd8e8 30px 31px)'],
  grid: ['모눈', 'linear-gradient(#c8d7e2 1px, transparent 1px) 0 0/24px 24px,linear-gradient(90deg,#c8d7e2 1px,transparent 1px) 0 0/24px 24px,#fff'],
  sunset: ['노을', 'linear-gradient(120deg,#ffebbb,#ffa6c6,#b89ee7)'],
};
const validPaper = (key) => Object.hasOwn(PAPERS, key) ? key : 'plain';
const icon = (id) => `<svg class="ui-icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const published = (p) => p.approved && (!p.publish_at || Date.parse(p.publish_at) <= Date.now());

export function createPages(ctx) {
  const { S, api, isAdmin, settings, sortedSections, localChange, toast, esc, errMsg, render } = ctx;
  let clipboard, busy = false, observer, previews, reFocus = false;

  // 섹션이 없는 기존 보드는 저장 없이 첫 카드를 표시해요. 순서를 바꿔도
  // 미분류 글은 원래의 첫 카드에 남도록 해당 카드의 ID를 기억해요.
  function list() {
    return S.sections.size ? sortedSections() : [{ id: '', title: '카드 1', position: 1 }];
  }
  function home() {
    const key = settings().canvasFirstPage;
    return S.sections.has(key) ? key : list()[0].id;
  }
  function current() {
    const id = new URLSearchParams(location.hash.split('?')[1]).get('page');
    if (id === 'first') return home();
    return S.sections.has(id) ? id : list()[0].id;
  }
  function visible(posts, id = current()) {
    const first = home();
    return posts.filter(p => (S.sections.has(p.section_id) ? p.section_id : first) === id);
  }
  function paper(id) {
    return validPaper(settings().canvasPageBackgrounds?.[id || 'first']);
  }
  function background(id = current()) {
    return PAPERS[paper(id)][1];
  }
  function pageHash(id) {
    return `#/b/${S.slug}?page=${encodeURIComponent(id || 'first')}`;
  }
  function go(id, focus = false) {
    if (id && !S.sections.has(id)) return;
    reFocus = focus;
    history.replaceState(history.state, '', pageHash(id));
    render();
    const active = document.querySelector('.canvas-pages [aria-current=page]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function html(posts) {
    const first = home(), active = current(), pages = list();
    previews = new Map(pages.map(s => [s.id, []]));
    for (const p of posts) previews.get(previews.has(p.section_id) ? p.section_id : first).push(p);
    return `<nav class="canvas-pages" aria-label="캔버스 카드">
      ${isAdmin() ? `<button type="button" class="cpg-add" data-page-action="after" aria-label="카드 추가" title="카드 추가">${icon('plus')}</button>` : ''}
      <div class="cpg-list" data-scroll="canvas-pages">
        ${pages.map((s, i) => `<div class="cpg-item" data-page="${esc(s.id)}">
          <div class="cpg-preview" inert aria-hidden="true"><div class="cpg-sheet" style="background:${background(s.id)}"></div></div>
          <button type="button" class="cpg-select" data-page-action="go" draggable="${isAdmin() && pages.length > 1}" aria-label="${i + 1}번 카드, ${esc(s.title)}" title="${esc(s.title)}"${s.id === active ? ' aria-current="page"' : ''}>${String(i + 1).padStart(2, '0')}</button>
          <button type="button" class="cpg-more" data-page-action="menu" aria-label="${i + 1}번 카드 메뉴" aria-haspopup="dialog" title="카드 메뉴">${icon('dots')}</button>
        </div>`).join('')}
      </div></nav>`;
  }

  // 보이는 축소판만 그리고 실제 편집 대상 또는 미디어 플레이어가 되지 않게 해요.
  function preview(item) {
    const sheet = item.querySelector('.cpg-sheet');
    const fragment = document.createElement('template');
    fragment.innerHTML = (previews.get(item.dataset.page) || []).map((p, i) => ctx.objectHtml(p, i, true)).join('');
    fragment.content.querySelectorAll('iframe,video,audio,button,input,select,textarea').forEach(el => el.remove());
    fragment.content.querySelectorAll('[data-act],[data-id]').forEach(el => {
      el.removeAttribute('data-act');
      el.removeAttribute('data-id');
    });
    sheet.replaceChildren(fragment.content);
  }

  async function save(id, title, position) {
    const slug = S.slug;
    const row = await api.saveSection(slug, S.adminKey, id || null, title, position);
    if (slug !== S.slug || !row) throw new Error('카드를 다시 확인해 주세요.');
    localChange({ type: 'section', op: 'UPSERT', row });
    return row;
  }
  async function prepare() {
    let key = home();
    if (!key) key = (await save(null, '카드 1', 1)).id;
    if (settings().canvasFirstPage === key) return key;
    const colors = { ...settings().canvasPageBackgrounds };
    if (colors.first) {
      colors[key] = colors.first;
      delete colors.first;
    }
    await ctx.saveSettings({ canvasFirstPage: key, canvasPageBackgrounds: colors });
    return key;
  }
  async function recolor(id, key) {
    const colors = { ...settings().canvasPageBackgrounds };
    if (key === 'plain') delete colors[id || 'first'];
    else colors[id || 'first'] = validPaper(key);
    await ctx.saveSettings({ canvasPageBackgrounds: colors });
  }

  // 섹션 위치는 실수예요. 보통 이웃 둘 사이만 쓰고 반올림으로 같은 값이 된 경우에만 번호를 정리해요.
  async function positionAt(rows, index) {
    const a = rows[index - 1]?.position, b = rows[index]?.position;
    if (a == null) return (b ?? 1) - 1;
    if (b == null) return a + 1;
    const mid = (a + b) / 2;
    if (a < mid && mid < b) return mid;
    for (const [i, row] of rows.entries()) await save(row.id, row.title, i + 1);
    return index + 0.5;
  }
  async function move(id, to) {
    if (!id || to < 0 || to >= S.sections.size) return;
    await prepare();
    const row = S.sections.get(id);
    const rest = list().filter(s => s.id !== id);
    await save(id, row.title, await positionAt(rest, to));
    go(id, true);
  }
  function copyData(id) {
    return {
      board: S.board.id, title: list().find(s => s.id === id).title, color: paper(id),
      posts: visible([...S.posts.values()], id).filter(published).map(p => p.id),
    };
  }
  async function insert(id, before, copy) {
    const slug = S.slug;
    const first = await prepare();
    const rows = list();
    const index = rows.findIndex(s => s.id === (id || first));
    if (index < 0) throw new Error('카드를 찾을 수 없어요.');
    const pos = await positionAt(rows, index + (before ? 0 : 1));
    const title = copy ? copy.title.slice(0, 194) + ' 복사본' : '카드 ' + (rows.length + 1);
    const page = await save(null, title, pos);
    go(page.id);
    if (copy) {
      if (copy.color !== 'plain') await recolor(page.id, copy.color);
      let count = 0;
      for (const key of copy.posts) {
        if (slug !== S.slug) return;
        const p = S.posts.get(key);
        if (!p || !published(p)) continue;
        await ctx.copyPost(p, page.id);
        count++;
      }
      toast(`공개된 개체 ${count}개를 복제했어요.`);
    }
  }
  async function remove(page) {
    if (S.sections.size < 2) return;
    const { slug, adminKey, token } = S;
    const target = list().find(s => s.id !== page.id);
    if (!await ctx.confirmDialog(`‘${page.title}’ 카드를 삭제할까요?\n개체는 ‘${target.title}’ 카드로 옮겨요. 위치가 겹칠 수 있어요.\n삭제 중 다른 사람이 추가한 글은 사라질 수 있어요.\n삭제한 카드는 되돌릴 수 없어요.`)) return;
    // delete_section은 연결된 글과 댓글까지 지워요. 이동 확인을 마친 빈 섹션만 삭제해요.
    const snapshot = await api.getBoard(slug, token, adminKey);
    if (!snapshot?.board.is_admin || !snapshot.sections.some(s => s.id === target.id)) throw new Error('옮길 카드를 다시 확인해 주세요.');
    for (const p of snapshot.posts.filter(p => p.section_id === page.id)) {
      if (S.slug !== slug) return;
      const row = await api.updatePost(p.id, token, { section_id: target.id }, adminKey);
      if (row?.section_id !== target.id) throw new Error('개체를 옮길 수 없어 삭제를 멈췄어요.');
      if (S.slug === slug) localChange({ type: 'post', op: 'UPSERT', row });
    }
    const check = await api.getBoard(slug, token, adminKey);
    if (S.slug !== slug) return;
    if (!check?.board.is_admin || !check.sections.some(s => s.id === target.id) ||
        check.posts.some(p => p.section_id === page.id)) throw new Error('작업 중 카드가 바뀌어 삭제를 멈췄어요.');
    await api.deleteSection(slug, adminKey, page.id);
    if (S.slug !== slug) return;
    const wasFirst = home() === page.id;
    localChange({ type: 'section', op: 'DELETE', id: page.id });
    const colors = { ...settings().canvasPageBackgrounds };
    delete colors[page.id];
    go(target.id);
    await ctx.saveSettings({ canvasPageBackgrounds: colors, ...(wasFirst ? { canvasFirstPage: target.id } : {}) });
  }

  function popup(anchor, title, content) {
    const dialog = document.createElement('dialog');
    dialog.className = 'cpg-dialog';
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = content;
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('keydown', e => e.stopPropagation());
    dialog.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target === dialog || e.target.closest('[data-dismiss]')) dialog.close();
    });
    anchor.closest('.canvas-pages').append(dialog);
    dialog.showModal();
    const r = anchor.getBoundingClientRect();
    const inset = Math.min(22, (innerHeight - dialog.offsetHeight) / 2);
    const x = Math.max(8, Math.min(innerWidth - dialog.offsetWidth - 8, r.right - 1));
    const y = Math.max(inset, Math.min(innerHeight - dialog.offsetHeight - inset, r.bottom - dialog.offsetHeight));
    dialog.style.left = x + 'px';
    dialog.style.top = y + 'px';
    return dialog;
  }
  function rename(page, anchor) {
    const dialog = popup(anchor, '카드 이름 변경', `<form class="cpg-form">
      <label>카드 이름<input type="text" required maxlength="200" value="${esc(page.title)}"></label>
      <div><button type="button" data-dismiss>취소</button><button class="cpg-primary">저장</button></div></form>`);
    const field = dialog.querySelector('input');
    field.select();
    dialog.querySelector('form').onsubmit = e => {
      e.preventDefault();
      if (!field.value.trim()) return field.focus();
      dialog.close();
      run(async () => {
        const id = page.id || await prepare();
        await save(id, field.value.trim());
        go(id, true);
      });
    };
  }
  function choosePaper(page, anchor) {
    const dialog = popup(anchor, '카드 배경 변경', `<div class="cpg-paper">
      <header>카드 배경<button type="button" data-dismiss aria-label="닫기">${icon('close')}</button></header>
      <div>${Object.entries(PAPERS).map(([key, [name, bg]]) =>
        `<button type="button" data-paper="${key}" aria-pressed="${key === paper(page.id)}"><span style="background:${bg}"></span>${name}</button>`
      ).join('')}</div></div>`);
    dialog.querySelector('[aria-pressed=true]')?.focus();
    dialog.onclick = e => {
      const picked = e.target.closest('[data-paper]');
      if (!picked) return;
      dialog.close();
      run(() => recolor(page.id, picked.dataset.paper));
    };
  }
  async function share(page, anchor, external) {
    // 공개 링크에는 페이지와 체험 모드만 남기고 다른 매개변수는 포함하지 않아요.
    const base = new URL(ctx.boardUrl(false), location.href);
    const url = base.origin + base.pathname + (base.searchParams.has('demo') ? '?demo' : '') + pageHash(page.id);
    if (external && navigator.share) return navigator.share({ title: page.title, url });
    try {
      await navigator.clipboard.writeText(url);
      toast('이 카드의 링크를 복사했어요.');
    } catch {
      const dialog = popup(anchor, '카드 링크', `<div class="cpg-form">
        <label>카드 링크<input readonly value="${esc(url)}"></label>
        <div><button type="button" data-dismiss>닫기</button></div></div>`);
      dialog.querySelector('input').select();
    }
  }
  async function run(fn, admin = true) {
    if (busy || (admin && !isAdmin())) return;
    busy = true;
    const slug = S.slug;
    try {
      await fn();
    } catch (e) {
      if (S.slug === slug && e.name !== 'AbortError') {
        toast(errMsg(e), true);
        if (admin) await ctx.resync();
      }
    } finally {
      busy = false;
    }
  }
  function action(name, id, anchor) {
    const pages = list();
    const i = pages.findIndex(p => p.id === id);
    if (i < 0) return;
    const page = pages[i];
    if (name === 'go') return go(id, true);
    if (name === 'menu') return menu(page, i, pages.length, anchor);
    if (name === 'link' || name === 'share') return run(() => share(page, anchor, name === 'share'), false);
    if (!isAdmin()) return;
    switch (name) {
      case 'access': return ctx.shareModal();
      case 'clear': return run(() => ctx.clearObjects(page));
      case 'rename': return rename(page, anchor);
      case 'background': return choosePaper(page, anchor);
      case 'earlier': return run(() => move(id, i - 1));
      case 'later': return run(() => move(id, i + 1));
      case 'before':
      case 'after': return run(() => insert(id, name === 'before'));
      case 'duplicate': return run(() => insert(id, false, copyData(id)));
      case 'copy':
        clipboard = copyData(id);
        return toast('이 보드에서 카드를 붙여넣을 수 있어요.');
      case 'paste':
        if (clipboard?.board === S.board.id) return run(() => insert(id, false, clipboard));
        return toast('먼저 이 보드의 카드를 복사해 주세요.');
      case 'delete': return run(() => remove(page));
    }
  }
  function menu(page, index, count, anchor) {
    const button = (name, image, label, key = '', disabled = false) =>
      `<button type="button" data-option="${name}" ${disabled ? 'disabled' : ''}>${icon(image)}${label}${key ? `<kbd>Ctrl+${key}</kbd>` : ''}</button>`;
    const items = [];
    if (isAdmin()) {
      items.push(button('access', 'settings', '액세스 관리') + button('background', 'grid', '배경 변경') + button('rename', 'edit', '카드 이름 변경'));
      items.push(
        (index > 0 ? button('earlier', 'left', '앞으로 이동') : '') +
        (index < count - 1 ? button('later', 'right', '뒤로 이동') : '') +
        button('before', 'plus', '앞에 카드 추가') + button('after', 'plus', '뒤에 카드 추가')
      );
      items.push(button('duplicate', 'copy', '복제', 'D') + button('copy', 'copy', '카드 복사', 'C') +
        button('paste', 'archive', '카드 붙여넣기', 'V', clipboard?.board !== S.board.id) + button('clear', 'trash', '모든 개체 지우기'));
    }
    items.push(button('link', 'link', '이 카드의 링크 복사') + (navigator.share ? button('share', 'share', '다른 앱으로 공유하기') : ''));
    if (isAdmin()) items.push(button('delete', 'trash', '삭제', '', count < 2));
    const d = popup(anchor, page.title + ' 메뉴', `<div class="cpg-menu">${items.map(group => '<div>' + group + '</div>').join('')}</div>`);
    d.onclick = e => {
      const option = e.target.closest('[data-option]');
      if (!option) return;
      d.close();
      action(option.dataset.option, page.id, anchor);
    };
  }

  function bindDrag(rail, items) {
    let source, target;
    const clear = () => {
      target?.classList.remove('cpg-drop');
      source?.classList.remove('cpg-moving');
      source = target = null;
    };
    rail.ondragstart = e => {
      source = e.target.closest('.cpg-item');
      if (!source || !isAdmin()) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-class-board-page', source.dataset.page);
      source.classList.add('cpg-moving');
    };
    rail.ondragover = e => {
      if (!source) return;
      e.preventDefault();
      target?.classList.remove('cpg-drop');
      target = e.target.closest('.cpg-item');
      if (target && target !== source) target.classList.add('cpg-drop');
    };
    rail.ondrop = e => {
      if (!source) return;
      e.preventDefault();
      const id = source.dataset.page, index = items.indexOf(e.target.closest('.cpg-item'));
      if (index !== -1 && index !== items.indexOf(source)) run(() => move(id, index));
      clear();
    };
    rail.ondragend = clear;
  }

  function bind() {
    observer?.disconnect();
    const rail = document.querySelector('.canvas-pages');
    if (!rail) return;
    const items = [...rail.querySelectorAll('.cpg-item')];
    const active = rail.querySelector('[aria-current=page]');
    const strip = rail.querySelector('.cpg-list');
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !entry.target.isConnected) continue;
        observer.unobserve(entry.target);
        preview(entry.target);
      }
    }, { root: strip, rootMargin: '60px' });
    items.forEach(el => observer.observe(el));
    if (isAdmin() && items.length > 1) bindDrag(rail, items);
    if (reFocus) active?.focus({ preventScroll: true });
    reFocus = false;
    if (!strip.scrollTop && !strip.scrollLeft) {
      active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    rail.onclick = e => {
      const button = e.target.closest('[data-page-action]');
      if (!button) return;
      e.stopPropagation();
      action(button.dataset.pageAction, button.closest('.cpg-item')?.dataset.page ?? current(), button);
    };
    rail.oncontextmenu = e => {
      const item = e.target.closest('.cpg-item');
      if (!item) return;
      e.preventDefault();
      action('menu', item.dataset.page, item.querySelector('.cpg-more'));
    };
    rail.onkeydown = e => {
      const item = e.target.closest('.cpg-item');
      if (!item) return;
      const index = items.indexOf(item);
      const next = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[e.key];
      if (next != null) {
        e.preventDefault();
        e.stopPropagation();
        if (!items[next]) return;
        if (isAdmin() && e.altKey) run(() => move(item.dataset.page, next));
        else go(items[next].dataset.page, true);
      } else if (isAdmin() && (e.ctrlKey || e.metaKey)) {
        const name = { d: 'duplicate', c: 'copy', v: 'paste' }[e.key.toLowerCase()];
        if (!name) return;
        e.preventDefault();
        e.stopPropagation();
        action(name, item.dataset.page, item);
      }
    };
  }

  return { html, bind, list, background, get id() { return current(); }, visible, go };
}
