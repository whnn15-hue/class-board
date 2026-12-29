// 이 브라우저에서만 보이는 정리 정보입니다. 보드 접근 키와 서버 데이터는 저장하지 않습니다.
function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

const bookmarkKey = (mode) => 'cb-bookmarks-' + mode;
export function isBookmarked(slug, mode) {
  return read(bookmarkKey(mode), []).includes(slug);
}

export function toggleBookmark(slug, mode) {
  const key = bookmarkKey(mode);
  const set = new Set(read(key, []));
  if (set.has(slug)) set.delete(slug);
  else set.add(slug);
  localStorage.setItem(key, JSON.stringify([...set]));
  return set.has(slug);
}

// 홈의 화면마다 주소를 둬서 새로 고침, 뒤로 가기, 링크 공유가 되게 해요.
// 목록 화면(최근, 내가 만든 …)과 따로 있는 화면(갤러리, 배우기 …) 이름이에요. 폴더는 #/folder/<id>로 가요.
const listViews = ['recent', 'mine', 'trash', 'stars'];
const pageViews = ['gallery', 'learn', 'create', 'teacher', 'import'];
export function homeView(path) {
  const m = /^\/(?:folder\/([\w-]{1,40})|([a-z]+))?\/?$/.exec(path || '/');
  if (m?.[1]) return m[1];
  return listViews.includes(m?.[2]) || pageViews.includes(m?.[2]) ? m[2] : 'recent';
}
export function homeHash(view) {
  if (!view || view === 'recent') return '#/';
  return listViews.includes(view) || pageViews.includes(view) ? '#/' + view : '#/folder/' + view;
}

// 같은 정렬을 다시 누르면 방향을 뒤집어요. 이름은 가나다순, 날짜는 최신순이 기본이에요.
export function sortBoards(list, sort, reversed, date) {
  const order = sort === 'name'
    ? (a, b) => a.title.localeCompare(b.title, 'ko', {numeric: true})
    : (a, b) => date(b) - date(a);
  return list.sort((a, b) => reversed ? order(b, a) : order(a, b));
}

// 제목과 작성자는 이 기기에서 바로 찾고, 글 내용은 서버가 찾아 준 보드 주소(hits)로 더해요.
export function matchesSearch(board, query, hits) {
  if (!query) return true;
  const has = (text) => typeof text === 'string' && text.toLocaleLowerCase().includes(query);
  return has(board.title) || has(board.author) || !!hits?.has(board.slug);
}

