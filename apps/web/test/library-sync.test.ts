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
    return { ok: true, count: items.length, events: items.length, version: 1, serverTime: 100 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({ items: [], serverTime: 100 }));

  library.addHistory({ seriesId: '7700000000000000009', title: '设备测试' });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.match(devices[0] ?? '', /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(localStorage.getItem('hongguo.library.device-id'), devices[0]);
  mock.restoreAll();
});

test('全量同步应用云端墓碑，不把本地旧记录补传复活', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.history = [{ ...library.toItem({ seriesId: 'gone', title: '已删除' }), addedAt: 1 }];
  const pushed: LibrarySyncItem[] = [];

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    pushed.push(...items);
    return { ok: true, count: items.length, events: items.length, version: 2, serverTime: 500 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({
    items: [{
      kind: 'history',
      seriesId: 'gone',
      payload: '{}',
      updatedAt: 400,
      deletedAt: 400,
    }],
    serverTime: 500,
  }));

  await library.syncFromCloud(true);

  assert.equal(library.history.length, 0, '云端墓碑必须删除本地旧记录');
  assert.ok(!pushed.some((item) => item.seriesId === 'gone'), '删除过的记录不能被补传复活');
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
    return { ok: true, count: items.length, events: items.length, version: 1, serverTime: 200 };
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
    return { ok: true, count: items.length, events: items.length, version: 1, serverTime: 300 };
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
    return { ok: true, count: items.length, events: items.length, version: 1, serverTime: 400 };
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

test('版本相同时跳过合并、本地写入与页面重载通知', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryVersion = 7;
  library.history = [{ ...library.toItem({ seriesId: 'local', title: '本地记录' }), addedAt: 1 }];
  let pulledVersion = -1;
  const dispatchEvent = mock.fn();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent } });

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => ({
    ok: true,
    count: items.length,
    events: items.length,
    version: 7,
    serverTime: 800,
  }));
  mock.method(authApi, 'pullLibrary', async (_device: string, _since: number, version?: number) => {
    pulledVersion = version ?? -1;
    return { unchanged: true, version: 7, items: [], serverTime: 800 };
  });

  await library.syncFromCloud(false);

  assert.equal(pulledVersion, 7, '非 force 应按本地版本请求');
  assert.equal(library.history[0]?.seriesId, 'local', '未变化时不改本地数据');
  assert.equal(dispatchEvent.mock.calls.length, 0, '未变化时不通知页面重载');
  mock.restoreAll();
});

test('version 回退路径也发送 localHash，unchanged 时写回云端游标', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryVersion = 0;
  library.libraryHash = '';
  library.lastServerSeq = 0;
  let sentLocalHash = '';

  mock.method(authApi, 'pullLibrary', async (
    _device: string,
    _since: number,
    _version?: number,
    _hash?: string,
    _serverSeq?: number,
    localHash?: string,
  ) => {
    sentLocalHash = localHash ?? '';
    return {
      unchanged: true,
      hash: 'd751713988987e9331980363e24189ce',
      serverSeq: 0,
      version: 0,
      items: [],
      serverTime: 900,
    };
  });

  await library.syncFromCloud(false);

  assert.equal(sentLocalHash, 'd751713988987e9331980363e24189ce', 'version 回退也要发送本地 hash');
  assert.equal(library.libraryHash, 'd751713988987e9331980363e24189ce', 'unchanged 也要写入云端 hash');
  assert.equal(library.lastServerSeq, 0);
  mock.restoreAll();
});

test('版本不同时拉取最新快照并更新本地版本', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryVersion = 7;
  const dispatchEvent = mock.fn();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent } });

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => ({
    ok: true,
    count: items.length,
    events: items.length,
    version: 9,
    serverTime: 900,
  }));
  mock.method(authApi, 'pullLibrary', async () => ({
    unchanged: false,
    version: 9,
    items: [{
      kind: 'history',
      seriesId: 'cloud-item',
      payload: JSON.stringify({ title: '云端记录', addedAt: 800 }),
      updatedAt: 800,
      deletedAt: null,
    }],
    serverTime: 900,
  }));

  await library.syncFromCloud(true);

  assert.equal(library.libraryVersion, 9);
  assert.equal(library.history[0]?.seriesId, 'cloud-item');
  assert.equal(dispatchEvent.mock.calls.length, 1, '有变化才通知页面重载');
  mock.restoreAll();
});

test('本地写入不推进版本，后续拉取仍能看到其他设备的变更', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryVersion = 0;
  library.favorites = [];
  library.history = [];
  let pulledVersion = -1;

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => ({
    ok: true,
    count: items.length,
    events: items.length,
    version: 7,
    serverTime: 1000,
  }));
  mock.method(authApi, 'pullLibrary', async (_device: string, _since: number, version?: number) => {
    pulledVersion = version ?? -1;
    return {
      unchanged: false,
      version: 7,
      items: [{
        kind: 'favorite',
        seriesId: 'other-device-item',
        payload: JSON.stringify({ title: '其他设备写入', addedAt: 900 }),
        updatedAt: 900,
        deletedAt: null,
      }],
      serverTime: 1000,
    };
  });

  library.addHistory({ seriesId: 'local-item', title: '本地写入' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(library.libraryVersion, 0, '写入响应不能推进本地版本');

  await library.syncFromCloud(false);

  assert.equal(pulledVersion, 0, '非 force 拉取仍应携带写入前的版本');
  assert.equal(library.libraryVersion, 7, '只有拉取合并后才推进版本');
  assert.ok(library.favorites.some((item) => item.seriesId === 'other-device-item'), '其他设备变更必须被拉取到');
  assert.ok(library.history.some((item) => item.seriesId === 'local-item'), '本地写入仍保留');
  mock.restoreAll();
});

