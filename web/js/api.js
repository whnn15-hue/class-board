// 데이터 계층: Supabase 모드와 체험(demo) 모드가 같은 함수를 제공해요.
// 실시간 이벤트 모양: { type: 'post'|'section'|'comment'|'board', op: 'UPSERT'|'DELETE'|'PATCH', row?, id?, patch? }

const cfg = window.CLASS_BOARD_CONFIG || {};

export function createApi() {
  if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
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
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 20 } },
  });

  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message || '서버와 연결이 잘 안 돼요.');
    return data;
  }

  const channels = new Map();

  return {
    mode: 'supabase',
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
    react: (postId, token, value) => rpc('react', { p_post_id: postId, p_token: token, p_value: value }),
    addComment: (postId, token, name, body) =>
      rpc('add_comment', { p_post_id: postId, p_token: token, p_name: name, p_body: body }),
    deleteComment: (id, token, adminKey) =>
      rpc('delete_comment', { p_id: id, p_token: token, p_admin_key: adminKey || null }),
    teacherBoards: (key) => rpc('teacher_boards', { p_teacher_key: key }),

    async uploadImage(boardId, blob, ext) {
      const path = `${boardId}/${Date.now()}-${randomHex(6)}.${ext}`;
      const { error } = await client.storage.from('uploads').upload(path, blob, {
        contentType: blob.type,
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw new Error('사진을 올리지 못했어요. ' + (error.message || ''));
      return client.storage.from('uploads').getPublicUrl(path).data.publicUrl;
    },

    subscribe(slug, adminTopic, onEvent, onStatus) {
      const subs = [];
      const pub = client.channel('board:' + slug, { config: { broadcast: { self: false } } });
      pub.on('broadcast', { event: 'change' }, (m) => onEvent(m.payload)).subscribe((s) => onStatus(s));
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
  const cleanAtt = (a) => {
    if (!a || typeof a !== 'object') return null;
    if (!['image', 'link', 'video', 'file'].includes(a.type)) return null;
    if (!/^(https?:|data:image\/)/i.test(a.url || '')) return null;
    const thumb = /^(https?:|data:image\/)/i.test(a.thumb || '') ? a.thumb : null;
    return { type: a.type, url: a.url, name: clip(a.name, 200), thumb };
  };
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
    if (p.approved) send(b.slug, { type: 'post', op: 'UPSERT', row: p });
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
      if (b.layout === 'columns') {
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
        .filter((p) => p.board_id === b.id && (p.approved || admin || p.author_token_hash === me))
        .sort((a, c) => a.created_at.localeCompare(c.created_at));
      const visible = new Set(posts.filter((p) => p.approved || admin).map((p) => p.id));
      const my = {};
      Object.values(db.reactions).forEach((r) => {
        if (r.token_hash === me && db.posts[r.post_id]?.board_id === b.id) my[r.post_id] = r.value;
      });
      return {
        board: { ...pub(b), is_admin: admin, ...(admin ? { admin_topic: b.admin_topic } : {}) },
        sections: Object.values(db.sections)
          .filter((s) => s.board_id === b.id)
          .sort((a, c) => a.position - c.position),
        posts,
        comments: Object.values(db.comments)
          .filter((c) => c.board_id === b.id && visible.has(c.post_id))
          .sort((a, c) => a.created_at.localeCompare(c.created_at)),
        my_reactions: my,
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
      if (['wall', 'grid', 'stream', 'columns', 'canvas', 'timeline'].includes(patch.layout)) b.layout = patch.layout;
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
      if (b.layout === 'columns' && !Object.values(db.sections).some((s) => s.board_id === b.id)) {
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
      const att = cleanAtt(post.attachment);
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
        approved: admin || !b.settings.approval,
        position: post.position ?? Date.now() / 1000,
        x: post.x ?? null,
        y: post.y ?? null,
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
      const was = p.approved;
      if ('title' in patch) p.title = clip(patch.title, 200);
      if ('body' in patch) p.body = clip(patch.body, 5000);
      if ('attachment' in patch) p.attachment = cleanAtt(patch.attachment);
      if ('color' in patch) p.color = COLORS.includes(patch.color) ? patch.color : 'white';
      if ('section_id' in patch && (!patch.section_id || db.sections[patch.section_id])) p.section_id = patch.section_id || null;
      if (patch.position != null) p.position = patch.position;
      if ('x' in patch) p.x = patch.x;
      if ('y' in patch) p.y = patch.y;
      if (admin && 'approved' in patch) p.approved = !!patch.approved;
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
      save(db);
      send(b.slug, { type: 'post', op: 'DELETE', id });
      return true;
    },

    async react(postId, token, value) {
      const db = load();
      const p = db.posts[postId];
      if (!p || !p.approved) fail('글을 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      const kind = b.settings.reactions || 'like';
      const me = await sha256(token);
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
      if (!p || !p.approved) fail('글을 찾을 수 없어요.');
      const b = db.boards[p.board_id];
      if (b.settings.comments === false) fail('이 보드는 댓글을 받지 않아요.');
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

    async uploadImage(_boardId, blob) {
      return await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(new Error('사진을 읽지 못했어요.'));
        r.readAsDataURL(blob);
      });
    },

    subscribe(slug, adminTopic, onEvent, onStatus) {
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
  };
}