// 목록에서 쓰는 폴더는 안쪽의 작은 표식으로 구분해요.
const folderOutline = '<path d="M2.5 17.5v-12a1 1 0 0 1 1-1H9l2 2h9.5a1 1 0 0 1 1 1v10.8a1.7 1.7 0 0 1-1.7 1.7H4.5a2 2 0 0 1-2-2Z"/>';
const libraryIcons = {
  mine: '<path d="m3 7 4-4 14 14-4 4L3 7Zm4 4 2-2m3 7 2-2"/><path fill="var(--tab-bg,white)" d="M3 21l1-5L17 3a1 1 0 0 1 1.5 0L21 5.5a1 1 0 0 1 0 1.5L8 20l-5 1ZM15 5l4 4M4 16l4 4"/>',
  favorites: folderOutline + '<path fill="currentColor" stroke="none" d="M12 17.8 8.1 14a2.6 2.6 0 0 1 3.9-3.45A2.6 2.6 0 0 1 15.9 14Z"/>',
  incoming: folderOutline + '<path d="M12 9v7m-3-3 3 3 3-3"/>',
  newFolder: '<path d="M11 20H4a1.5 1.5 0 0 1-1.5-1.5v-13a1 1 0 0 1 1-1H9l2 2h8.5a1 1 0 0 1 1 1V11M3 9h17"/><circle cx="17.5" cy="17.5" r="5"/><path d="M17.5 15v5M15 17.5h5"/>',
  newSpace: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8m-4-4v8"/>',
};
const icon = (name) => libraryIcons[name]
  ? `<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24">${libraryIcons[name]}</svg>`
  : `<svg class="ui-icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const tab = (id, label, glyph) => `<button type="button" data-home="${id}">${icon(glyph)}${label}</button>`;

export function dashboardPanels({ name, avatar, email, signedIn, drive, layouts, esc, owner }) {
  return `
    <div popover class="library-menu" id="work-menu"></div>
    <div popover class="library-menu" id="profile-menu">
      <div class="profile-heading">
        ${avatar}
        ${signedIn ? '<button data-act="user-menu">내 프로필 · 로그아웃</button>' : ''}
      </div>
      <strong>${name || '우리 보드'}</strong>
      <small>${email || '이 브라우저의 개인 공간'}</small>
      <button data-library="space">새 업무공간 만들기</button>
      ${tab('teacher', owner ? '보드 관리' : '설정 · 선생님 코드', 'settings')}
      ${drive ? '<button data-act="drive-list">' + icon('folder') + 'Drive</button>' : ''}
      ${tab('learn', '도움말', 'chat')}
      <a href="privacy.html">${icon('link')}개인정보 처리방침</a>
    </div>
    <div class="home-lessons">
      <h1>배우기</h1>
      <div class="lesson-hero">
        <div id="lesson-screen"></div>
        <div class="lesson-list">
          <h2>우리 보드 기본 사항</h2>
          ${['시작하기', '보드 맞춤 설정하기', '다양한 콘텐츠 게시하기', '게시물 정리하기', '공유하기', '슬라이드쇼 발표하기'].map((text,i) => `<button data-lesson="${i}">${icon('play')}${text}</button>`).join('')}
        </div>
      </div>
      <h2>사용 사례</h2>
      <div class="lesson-cards">
        ${Object.entries(layouts).map(([key,v]) => `<button data-act="new-board" data-layout="${key}"><img src="assets/board.svg" alt="">${esc(v.name)}<small>${esc(v.desc)}</small></button>`).join('')}
      </div>
    </div>`;
}

// '최근'은 이 기기의 열람 순서, '내가 만든'은 서버에서 마지막으로 수정한 순서예요.
export function boardModifiedAt(board) {
  return Date.parse(board.updated_at) || Date.parse(board.created_at) || board.at || 0;
}

export function boardAge(at, now = Date.now()) {
  const seconds = (now - at) / 1000;
  if (seconds < 60) return '방금';
  if (seconds < 3600) return Math.floor(seconds / 60) + '분';
  if (seconds < 86400) return Math.floor(seconds / 3600) + '시간';
  const days = Math.floor(seconds / 86400);
  if (days === 1) return '하루';
  if (days < 30) return days + '일';
  if (days < 365) return Math.floor(days / 30) + '개월';
  return Math.floor(days / 365) + '년';
}

// 서버가 표지를 보내지 않는 경우 이미 열어 본 보드의 표지를 유지해요.
export function mergeTeacherBoards(recent, managed) {
  const bySlug = new Map(recent.map(board => [board.slug, board]));
  for (const board of managed) {
    const prev = bySlug.get(board.slug);
    bySlug.set(board.slug, {
      ...prev, ...board, admin: true,
      at: board.at || prev?.at || boardModifiedAt(board),
      coverImage: board.coverImage || board.backgroundImage || prev?.coverImage,
    });
  }
  return [...bySlug.values()];
}

export function mountDashboard(root, {boards, mode, esc, modal, toast, copyText, randomHex, recentBoardHtml, initialView = 'recent', searchContent}) {
  const dateFormat = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'medium', timeStyle: 'short'});
  const find = (sel) => root.querySelector(sel);
  const all = (sel) => [...root.querySelectorAll(sel)];
  const key = 'cb-library-' + mode;
  const lib = read(key, { spaces: [], folders: [], active: '', items: {} });
  const initialSpace = lib.active;
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(lib)); }
    catch { toast('브라우저에 저장할 공간이 부족해요.', true); }
  };
  const meta = (slug) => lib.items['b-' + slug] ??= {space: '', folders: []};
  const cards = new Map();
  function drawCards() {
    const list = find('.recent-view .board-list');
    cards.forEach(card => card.remove());
    cards.clear();
    list.insertAdjacentHTML('beforeend', boards.map(recentBoardHtml).join(''));
    for (const card of all('.recent-board')) cards.set(card.dataset.slug, card);
  }
  drawCards();
  const search = find('.library-search input');
  let view = 'recent';
  let sort = 'date';
  let reversed = false;
  // 글 내용 검색 결과: 검색어마다 서버가 알려 준 보드 주소 모음이에요.
  const contentHits = new Map();
  let searchTimer = 0;
  const labels = {recent: '최근', mine: '내가 만든', trash: '휴지통', stars: '즐겨찾기'};
  const spaceName = () => lib.spaces.find(s => s.id === lib.active)?.name || '개인';
  const folders = () => lib.folders.filter(f => f.space === lib.active);

  // 새 업무공간에서 처음 방문한 보드만 그곳에 더합니다.
  if (lib.active) {
    for (const b of boards) if (!Object.hasOwn(lib.items, 'b-' + b.slug)) meta(b.slug).space = lib.active;
  }
  boards.forEach(b => meta(b.slug));
  save();

  function updateTabs() {
    find('#workspace-name').textContent = spaceName();
    find('#work-menu').innerHTML = [{id:'', name:'개인'}, ...lib.spaces].map(s =>
      `<button data-space="${esc(s.id)}">${icon('smile')}${esc(s.name)}${lib.active === s.id ? icon('check') : ''}</button>`
    ).join('') + '<button data-library="space">' + icon('newSpace') + '새 업무공간 만들기</button>';
    find('#library-tabs').innerHTML = `
      ${tab('recent', labels.recent, 'clock')}
      ${tab('mine', labels.mine, 'mine')}
      ${tab('trash', labels.trash, 'trash')}
      <div class="side-caption">북마크</div>
      ${tab('stars', labels.stars, 'favorites')}
      ${tab('import', '가져오기', 'incoming')}
      <div class="library-folders">${folders().map(f => tab(esc(f.id), esc(f.name), 'folder')).join('')}</div>
      <button class="new-folder" data-library="folder">${icon('newFolder')}새 폴더</button>`;
  }

  function updateActiveTab() {
    const active = find('#home-import').checked ? 'import' : find('#home-recent').checked ? view : '';
    all('#library-tabs [data-home]').forEach(b => b.setAttribute('aria-current', String(b.dataset.home === active)));
    const folderTabs = find('.library-folders');
    if (folderTabs.scrollWidth > folderTabs.clientWidth) {
      folderTabs.querySelector('[aria-current=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
  }

  function updateList() {
    const typed = search.value.trim();
    const query = typed.toLocaleLowerCase();
    const folder = folders().find(f => f.id === view);
    const list = find('.recent-view .board-list');
    const title = query ? `'${typed}' 검색 중` : folder?.name || labels[view];
    find('#list-title').textContent = title;
    find('#library-note').innerHTML = query ? '' : view === 'trash'
      ? '<p class="muted">이 브라우저의 목록에서만 숨긴 보드예요. 공유 링크와 원본은 유지돼요.</p>'
      : folder ? '<button data-library="rename">이름 바꾸기</button><button data-library="remove-folder">폴더 삭제</button>' : '';
    updateActiveTab();
    all('[data-sort]').forEach(b => {
      const on = sort === b.dataset.sort;
      b.setAttribute('aria-pressed', String(on));
      // 누른 정렬의 방향이에요. 화면에서 화살표를 그릴 때 써요.
      if (on) b.dataset.dir = (sort === 'name') !== reversed ? 'asc' : 'desc';
      else delete b.dataset.dir;
      b.title = on ? (b.dataset.dir === 'asc' ? '오름차순' : '내림차순') + ' · 다시 누르면 반대로' : '';
    });
    // 검색할 때는 모든 목록에서 찾고 최근 수정 순서로 보여 줘요.
    const dateLabel = query ? '최근 수정' : view === 'trash' ? '삭제 날짜' : view === 'recent' ? '최근 조회' : '최근 수정';
    find('[data-sort=date]').textContent = dateLabel;
    const showNew = !query && (view === 'recent' || view === 'mine');
    find('.new-item').hidden = !showNew;
    const shown = boards.filter(b => {
      const item = lib.items['b-' + b.slug] || {space: '', folders: []};
      if (item.space !== lib.active || !matchesSearch(b, query, contentHits.get(query))) return false;
      if (query) return !item.trash;
      if (view === 'trash') return item.trash;
      if (item.trash) return false;
      if (folder) return item.folders.includes(folder.id);
      if (view === 'mine') return b.admin;
      if (view === 'stars') return isBookmarked(b.slug, mode);
      return !item.hidden || b.at > item.hidden;
    });
    const date = b => query ? boardModifiedAt(b) : view === 'trash' ? meta(b.slug).trash : view === 'recent' ? b.at : boardModifiedAt(b);
    sortBoards(shown, sort, reversed, date);
    cards.forEach(card => card.hidden = true);
    for (const b of shown) {
      const card = cards.get(b.slug);
      card.hidden = false;
      list.append(card);
      const at = date(b);
      const when = new Date(at);
      const time = card.querySelector('time');
      time.hidden = !at || !Number.isFinite(when.getTime());
      if (!time.hidden) {
        time.dateTime = when.toISOString();
        time.title = dateLabel + ' ' + dateFormat.format(when);
        time.textContent = boardAge(at);
      }
      card.querySelector('.board-item').toggleAttribute('inert', view === 'trash' && !query);
      const starred = isBookmarked(b.slug, mode);
      card.classList.toggle('starred', starred);
      const action = (id,text,glyph) => `<button data-library="${id}">${icon(glyph)}${text}</button>`;
      card.querySelector('.library-menu').innerHTML = view === 'trash' && !query
        ? action('restore','복원하기','refresh') + `<button data-act="forget-board" data-slug="${esc(b.slug)}">${icon('trash')}이 기기 목록에서 지우기</button>`
        : `${action('bookmark',starred ? '북마크 제거' : '북마크 추가','heart')}
          ${action('copy','보드 링크 복사','link')}
          <a href="#/b/${esc(b.slug)}?present">${icon('play')}슬라이드쇼 열기</a>
          ${folders().length || lib.spaces.length ? action('organize','폴더 · 업무공간 정리','folder') : ''}
          ${view === 'recent' && !query ? action('hide','최근 항목에서 제거','eye-off') : ''}
          ${action('trash','휴지통으로 이동','trash')}`;
    }
    const empty = find('#library-empty');
    empty.hidden = shown.length > 0 || showNew;
    if (!empty.hidden) {
      const msg = query ? '검색 결과가 없습니다.' : view === 'trash' ? '아직 휴지통에 버린 보드가 없습니다.'
        : folder ? '아직 이 폴더에 보드가 없습니다.' : '아직 좋아한 보드가 없습니다.';
      empty.innerHTML = `<img src="assets/quiet.svg" class="quiet-art" alt=""><strong>${msg}</strong>
        ${view !== 'trash' && !query ? '<p>최근 보드의 ⋮ 메뉴에서 추가하세요.</p><button data-home="recent">최근 보기</button>' : ''}`;
    }
  }

  // 지금 화면의 주소를 기록해요. 뒤로 가기를 누르면 앞 화면으로 돌아가요.
  function remember(id) {
    const hash = homeHash(id);
    if ((location.hash || '#/') !== hash) history.pushState(null, '', hash);
  }

  function go(id, record = true) {
    const radio = find('#home-' + id);
    if (!radio || id === 'recent') {
      // 지워진 폴더나 모르는 이름이면 최근으로 가요.
      view = Object.hasOwn(labels, id) || folders().some(f => f.id === id) ? id : 'recent';
      id = view;
      search.value = '';
      find('#home-recent').checked = true;
      updateList();
    } else {
      radio.checked = true;
      updateActiveTab();
    }
    if (record) remember(id);
    else if ((!location.hash || location.hash.startsWith('#/')) && (location.hash || '#/') !== homeHash(id)) history.replaceState(null, '', homeHash(id));
    window.scrollTo(0,0);
  }

  // 글 내용 검색은 입력이 잠깐 멈췄을 때 서버에 한 번만 물어봐요. 서버에 기능이 없으면 제목 검색만 해요.
  function searchInContent() {
    clearTimeout(searchTimer);
    const query = search.value.trim().toLocaleLowerCase();
    if (!searchContent || query.length < 2 || contentHits.has(query)) return;
    searchTimer = setTimeout(async () => {
      let slugs;
      try { slugs = await searchContent(query); }
      catch { searchContent = null; return; }
      if (!Array.isArray(slugs)) return;
      if (contentHits.size > 30) contentHits.clear();
      contentHits.set(query, new Set(slugs));
      if (root.isConnected && search.value.trim().toLocaleLowerCase() === query) updateList();
    }, 300);
  }

  function askName(action) {
    const folder = folders().find(f => f.id === view);
    const title = {folder:'새 폴더', space:'새 업무공간 만들기', rename:'이름 바꾸기'}[action];
    const m = modal({ title, body: `<form class="field" id="lib-name">
      <label for="lib-input">이름</label>
      <input id="lib-input" type="text" maxlength="36" required value="${action === 'rename' ? esc(folder.name) : ''}">
      <small>이 브라우저에서만 사용해요.</small></form>`,
      foot: `<button class="btn" data-close>취소</button><button class="btn primary" form="lib-name">${action === 'rename' ? '저장' : '만들기'}</button>` });
    const input = m.querySelector('input');
    input.focus();
    m.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      if (action === 'rename') folder.name = name;
      else {
        const id = randomHex(6);
        if (action === 'space') {
          lib.spaces.push({id,name});
          lib.active = id;
          view = 'recent';
        } else {
          lib.folders.push({id,name,space:lib.active});
          view = id;
        }
      }
      m._close();
      save();
      updateTabs();
      go(view);
    };
  }

  function organize(item) {
    const m = modal({title:'폴더 · 업무공간 정리',body: `<div class="field">
      <label for="lib-space">업무공간</label><select id="lib-space">
      ${[{id:'',name:'개인'}, ...lib.spaces].map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
      <div class="lib-folders"></div></div>`,
      foot:'<button class="btn" data-close>취소</button><button class="btn primary">저장</button>'});
    const select = m.querySelector('select');
    select.value = item.space;
    select.onchange = () => m.querySelector('.lib-folders').innerHTML = lib.folders.filter(f => f.space === select.value).map(f =>
      `<label class="switch-row"><input type="checkbox" value="${esc(f.id)}" ${item.folders.includes(f.id) ? 'checked' : ''}> ${esc(f.name)}</label>`
    ).join('');
    select.onchange();
    m.querySelector('.primary').onclick = () => {
      item.space = select.value;
      item.folders = [...m.querySelectorAll('input:checked')].map(el => el.value);
      m._close();
      save();
      updateList();
    };
  }

  function cardAction(action,slug) {
    const item = meta(slug);
    if (action === 'organize') return organize(item);
    if (action === 'copy') return copyText(location.href.split('#')[0] + '#/b/' + slug);
    if (action === 'bookmark') toast(toggleBookmark(slug,mode) ? '즐겨찾기에 추가했어요.' : '즐겨찾기에서 뺐어요.');
    if (action === 'trash') {
      item.trash = Date.now();
      toast('이 브라우저의 휴지통으로 이동했어요.');
    }
    if (action === 'restore') {
      delete item.trash;
      delete item.hidden;
    }
    if (action === 'hide') item.hidden = Date.now();
    save();
    updateList();
  }

  function filterTemplates() {
    const query = find('.gallery-side input').value.trim().toLowerCase();
    const choices = all('.gallery-side input:checked').map(el => el.value);
    const active = find('#home-gallery').checked;
    const templates = all('.template-card');
    for (const el of templates) {
      el.hidden = active && (!el.textContent.toLowerCase().includes(query) || (choices.length && !choices.includes(el.dataset.layout)));
    }
    find('#template-empty').hidden = !active || templates.some(el => !el.hidden);
  }

  function lesson(i) {
    const list = all('[data-lesson]');
    list.forEach((el,n) => el.setAttribute('aria-current',String(i === n)));
    const text = [
      '만들기에서 레이아웃을 선택하고 제목을 적으세요. 만들기를 누르면 나만의 보드가 열려요.',
      '보드 오른쪽 위의 톱니바퀴를 눌러 배경, 제목, 글자 모양을 고른 뒤 저장하세요.',
      '게시 버튼을 누르고 글을 적으세요. 사진과 링크, 그리기는 모든 도구에서 선택할 수 있어요.',
      '칸 나누기 보드에서 섹션을 추가한 뒤 카드를 원하는 칸으로 끌어 보세요.',
      '공유를 눌러 참여 링크를 복사하거나 QR 코드를 보여 주세요. 관리자 주소는 선생님만 간직하세요.',
      '게시물이 있는 보드에서 슬라이드쇼 버튼을 누르세요. 방향키로 이동하고 Esc로 끝낼 수 있어요.',
    ];
    find('#lesson-screen').innerHTML = `<img src="assets/quiet.svg" alt=""><strong>${list[i].textContent}</strong><p>${text[i]}</p>${tab('create','만들기','plus')}`;
  }

  root.addEventListener('click', e => {
    const el = e.target.closest('button,a');
    if (!el) return;
    const d = el.dataset;
    el.closest('.library-menu')?.hidePopover();
    if (d.act === 'forget-board') {
      if (!confirm('이 브라우저의 목록에서 지울까요? 원본은 남아요.')) return e.stopPropagation();
      delete lib.items['b-' + d.slug];
      if (isBookmarked(d.slug, mode)) toggleBookmark(d.slug, mode);
      save();
    }
    if ('home' in d) {
      e.preventDefault();
      go(d.home);
      filterTemplates();
    }
    if ('space' in d) {
      lib.active = d.space;
      save();
      updateTabs();
      go('recent');
    }
    if (d.sort) {
      reversed = sort === d.sort ? !reversed : false;
      sort = d.sort;
      updateList();
    }
    if (d.library === 'remove-folder') {
      if (!confirm('폴더만 삭제할까요? 보드는 남아요.')) return;
      lib.folders = lib.folders.filter(f => f.id !== view);
      save();
      updateTabs();
      go('recent');
    } else if (['space','folder','rename'].includes(d.library)) askName(d.library);
    else if (d.library) cardAction(d.library, el.closest('.recent-board').dataset.slug);
    if ('lesson' in d) lesson(Number(d.lesson));
  });

  // 데스크톱에서는 클릭한 카드 곁에, 작은 화면에서는 화면 안쪽에 메뉴를 둡니다.
  root.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open' || !e.target.matches('.recent-board .library-menu')) return;
    const menu = e.target;
    const r = menu.parentElement.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right + 14, innerWidth - 194)) + 'px';
    // 줄바꿈과 글꼴에 따라 달라지는 실제 팝오버 높이로 아래쪽 여백을 확보합니다.
    requestAnimationFrame(() => {
      if (!menu.matches(':popover-open')) return;
      menu.style.top = Math.max(8, Math.min(r.top + r.width / 2, innerHeight - menu.offsetHeight - 14)) + 'px';
    });
  }, true);
  search.oninput = () => { updateList(); searchInContent(); };
  find('.gallery-side input').oninput = filterTemplates;
  root.addEventListener('change', e => {
    if (e.target.name === 'view' && e.target.checked && e.target.id === 'home-recent') go('recent');
    else if (e.target.name === 'view') {
      updateActiveTab();
      if (e.target.checked) remember(e.target.id.replace(/^home-/, ''));
    }
    filterTemplates();
  });
  find('#home-recent').addEventListener('click', () => go('recent'));
  updateTabs();
  updateList();
  lesson(0);
  if (initialView !== 'recent') {
    go(initialView, false);
    filterTemplates();
  }
  // 인증된 목록은 현재 홈에만 합칩니다. 이 기기의 최근 60개와 별개로 유지합니다.
  showTeacherBoards.go = (id) => { go(id, false); filterTemplates(); };
  return showTeacherBoards;
  function showTeacherBoards(list, signedInNow, openMine = false) {
    // 로그인하는 동안 다른 화면을 열거나 검색을 시작했다면 그대로 유지해요.
    const onHome = view === 'recent' && find('#home-recent').checked && !search.value && lib.active === initialSpace;
    if (signedInNow && onHome && lib.active) {
      lib.active = '';
      save();
      updateTabs();
    }
    boards = mergeTeacherBoards(boards, list);
    drawCards();
    if (openMine && onHome && !lib.active) {
      view = 'mine';
      history.replaceState(null, '', homeHash(view));
    }
    updateList();
  }
}
