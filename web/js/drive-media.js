// 학교 드라이브의 인증 정보는 서버에서만 다뤄요. 브라우저는 보드용 주소만 받아요.
export function createDriveMedia(project, anonKey, getSession) {
  const base = project.replace(/\/$/, '') + '/functions/v1/drive-media';
  const prefix = base + '/file/';
  const isFile = url => typeof url === 'string' && url.startsWith(prefix) &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/media\.[a-z0-9]{1,12}$/i.test(url.slice(prefix.length));
  let previews = new Map();
  let checking = null;
  let activeUntil = 0;

  async function enabled() {
    if (Date.now() < activeUntil) return true;
    if (!checking) {
      checking = fetch(base + '/status', {
        headers: { apikey: anonKey }, cache: 'no-store', redirect: 'error',
      }).then(async res => {
        // 새 서버가 아직 배포되지 않은 설치본만 기존 저장소를 사용해요.
        if (res.status === 404) return false;
        const state = res.ok && await res.json();
        if (typeof state?.enabled !== 'boolean') throw new Error('파일 저장소 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
        if (state.enabled) activeUntil = Date.now() + 30000;
        return state.enabled;
      }).finally(() => { checking = null; });
    }
    return checking;
  }

  async function request(path, body, mime, { adminKey, restore } = {}) {
    const { data, error } = await getSession();
    if (error) throw new Error('로그인 상태를 확인할 수 없어요. 다시 로그인해 주세요.');
    const token = data.session?.access_token;
    const headers = { apikey: anonKey, 'Content-Type': mime };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (restore) {
      if (!token) throw new Error('보관 파일의 첨부를 불러오려면 관리자 계정으로 로그인해 주세요.');
      headers['X-Board-Restore'] = '1';
    } else if (adminKey) headers['X-Board-Admin'] = encodeURIComponent(adminKey);

    const res = await fetch(base + path, {
      method: 'POST', headers, body, credentials: 'omit', cache: 'no-store', redirect: 'error',
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('이 보드의 파일 접근 권한을 확인해 주세요.');
      if (res.status === 413) throw new Error('파일이 너무 커요. 25MB까지 올릴 수 있어요.');
      if (res.status === 415) throw new Error('이 종류의 파일은 올릴 수 없어요.');
      if (res.status === 429) throw new Error('요청이 많아요. 잠시 후 다시 시도해 주세요.');
      throw new Error('드라이브에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    return res.json();
  }

  // 승인 대기 중인 글이나 작성 중인 첨부만 잠시 서명한 주소로 표시해요.
  // 서버에 저장하거나 다른 사람에게 전송하는 자료에는 이 주소를 사용하지 않아요.
  function remember(url, preview) {
    if (!isFile(url) || typeof preview !== 'string' || !preview.startsWith(url + '?')) return false;
    previews.set(url, { src: preview, until: Date.now() + 12 * 60 * 1000 });
    return true;
  }
  function display(url) {
    const cached = previews.get(url);
    if (cached && cached.until > Date.now()) return cached.src;
    if (cached) previews.delete(url);
    return url;
  }
  function view(att) {
    if (!att || att.type === 'link' || att.type === 'poll') return att;
    const result = { ...att, url: display(att.url), thumb: display(att.thumb) };
    if (Array.isArray(att.items)) result.items = att.items.map(view);
    return result;
  }
  async function prepare(posts, token, adminKey) {
    const current = previews;
    const urls = new Set();
    for (const { attachment } of posts) {
      if (!attachment || attachment.type === 'link' || attachment.type === 'poll') continue;
      const items = Array.isArray(attachment.items) ? attachment.items : [];
      for (const item of [attachment, ...items]) {
        if (!item) continue;
        for (const url of [item.url, item.thumb]) if (isFile(url) && display(url) === url) urls.add(url);
      }
    }
    const pending = [...urls];
    let changed = false;
    async function worker() {
      while (pending.length && current === previews) {
        const url = pending.pop();
        try {
          const { preview } = await request('/preview', JSON.stringify({ url, token }), 'application/json', { adminKey });
          if (current === previews && remember(url, preview)) changed = true;
        } catch { /* 다음 실시간 동기화에서 다시 시도해요. */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
    return changed;
  }

  async function upload(board, blob, mime, options) {
    if (!board || board === 'restore') throw new Error('파일을 올릴 보드를 확인해 주세요.');
    if (!blob.size || blob.size > 25 * 1024 * 1024) throw new Error('비어 있지 않은 파일을 25MB까지 올릴 수 있어요.');
    const current = previews;
    const { url, preview } = await request('/upload?board=' + encodeURIComponent(board), blob, mime, options);
    if (!isFile(url)) throw new Error('파일 주소를 확인하지 못했어요.');
    if (current === previews) remember(url, preview);
    return url;
  }

  return { enabled, isFile, display, view, prepare, upload, clear() { previews = new Map(); } };
}
