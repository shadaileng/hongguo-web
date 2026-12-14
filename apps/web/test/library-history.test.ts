import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { authApi, type LibrarySyncItem } from '../src/services/auth-api';
import { useAuthStore } from '../src/stores/auth';
import { useLibraryStore } from '../src/stores/library';
import { pinia } from '../src/stores/pinia';

const STORAGE_KEY = 'hongguo.library.v1';

function stubStorage(): Map<string, string> {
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
  return data;
}

test('添加历史时保存最后播放集数并持久化', () => {
  const data = stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();

  library.addHistory({ seriesId: '7700000000000000001', title: '测试剧', lastEpisodeIndex: 7 });

  assert.equal(library.history[0]?.lastEpisodeIndex, 7);
  const raw = JSON.parse(data.get(STORAGE_KEY) ?? '{}');
  assert.equal(raw.history[0]?.lastEpisodeIndex, 7);
});

test('最后播放集数随云端同步往返', async () => {
  stubStorage();
  setActivePinia(createPinia());
  const library = useLibraryStore();
  const auth = useAuthStore(pinia);
  auth.status = 'authenticated';
  auth.user = { id: 'u1', username: 'viewer', role: 'user', totpEnabled: false };
  auth.csrfToken = 'csrf';
  const pushed: LibrarySyncItem[] = [];

  mock.method(authApi, 'pushLibrary', async (_device: string, items: LibrarySyncItem[]) => {
    pushed.push(...items);
    return { ok: true, count: items.length, events: items.length, version: 1, serverTime: 1 };
  });
  mock.method(authApi, 'pullLibrary', async () => ({
    items: [{
      kind: 'history',
      seriesId: '7700000000000000002',
      payload: JSON.stringify({ title: '云端剧', lastEpisodeIndex: 12 }),
      updatedAt: 1,
      deletedAt: null,
    }],
    serverTime: 1,
  }));

  library.addHistory({ seriesId: '7700000000000000001', title: '本地剧', lastEpisodeIndex: 3 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(pushed.some((item) => JSON.parse(item.payload ?? '{}').lastEpisodeIndex === 3));

  library.history = [];
  await library.syncFromCloud(false);
  assert.equal(library.history[0]?.lastEpisodeIndex, 12);
  mock.restoreAll();
});
