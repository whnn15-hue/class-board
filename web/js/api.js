// 데이터 계층: Supabase 모드와 체험(demo) 모드가 같은 함수를 제공해요.
// 실시간 이벤트 모양: { type: 'post'|'section'|'comment'|'board', op: 'UPSERT'|'DELETE'|'PATCH', row?, id?, patch? }

import { createDriveMedia } from './drive-media.js';

const cfg = window.CLASS_BOARD_CONFIG || {};

// 주소 끝에 ?demo 를 붙이면 진짜 서버 대신 체험 모드로 열려요 (디자인 작업, 연습용).
export const forcedDemo = new URLSearchParams(location.search).has('demo');

export function createApi() {
  if (!forcedDemo && cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
    return supabaseApi(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }
  return demoApi();
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text || ''));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomHex(bytes = 16) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ------------------------------------------------------------------
// Supabase
// ------------------------------------------------------------------

function supabaseApi(url, anonKey) {
  const client = window.supabase.createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'cb-auth' },
    realtime: { params: { eventsPerSecond: 20 } },
  });

  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message || '서버와 연결이 잘 안 돼요.');
    return data;
  }

  const channels = new Map();
  const media = createDriveMedia(url, anonKey, () => client.auth.getSession());

  return {
    mode: 'supabase',
    media,
    createBoard: (b) =>
      rpc('create_board', {
        p_title: b.title,
        p_layout: b.layout,
        p_icon: b.icon,
        p_description: b.description || '',
        p_settings: b.settings || {},
      }),
    getBoard: (slug, token, adminKey) =>
      rpc('get_board', { p_slug: slug, p_token: token, p_admin_key: adminKey || null }),
    updateBoard: (slug, adminKey, patch) => rpc('update_board', { p_slug: slug, p_admin_key: adminKey, p_patch: patch }),
    deleteBoard: (slug, adminKey) => rpc('delete_board', { p_slug: slug, p_admin_key: adminKey }),
    saveSection: (slug, adminKey, id, title, position) =>
      rpc('save_section', { p_slug: slug, p_admin_key: adminKey, p_id: id || null, p_title: title, p_position: position ?? null }),
    deleteSection: (slug, adminKey, id) => rpc('delete_section', { p_slug: slug, p_admin_key: adminKey, p_id: id }),
    createPost: (slug, token, post, adminKey) =>
      rpc('create_post', { p_slug: slug, p_token: token, p_post: post, p_admin_key: adminKey || null }),
    updatePost: (id, token, patch, adminKey) =>
      rpc('update_post', { p_id: id, p_token: token, p_patch: patch, p_admin_key: adminKey || null }),
    deletePost: (id, token, adminKey) => rpc('delete_post', { p_id: id, p_token: token, p_admin_key: adminKey || null }),
    react: (postId, token, value, adminKey) =>
      rpc('react', { p_post_id: postId, p_token: token, p_value: value, p_admin_key: adminKey || null }),
    votePoll: (postId, token, choice) => rpc('vote_poll', { p_post_id: postId, p_token: token, p_choice: choice }),
    remakeBoard: (slug, adminKey, title, withPosts) =>
      rpc('remake_board', { p_slug: slug, p_admin_key: adminKey, p_title: title || null, p_with_posts: !!withPosts }),
    importBoard: (data) => rpc('import_board', { p_data: data }),
    storageBase: `${url}/storage/v1/object/public/uploads/`,
    // 지운 보드의 사진 파일을 저장 공간에서 비워요 (실패해도 사흘마다 자동 정리가 다시 해요).
    cleanup(boardId) {
      return fetch(`${url}/functions/v1/cleanup${boardId ? '?board=' + encodeURIComponent(boardId) : ''}`, {
        headers: { apikey: anonKey },
      }).then((r) => r.json()).catch(() => null);
    },

    // 구글 로그인 (선택)
    auth: {
      available: true,
      async user() {
        // 이전 버전이 탭에 따로 저장한 드라이브 열쇠는 로그인 상태와 함께 지워지지 않아요.
        sessionStorage.removeItem('cb-gtoken');
        const { data } = await client.auth.getSession();
        return data.session?.user || null;
      },
      onChange(fn) {
        client.auth.onAuthStateChange((_e, session) => fn(session?.user || null));
      },
      async signIn() {
        const back = location.origin + location.pathname;
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: back, queryParams: { prompt: 'select_account' } },
        });
        if (error) {
          if (/not enabled|provider/i.test(error.message)) throw new Error('구글 로그인이 아직 켜져 있지 않아요. 선생님께 알려 주세요.');
          throw new Error(error.message);
        }
      },
      async signOut() {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw new Error('로그아웃에 실패했어요. 연결을 확인하고 다시 시도하세요.');
      },
      // 다른 탭의 로그아웃이나 계정 전환 후에는 이전 계정의 열쇠를 재사용하지 않아요.
      async googleToken() {
        const { data, error } = await client.auth.getSession();
        if (error || !data.session?.user?.id) return null;
        return data.session.provider_token || null;
      },
      async signInDrive() {
        const back = location.origin + location.pathname;
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: back,
            scopes: 'https://www.googleapis.com/auth/drive.file',
            queryParams: { prompt: 'consent', include_granted_scopes: 'true' },
          },
        });
        if (error) {
          if (/not enabled|provider/i.test(error.message)) throw new Error('구글 로그인이 아직 켜져 있지 않아요. 설치 안내의 구글 로그인 단계를 먼저 해 주세요.');
          throw new Error(error.message);
        }
      },
    },

    // 유튜브 검색: 서버에 유튜브 키가 있을 때만 돼요.
    async youtubeSearch(q) {
      const r = await fetch(`${url}/functions/v1/yt-search?q=${encodeURIComponent(q)}`, {
        headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey },
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(d.error || '유튜브 검색이 안 돼요.'), { noKey: r.status === 501 });
      return d.items || [];
    },
    addComment: (postId, token, name, body) =>
      rpc('add_comment', { p_post_id: postId, p_token: token, p_name: name, p_body: body }),
    deleteComment: (id, token, adminKey) =>
      rpc('delete_comment', { p_id: id, p_token: token, p_admin_key: adminKey || null }),
    isGoogleOwner: () => rpc('is_google_owner', {}),
    teacherBoards: (key) => rpc('teacher_boards', { p_teacher_key: key }),
    searchBoards: (key, query) => rpc('search_boards', { p_teacher_key: key, p_query: query }),

    async uploadImage(boardId, blob, ext, type, options) {
      const mime = (type || blob.type || 'application/octet-stream').split(';')[0].toLowerCase();
      if (await media.enabled()) return media.upload(boardId, blob, mime, options);
      const path = `${boardId}/${Date.now()}-${randomHex(6)}.${ext}`;
      const { error } = await client.storage.from('uploads').upload(path, blob, {
        contentType: mime,
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) {
        const m = error.message || '';
        if (/size|large|exceed/i.test(m)) throw new Error('파일이 너무 커요. 25MB까지 올릴 수 있어요.');
        if (/mime|type/i.test(m)) throw new Error('이 종류의 파일은 올릴 수 없어요.');
        throw new Error('파일을 올리지 못했어요. ' + m);
      }
      return client.storage.from('uploads').getPublicUrl(path).data.publicUrl;
    },

    subscribe(slug, adminTopic, onEvent, onStatus, onPresence, me) {
      const subs = [];
      const pub = client.channel('board:' + slug, { config: { broadcast: { self: false }, presence: { key: me || randomHex(6) } } });
      pub.on('broadcast', { event: 'change' }, (m) => onEvent(m.payload));
      // 샌드박스 커서는 데이터 변경과 다른 이름으로 보내요. 예전 화면이 커서를 받고 다시 그리지 않게 해요.
      pub.on('broadcast', { event: 'cursor' }, (m) => onEvent(m.payload));
      pub.on('presence', { event: 'sync' }, () => onPresence && onPresence(Object.keys(pub.presenceState()).length));
      pub.subscribe((s) => {
        onStatus(s);
        if (s === 'SUBSCRIBED') pub.track({ at: Date.now() }).catch(() => {});
      });
      channels.set(slug, pub);
      subs.push(pub);
      if (adminTopic) {
        const adm = client.channel('board-admin:' + adminTopic, { config: { broadcast: { self: false } } });
        adm.on('broadcast', { event: 'change' }, (m) => onEvent(m.payload)).subscribe();
        subs.push(adm);
      }
      return () => {
        channels.delete(slug);
        subs.forEach((c) => client.removeChannel(c));
      };
    },

    // 데이터베이스 방송이 늦거나 꺼져 있어도 다른 사람 화면이 바로 바뀌게 화면끼리도 알려 줘요.
    broadcast(slug, payload) {
      const ch = channels.get(slug);
      if (ch) ch.send({ type: 'broadcast', event: 'change', payload }).catch(() => {});
    },

    broadcastCursor(slug, payload) {
      const ch = channels.get(slug);
      if (ch) ch.send({ type: 'broadcast', event: 'cursor', payload }).catch(() => {});
    },
  };
}

