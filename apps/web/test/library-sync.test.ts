import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { authApi, type LibrarySyncItem } from '../src/services/auth-api';
import { useAuthStore } from '../src/stores/auth';
import { useLibraryStore } from '../src/stores/library';
import { pinia } from '../src/stores/pinia';

function stubStorage(): void {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
      removeItem: (key: string) => { data.delete(key); },
      clear: () => data.clear(),
    },
  });
}

function login(): void {
  const auth = useAuthStore(pinia);
  auth.status = 'authenticated';
  auth.user = { id: 'u1', username: 'viewer', role: 'user', totpEnabled: false };
  auth.csrfToken = 'csrf';
}

function guest(): void {
  const auth = useAuthStore(pinia);
  auth.status = 'guest';
  auth.user = null;
  auth.csrfToken = '';
}

test('同步使用每端唯一 deviceId 并持久化到本机', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  const devices: string[] = [];

  mock.method(authApi, 'pushLibrary', async (device: string, items: LibrarySyncItem[]) => {
    devices.push(device);
    return { ok: true, count: items.length, events: items.length, serverTime: 100 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({ items: [], serverTime: 100 }));

  library.addHistory({ seriesId: '7700000000000000009', title: '设备测试' });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.match(devices[0] ?? '', /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(localStorage.getItem('hongguo.library.device-id'), devices[0]);
  mock.restoreAll();
});

test('登录尚未完成时添加收藏会入队，登录后补传', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  guest();
  const pushed: LibrarySyncItem[] = [];

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    pushed.push(...items);
    return { ok: true, count: items.length, serverTime: 200 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({ items: [], serverTime: 200 }));

  library.toggleFavorite({ seriesId: 'dramabox:123', title: '外部剧' });
  assert.equal(library.pendingChanges.length, 1);
  assert.equal(pushed.length, 0, '未登录时不能发出请求');

  login();
  await library.syncFromCloud(true);

  assert.ok(pushed.some((item) => item.seriesId === 'dramabox:123'));
  assert.equal(library.pendingChanges.length, 0);
  mock.restoreAll();
});

test('上行失败时保留变更，下次同步重试', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  let attempts = 0;
  const pushed: LibrarySyncItem[] = [];

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    attempts += 1;
    if (attempts === 1) throw new Error('CSRF 校验失败');
    pushed.push(...items);
    return { ok: true, count: items.length, serverTime: 300 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({ items: [], serverTime: 300 }));

  library.addHistory({ seriesId: '7700000000000000001', title: '测试剧' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(library.pendingChanges.length, 1);
  assert.match(library.syncError, /CSRF/);

  const flushed = await library.flushPending();
  assert.equal(flushed.length, 1);
  assert.equal(library.pendingChanges.length, 0);
  assert.equal(pushed.length, 1);
  assert.equal(library.syncError, '');
  mock.restoreAll();
});

test('云端已有记录时仍补传本地独有条目', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.favorites = [{
    ...library.toItem({ seriesId: 'reelshort:abc:slug', title: '外部剧二' }),
    addedAt: 1,
  }];
  const pushed: LibrarySyncItem[] = [];

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    pushed.push(...items);
    return { ok: true, count: items.length, serverTime: 400 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({
    items: [{
      kind: 'favorite',
      seriesId: '1234567890123456789',
      payload: JSON.stringify({ title: '云端剧' }),
      updatedAt: 1,
      deletedAt: null,
    }],
    serverTime: 400,
  }));

  await library.syncFromCloud(true);

  assert.ok(pushed.some((item) => item.seriesId === 'reelshort:abc:slug'));
  assert.equal(library.pendingChanges.length, 0);
  mock.restoreAll();
});
