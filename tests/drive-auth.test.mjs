import { test } from 'node:test';
import assert from 'node:assert/strict';

// 네트워크에 연결하지 않고, 다른 탭의 로그아웃과 계정 전환을 재현한다.
test('드라이브는 현재 세션의 구글 연결만 사용한다', async () => {
  const storage = new Map([['cb-gtoken', JSON.stringify({ t: 'legacy', at: Date.now() })]]);
  let session = null;
  const client = { auth: { getSession: async () => ({ data: { session } }) } };
  globalThis.location = { search: '' };
  globalThis.window = {
    CLASS_BOARD_CONFIG: { supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' },
    supabase: { createClient: () => client },
  };
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: k => storage.delete(k),
  } });
  try {
    const { createApi } = await import('../web/js/api.js');
    const { auth } = createApi();
    await auth.user();
    assert.equal(await auth.googleToken(), null);
    assert.equal(storage.has('cb-gtoken'), false);
    session = { user: { id: 'one' }, provider_token: 'one-drive' };
    assert.equal(await auth.googleToken(), 'one-drive');
    session = { user: { id: 'two' } };
    assert.equal(await auth.googleToken(), null);
    session.provider_token = 'two-drive';
    assert.equal(await auth.googleToken(), 'two-drive');
    session = null;
    assert.equal(await auth.googleToken(), null);
    assert.equal(storage.has('cb-gtoken'), false);
  } finally {
    delete globalThis.window;
    delete globalThis.location;
    delete globalThis.sessionStorage;
  }
});