// ------------------------------------------------------------------
// 체험 모드: 이 브라우저(localStorage)에만 저장, 탭끼리 실시간 반영
// ------------------------------------------------------------------

function demoApi() {
  const KEY = 'cb-demo-db';
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('cb-demo') : null;
  const listeners = new Set();
  if (bc) bc.onmessage = (e) => listeners.forEach((fn) => fn(e.data));

  const empty = () => ({ boards: {}, sections: {}, posts: {}, comments: {}, reactions: {} });
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || empty();
    } catch {
      return empty();
    }
  };
  const save = (db) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      throw new Error('체험 모드 저장 공간이 꽉 찼어요. 사진을 몇 개 지워 주세요.');
    }
  };
  const now = () => new Date().toISOString();
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : randomHex(16));
  const fail = (msg) => {
    throw new Error(msg);
  };
  const send = (slug, payload, isPublic = true) => {
    if (bc) bc.postMessage({ slug, payload, isPublic });
  };
  const boardBySlug = (db, slug) => Object.values(db.boards).find((b) => b.slug === slug);
  const pub = (b) => {
    const { admin_key_hash, admin_topic, ...rest } = b;
    return rest;
  };
  // 체험 모드의 선생님 코드: 처음 넣은 코드가 이 브라우저의 선생님 코드가 돼요.
  const teacherHash = () => localStorage.getItem('cb-demo-teacher');
  const isAdmin = async (b, key) => {
    if (!key || key.length < 8) return false;
    const h = await sha256(key);
    return b.admin_key_hash === h || teacherHash() === h;
  };
  const clip = (s, n) => String(s ?? '').slice(0, n);
  const COLORS = ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'gray'];
  const okUrl = (u) => /^(https?:|data:|blob:)/i.test(u || '');
  const cleanAtt = (a) => {
    if (!a || typeof a !== 'object') return null;
    if (a.type === 'poll') {
      const options = (Array.isArray(a.options) ? a.options : []).filter((o) => typeof o === 'string' && o.trim()).slice(0, 8).map((o) => clip(o, 100));
      return options.length >= 2 ? { type: 'poll', question: clip(a.question, 300), options, multi: false } : null;
    }
    if (a.type === 'album') {
      const items = (Array.isArray(a.items) ? a.items : []).filter((i) => okUrl(i?.url)).slice(0, 10)
        .map((i) => ({ url: i.url, thumb: okUrl(i.thumb) ? i.thumb : null }));
      return items.length ? { type: 'album', url: items[0].url, items, name: clip(a.name, 200) } : null;
    }
    if (!['image', 'link', 'video', 'file', 'audio'].includes(a.type)) return null;
    if (!okUrl(a.url)) return null;
    const out = { type: a.type, url: a.url, name: clip(a.name, 200), thumb: okUrl(a.thumb) ? a.thumb : null };
    for (const k of ['mime', 'source', 'credit']) if (a[k]) out[k] = clip(a[k], 200);
    if (Number.isFinite(a.size)) out.size = a.size;
    return out;
  };
  const BAD = /(씨발|시발|씨빨|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|븅신|개새|새끼|좆|존나|졸라|좃|미친놈|미친년|미친새|지랄|ㅈㄹ|닥쳐|꺼져|엿먹|썅|염병|느금|니애미|니미|애미|애비|fuck|shit|bitch)/;
  const bad = (t) => BAD.test(String(t || '').toLowerCase().replace(/[\s\p{P}\p{S}0-9]/gu, ''));
  const visible = (p) => p.approved && (!p.publish_at || p.publish_at <= now());
  const LAYOUTS = ['wall', 'grid', 'stream', 'columns', 'canvas', 'timeline', 'map', 'table', 'rows'];
  const meOf = async (token) => sha256(token);
  const summary = (db, postId) => {
    const rs = Object.values(db.reactions).filter((r) => r.post_id === postId);
    return {
      count: rs.length,
      sum: rs.reduce((s, r) => s + r.value, 0),
      up: rs.filter((r) => r.value > 0).length,
      down: rs.filter((r) => r.value < 0).length,
    };
  };
  const postEvent = (b, p, wasApproved) => {
    if (visible(p)) send(b.slug, { type: 'post', op: 'UPSERT', row: p });
    else {
      if (wasApproved) send(b.slug, { type: 'post', op: 'DELETE', id: p.id });
      send(b.slug, { type: 'post', op: 'UPSERT', row: p }, false);
    }
  };

  return {
    mode: 'demo',
    async createBoard(input) {
      const db = load();
      const key = randomHex(18);
      const slug = randomHex(5);
      const b = {
        id: uuid(),
        slug,
        title: clip(input.title, 200) || '제목 없는 보드',
        description: clip(input.description, 1000),
        icon: clip(input.icon, 16) || '📌',
        layout: input.layout || 'wall',
        settings: input.settings || {},
        admin_key_hash: await sha256(key),
        admin_topic: randomHex(12),
        created_at: now(),
        updated_at: now(),
      };
      db.boards[b.id] = b;
      if (b.layout === 'columns' || b.layout === 'rows') {
        [1, 2, 3].forEach((i) => {
          const s = { id: uuid(), board_id: b.id, title: '섹션 ' + i, position: i, created_at: now(), updated_at: now() };
          db.sections[s.id] = s;
        });
      }
      save(db);
      return { slug, admin_key: key, board: pub(b) };
    },

    async getBoard(slug, token, adminKey) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b) return null;
      const admin = await isAdmin(b, adminKey);
      const me = await sha256(token);
      const posts = Object.values(db.posts)
        .filter((p) => p.board_id === b.id && (visible(p) || admin || p.author_token_hash === me))
        .sort((a, c) => a.created_at.localeCompare(c.created_at));
      const shown = new Set(posts.filter((p) => visible(p) || admin).map((p) => p.id));
      const my = {};
      Object.values(db.reactions).forEach((r) => {
        if (r.token_hash === me && db.posts[r.post_id]?.board_id === b.id) my[r.post_id] = r.value;
      });
      const votes = {};
      Object.values(db.votes || {}).forEach((v) => {
        if (v.token_hash === me && db.posts[v.post_id]?.board_id === b.id) votes[v.post_id] = v.choice;
      });
      return {
        board: { ...pub(b), is_admin: admin, ...(admin ? { admin_topic: b.admin_topic } : {}) },
        sections: Object.values(db.sections)
          .filter((s) => s.board_id === b.id)
          .sort((a, c) => a.position - c.position),
        posts,
        comments: Object.values(db.comments)
          .filter((c) => c.board_id === b.id && shown.has(c.post_id))
          .sort((a, c) => a.created_at.localeCompare(c.created_at)),
        my_reactions: my,
        my_votes: votes,
        me: null,
      };
    },

    async updateBoard(slug, adminKey, patch) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b || !(await isAdmin(b, adminKey))) fail('관리자만 바꿀 수 있어요.');
      const oldRx = b.settings.reactions || 'like';
      if (patch.title !== undefined) b.title = clip(patch.title, 200) || b.title;
      if (patch.description !== undefined) b.description = clip(patch.description, 1000);
      if (patch.icon !== undefined) b.icon = clip(patch.icon, 16) || b.icon;
      if (LAYOUTS.includes(patch.layout)) b.layout = patch.layout;
      if (patch.settings && typeof patch.settings === 'object') b.settings = { ...b.settings, ...patch.settings };
      b.updated_at = now();
      if ((b.settings.reactions || 'like') !== oldRx) {
        Object.keys(db.reactions).forEach((k) => {
          if (db.posts[db.reactions[k].post_id]?.board_id === b.id) delete db.reactions[k];
        });
        Object.values(db.posts).forEach((p) => {
          if (p.board_id === b.id) {
            p.reactions = { count: 0, sum: 0, up: 0, down: 0 };
            send(b.slug, { type: 'post', op: 'UPSERT', row: p }, p.approved);
          }
        });
      }
      if ((b.layout === 'columns' || b.layout === 'rows') && !Object.values(db.sections).some((s) => s.board_id === b.id)) {
        const s = { id: uuid(), board_id: b.id, title: '섹션 1', position: 1, created_at: now(), updated_at: now() };
        db.sections[s.id] = s;
        send(b.slug, { type: 'section', op: 'UPSERT', row: s });
      }
      save(db);
      send(b.slug, { type: 'board', op: 'UPSERT', row: pub(b) });
      return pub(b);
    },

    async deleteBoard(slug, adminKey) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b || !(await isAdmin(b, adminKey))) fail('관리자만 지울 수 있어요.');
      for (const t of ['sections', 'posts', 'comments']) {
        Object.keys(db[t]).forEach((k) => db[t][k].board_id === b.id && delete db[t][k]);
      }
      delete db.boards[b.id];
      save(db);
      send(slug, { type: 'board', op: 'DELETE', id: b.id });
      return true;
    },

    async saveSection(slug, adminKey, id, title, position) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b || !(await isAdmin(b, adminKey))) fail('관리자만 섹션을 바꿀 수 있어요.');
      let s = id ? db.sections[id] : null;
      if (!s) {
        const max = Math.max(0, ...Object.values(db.sections).filter((x) => x.board_id === b.id).map((x) => x.position));
        s = { id: uuid(), board_id: b.id, title: '', position: position ?? max + 1, created_at: now() };
      }
      s.title = clip(title, 200) || s.title || '새 섹션';
      if (position != null) s.position = position;
      s.updated_at = now();
      db.sections[s.id] = s;
      save(db);
      send(slug, { type: 'section', op: 'UPSERT', row: s });
      return s;
    },

    async deleteSection(slug, adminKey, id) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b || !(await isAdmin(b, adminKey))) fail('관리자만 섹션을 지울 수 있어요.');
      Object.values(db.posts).forEach((p) => {
        if (p.section_id === id) {
          delete db.posts[p.id];
          send(slug, { type: 'post', op: 'DELETE', id: p.id });
        }
      });
      delete db.sections[id];
      save(db);
      send(slug, { type: 'section', op: 'DELETE', id });
      return true;
    },

    async createPost(slug, token, post, adminKey) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b) fail('보드를 찾을 수 없어요.');
      const admin = await isAdmin(b, adminKey);
      if (b.settings.locked && !admin) fail('지금은 글을 쓸 수 없어요.');
      if (b.settings.frozen && !admin) fail('이 보드는 얼려 있어서 지금은 바꿀 수 없어요.');
      const att = cleanAtt(post.attachment);
      const num = (v, lo, hi) => (Number.isFinite(+v) && v !== null && v !== '' && +v >= lo && +v <= hi ? +v : null);
      if (!String(post.title || '').trim() && !String(post.body || '').trim() && !att) fail('내용을 써 주세요.');
      const p = {
        id: uuid(),
        board_id: b.id,
        section_id: post.section_id && db.sections[post.section_id] ? post.section_id : null,
        title: clip(post.title, 200),
        body: clip(post.body, 5000),
        attachment: att,
        color: COLORS.includes(post.color) ? post.color : 'white',
        author_name: clip(post.author_name, 40),
        author_token_hash: await sha256(token),
        approved: admin || (!b.settings.approval && !(b.settings.filter !== false && bad([post.title, post.body, post.author_name].join(' ')))),
        position: post.position ?? Date.now() / 1000,
        x: post.x ?? null,
        y: post.y ?? null,
        lat: num(post.lat, -90, 90),
        lng: num(post.lng, -180, 180),
        place: clip(post.place, 200),
        pinned: admin && !!post.pinned,
        publish_at: admin && post.publish_at ? new Date(post.publish_at).toISOString() : null,
        connect_to: null,
        poll_counts: {},
        author_avatar: '',
        author_user_id: null,
        reactions: { count: 0, sum: 0, up: 0, down: 0 },
        comment_count: 0,
        created_at: now(),
        updated_at: now(),
      };
      db.posts[p.id] = p;
      save(db);
      postEvent(b, p, false);
      return p;
    },

    async updatePost(id, token, patch, adminKey) {
      const db = load();
      const p = db.posts[id];
      if (!p) fail('글을 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      const admin = await isAdmin(b, adminKey);
      if (!admin && p.author_token_hash !== (await sha256(token))) fail('내가 쓴 글만 고칠 수 있어요.');
      if (b.settings.frozen && !admin) fail('이 보드는 얼려 있어서 지금은 바꿀 수 없어요.');
      if (patch.connect_to && (!db.posts[patch.connect_to] || db.posts[patch.connect_to].board_id !== b.id || patch.connect_to === id)) fail('같은 보드의 다른 글과만 이을 수 있어요.');
      const was = visible(p);
      if ('title' in patch) p.title = clip(patch.title, 200);
      if ('body' in patch) p.body = clip(patch.body, 5000);
      if ('attachment' in patch) p.attachment = cleanAtt(patch.attachment);
      if ('color' in patch) p.color = COLORS.includes(patch.color) ? patch.color : 'white';
      if ('section_id' in patch && (!patch.section_id || db.sections[patch.section_id])) p.section_id = patch.section_id || null;
      if (patch.position != null) p.position = patch.position;
      if ('x' in patch) p.x = patch.x;
      if ('y' in patch) p.y = patch.y;
      if (admin && 'approved' in patch) p.approved = !!patch.approved;
      if ('lat' in patch) p.lat = patch.lat;
      if ('lng' in patch) p.lng = patch.lng;
      if ('place' in patch) p.place = clip(patch.place, 200);
      if ('connect_to' in patch) p.connect_to = patch.connect_to || null;
      if (admin && 'pinned' in patch) p.pinned = !!patch.pinned;
      if (admin && 'publish_at' in patch) p.publish_at = patch.publish_at ? new Date(patch.publish_at).toISOString() : null;
      if (!admin && b.settings.filter !== false && p.approved && ('title' in patch || 'body' in patch) && bad(p.title + ' ' + p.body)) p.approved = false;
      p.updated_at = now();
      save(db);
      postEvent(b, p, was);
      return p;
    },

    async deletePost(id, token, adminKey) {
      const db = load();
      const p = db.posts[id];
      if (!p) return true;
      const b = db.boards[p.board_id];
      if (!(await isAdmin(b, adminKey)) && p.author_token_hash !== (await sha256(token))) fail('내가 쓴 글만 지울 수 있어요.');
      delete db.posts[id];
      Object.keys(db.comments).forEach((k) => db.comments[k].post_id === id && delete db.comments[k]);
      Object.values(db.posts).forEach((x) => {
        if (x.connect_to === id) x.connect_to = null;
      });
      save(db);
      send(b.slug, { type: 'post', op: 'DELETE', id });
      return true;
    },

    async react(postId, token, value, adminKey) {
      const db = load();
      const p = db.posts[postId];
      if (!p || !visible(p)) fail('글을 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      if (b.settings.frozen) fail('이 보드는 얼려 있어서 지금은 바꿀 수 없어요.');
      const kind = b.settings.reactions || 'like';
      let me = await sha256(token);
      if (kind === 'grade') {
        if (!(await isAdmin(b, adminKey))) fail('점수는 선생님만 줄 수 있어요.');
        me = 'grade';
        value = value == null ? 0 : Math.max(0, Math.min(100, value));
      }
      const k = postId + ':' + me;
      if (kind === 'none' || !value) delete db.reactions[k];
      else {
        let v = value;
        if (kind === 'like') v = 1;
        else if (kind === 'vote') v = value > 0 ? 1 : -1;
        else if (kind === 'star') v = Math.max(1, Math.min(5, value));
        db.reactions[k] = { post_id: postId, token_hash: me, value: v };
      }
      p.reactions = summary(db, postId);
      p.updated_at = now();
      save(db);
      send(b.slug, { type: 'post', op: 'UPSERT', row: p });
      return p.reactions;
    },

    async addComment(postId, token, name, body) {
      const db = load();
      const p = db.posts[postId];
      if (!p || !visible(p)) fail('글을 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      if (b.settings.comments === false) fail('이 보드는 댓글을 받지 않아요.');
      if (b.settings.frozen) fail('이 보드는 얼려 있어서 지금은 바꿀 수 없어요.');
      if (b.settings.filter !== false && bad(body + ' ' + name)) fail('고운 말로 다시 써 주세요.');
      if (!String(body || '').trim()) fail('댓글 내용을 써 주세요.');
      const c = {
        id: uuid(),
        post_id: postId,
        board_id: p.board_id,
        author_name: clip(name, 40),
        author_token_hash: await sha256(token),
        body: clip(body, 1000),
        created_at: now(),
        updated_at: now(),
      };
      db.comments[c.id] = c;
      save(db);
      send(b.slug, { type: 'comment', op: 'UPSERT', row: c });
      return c;
    },

    async deleteComment(id, token, adminKey) {
      const db = load();
      const c = db.comments[id];
      if (!c) return true;
      const b = db.boards[c.board_id];
      if (!(await isAdmin(b, adminKey)) && c.author_token_hash !== (await sha256(token))) fail('내가 쓴 댓글만 지울 수 있어요.');
      delete db.comments[id];
      save(db);
      send(b.slug, { type: 'comment', op: 'DELETE', id });
      return true;
    },

    async votePoll(postId, token, choice) {
      const db = load();
      db.votes = db.votes || {};
      const p = db.posts[postId];
      if (!p || !visible(p) || p.attachment?.type !== 'poll') fail('투표를 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      if (b.settings.frozen) fail('이 보드는 얼려 있어서 지금은 바꿀 수 없어요.');
      const me = await sha256(token);
      const k = postId + ':' + me;
      if (choice == null || choice < 0 || choice >= p.attachment.options.length) delete db.votes[k];
      else db.votes[k] = { post_id: postId, token_hash: me, choice };
      const counts = {};
      Object.values(db.votes).forEach((v) => {
        if (v.post_id === postId) counts[v.choice] = (counts[v.choice] || 0) + 1;
      });
      p.poll_counts = counts;
      p.updated_at = now();
      save(db);
      send(b.slug, { type: 'post', op: 'UPSERT', row: p });
      return counts;
    },

    async remakeBoard(slug, adminKey, title, withPosts) {
      const db = load();
      const b = boardBySlug(db, slug);
      if (!b || !(await isAdmin(b, adminKey))) fail('관리자만 복제할 수 있어요.');
      const res = await this.createBoard({ title: title || b.title + ' (복사본)', layout: b.layout, icon: b.icon, description: b.description, settings: b.settings });
      const db2 = load();
      const nb = boardBySlug(db2, res.slug);
      Object.keys(db2.sections).forEach((k) => db2.sections[k].board_id === nb.id && delete db2.sections[k]);
      const map = {};
      Object.values(db2.sections).filter((s) => s.board_id === b.id).forEach((s) => {
        const ns = { ...s, id: uuid(), board_id: nb.id, created_at: now(), updated_at: now() };
        map[s.id] = ns.id;
        db2.sections[ns.id] = ns;
      });
      if (withPosts) {
        Object.values(db2.posts).filter((p) => p.board_id === b.id && visible(p)).forEach((p) => {
          const np = { ...p, id: uuid(), board_id: nb.id, section_id: map[p.section_id] || null, reactions: { count: 0, sum: 0, up: 0, down: 0 },
            comment_count: 0, poll_counts: {}, connect_to: null, approved: true, publish_at: null, created_at: p.created_at, updated_at: now() };
          db2.posts[np.id] = np;
        });
      }
      save(db2);
      return res;
    },

    async importBoard(data) {
      const bj = data?.board;
      if (!bj || typeof bj !== 'object') fail('보관 파일이 올바르지 않아요.');
      const res = await this.createBoard({
        title: bj.title || '불러온 보드', layout: LAYOUTS.includes(bj.layout) ? bj.layout : 'wall',
        icon: bj.icon, description: bj.description, settings: bj.settings && typeof bj.settings === 'object' ? bj.settings : {},
      });
      const db = load();
      const nb = boardBySlug(db, res.slug);
      Object.keys(db.sections).forEach((k) => db.sections[k].board_id === nb.id && delete db.sections[k]);
      const smap = {};
      const pmap = {};
      (data.sections || []).forEach((s, i) => {
        const ns = { id: uuid(), board_id: nb.id, title: clip(s.title, 200) || '섹션', position: Number(s.position) || i + 1, created_at: now(), updated_at: now() };
        if (s.id) smap[s.id] = ns.id;
        db.sections[ns.id] = ns;
      });
      if ((nb.layout === 'columns' || nb.layout === 'rows') && !Object.keys(smap).length) {
        const ns = { id: uuid(), board_id: nb.id, title: '섹션 1', position: 1, created_at: now(), updated_at: now() };
        db.sections[ns.id] = ns;
      }
      (data.posts || []).forEach((p) => {
        const np = {
          id: uuid(), board_id: nb.id, section_id: smap[p.section_id] || null, title: clip(p.title, 200), body: clip(p.body, 5000),
          attachment: cleanAtt(p.attachment), color: COLORS.includes(p.color) ? p.color : 'white', author_name: clip(p.author_name, 40),
          author_avatar: /^https:/.test(p.author_avatar || '') ? p.author_avatar : '', author_token_hash: '', author_user_id: null,
          approved: p.approved !== false, position: Number.isFinite(+p.position) ? +p.position : Date.now() / 1000,
          x: p.x ?? null, y: p.y ?? null, lat: p.lat ?? null, lng: p.lng ?? null, place: clip(p.place, 200),
          pinned: !!p.pinned, publish_at: p.publish_at || null, connect_to: null, reactions: { count: 0, sum: 0, up: 0, down: 0 },
          poll_counts: {}, comment_count: 0, created_at: p.created_at || now(), updated_at: now(),
        };
        if (p.id) pmap[p.id] = np.id;
        db.posts[np.id] = np;
      });
      (data.posts || []).forEach((p) => {
        if (p.connect_to && pmap[p.connect_to] && pmap[p.id]) db.posts[pmap[p.id]].connect_to = pmap[p.connect_to];
      });
      (data.comments || []).forEach((c) => {
        if (!pmap[c.post_id] || !String(c.body || '').trim()) return;
        const nc = { id: uuid(), post_id: pmap[c.post_id], board_id: nb.id, author_name: clip(c.author_name, 40), author_token_hash: '',
          author_avatar: '', body: clip(c.body, 1000), created_at: c.created_at || now(), updated_at: now() };
        db.comments[nc.id] = nc;
        db.posts[nc.post_id].comment_count++;
      });
      save(db);
      return { ...res, board: pub(nb) };
    },
    storageBase: null,
    async cleanup() {
      return null;
    },

    auth: { available: false, user: async () => null, onChange() {}, async signIn() { fail('체험 모드에서는 로그인할 수 없어요.'); }, async signOut() {},
      async googleToken() { return null; }, async signInDrive() { fail('체험 모드에서는 구글 드라이브를 쓸 수 없어요.'); } },

    async youtubeSearch() {
      throw Object.assign(new Error('체험 모드에서는 유튜브 검색을 할 수 없어요.'), { noKey: true });
    },

    async teacherBoards(key) {
      const h = await sha256(key);
      if (!teacherHash()) localStorage.setItem('cb-demo-teacher', h);
      if (teacherHash() !== h) fail('선생님 코드가 맞지 않아요.');
      const db = load();
      return Object.values(db.boards)
        .sort((a, c) => c.created_at.localeCompare(a.created_at))
        .map((b) => ({
          slug: b.slug, title: b.title, icon: b.icon, layout: b.layout,
          background: b.settings.background || 'sky', updated_at: b.updated_at, created_at: b.created_at,
          posts: Object.values(db.posts).filter((p) => p.board_id === b.id && p.approved).length,
          pending: Object.values(db.posts).filter((p) => p.board_id === b.id && !p.approved).length,
        }));
    },

    // 제목, 설명, 글, 댓글에 검색어가 들어 있는 보드의 주소를 돌려줘요.
    async searchBoards(key, query) {
      if (teacherHash() !== await sha256(key)) fail('선생님 코드가 맞지 않아요.');
      const q = String(query || '').trim().toLowerCase();
      if (q.length < 2 || q.length > 100) return [];
      const db = load();
      const has = (text) => typeof text === 'string' && text.toLowerCase().includes(q);
      const inBoard = (rows, b, fields) => Object.values(rows).some((r) => r.board_id === b.id && fields.some((f) => has(r[f])));
      return Object.values(db.boards)
        .filter((b) => has(b.title) || has(b.description)
          || inBoard(db.posts, b, ['title', 'body']) || inBoard(db.comments, b, ['body']))
        .map((b) => b.slug);
    },

    async uploadImage(_boardId, blob) {
      if (blob.size > 4 * 1024 * 1024) fail('체험 모드에서는 4MB까지만 올릴 수 있어요.');
      return await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(new Error('사진을 읽지 못했어요.'));
        r.readAsDataURL(blob);
      });
    },

    subscribe(slug, adminTopic, onEvent, onStatus, onPresence) {
      setTimeout(() => onPresence && onPresence(1), 0);
      const fn = (m) => {
        if (m.slug !== slug) return;
        if (!m.isPublic && !adminTopic) return;
        onEvent(m.payload);
      };
      listeners.add(fn);
      setTimeout(() => onStatus('SUBSCRIBED'), 0);
      return () => listeners.delete(fn);
    },

    broadcast() {},
    broadcastCursor() {},
  };
}