test('旧实现留下的本地版本号被重置，避免一直 unchanged', () => {
  stubStorage();
  localStorage.setItem('hongguo.library.v1', JSON.stringify({
    favorites: [],
    history: [],
    libraryVersion: 9,
    libraryHash: '0123456789abcdef0123456789abcdef',
    lastServerSeq: 8,
  }));
  localStorage.setItem('hongguo.library.version-epoch', '1');
  setActivePinia(createPinia());

  const library = useLibraryStore();

  assert.equal(library.libraryVersion, 0, '旧纪元的版本号必须清零以触发一次全量拉取');
  assert.equal(library.libraryHash, '', '旧纪元的 hash 必须清空');
  assert.equal(library.lastServerSeq, 0, '旧纪元的序号必须清零');
});

test('hash 相同时跳过合并与页面通知', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryHash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  library.lastServerSeq = 3;
  library.history = [{ ...library.toItem({ seriesId: 'local', title: '本地' }), addedAt: 1 }];
  let sentHash = '';
  let sentSeq = -1;
  const dispatchEvent = mock.fn();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent } });

  mock.method(authApi, 'pullLibrary', async (
    _device: string,
    _since: number,
    _version?: number,
    hash?: string,
    serverSeq?: number,
  ) => {
    sentHash = hash ?? '';
    sentSeq = serverSeq ?? -1;
    return {
      unchanged: true,
      hash: library.libraryHash,
      serverSeq: 3,
      items: [],
      serverTime: 1100,
    };
  });

  await library.syncFromCloud(false);

  assert.equal(sentHash, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(sentSeq, 3);
  assert.equal(library.history.length, 1, '未变化时不改本地数据');
  assert.equal(dispatchEvent.mock.calls.length, 0);
  mock.restoreAll();
});

test('写入不推进 hash/serverSeq，拉取后才推进', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryHash = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  library.lastServerSeq = 3;
  library.favorites = [];
  library.history = [];
  let sentHash = '';
  let sentSeq = -1;

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => ({
    ok: true,
    count: items.length,
    events: items.length,
    version: 9,
    deviceSeq: 5,
    serverSeq: 9,
    hash: 'cccccccccccccccccccccccccccccccc',
    serverTime: 1200,
  }));
  mock.method(authApi, 'pullLibrary', async (
    _device: string,
    _since: number,
    _version?: number,
    hash?: string,
    serverSeq?: number,
  ) => {
    sentHash = hash ?? '';
    sentSeq = serverSeq ?? -1;
    return {
      unchanged: false,
      hash: 'dddddddddddddddddddddddddddddddd',
      serverSeq: 6,
      items: [{
        kind: 'history',
        seriesId: 'remote',
        payload: JSON.stringify({ title: '远端', addedAt: 900 }),
        updatedAt: 900,
        deletedAt: null,
      }],
      serverTime: 1200,
    };
  });

  library.addHistory({ seriesId: 'local', title: '本地' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(library.libraryHash, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '写入响应不推进 hash');
  assert.equal(library.lastServerSeq, 3, '写入响应不推进服务端序号');

  await library.syncFromCloud(false);

  assert.equal(sentHash, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '拉取仍携带写入前 hash');
  assert.equal(sentSeq, 3, '拉取仍携带写入前序号');
  assert.equal(library.libraryHash, 'dddddddddddddddddddddddddddddddd');
  assert.equal(library.lastServerSeq, 6);
  assert.ok(library.history.some((item) => item.seriesId === 'remote'));
  mock.restoreAll();
});

test('本地 hash 分叉时，本地独有记录仍会被补传', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  login();
  library.libraryHash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  library.lastServerSeq = 5;
  library.history = [{ ...library.toItem({ seriesId: 'local-only', title: '本地独有' }), addedAt: 1 }];
  const pushed: LibrarySyncItem[] = [];
  let sawLocalHash = false;

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    pushed.push(...items);
    return {
      ok: true,
      count: items.length,
      events: items.length,
      version: 1,
      deviceSeq: 1,
      serverSeq: 1,
      hash: 'newhash',
      serverTime: 1300,
    };
  });
  mock.method(authApi, 'pullLibrary', async (
    _device: string,
    _since: number,
    version?: number,
    hash?: string,
    serverSeq?: number,
    localHash?: string,
  ) => {
    sawLocalHash = Boolean(localHash);
    assert.equal(hash, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '仍携带已保存的云端 hash');
    return {
      unchanged: false,
      hash: 'd751713988987e9331980363e24189ce',
      serverSeq: 0,
      version: 0,
      items: [],
      serverTime: 1300,
    };
  });

  await library.syncFromCloud(false);

  assert.equal(sawLocalHash, true, '必须携带本地快照 hash 供服务端检测分叉');
  assert.ok(pushed.some((item) => item.seriesId === 'local-only'), '本地独有记录必须补传到服务端');
  assert.ok(library.history.some((item) => item.seriesId === 'local-only'), '合并后本地记录仍保留');
  mock.restoreAll();
});
