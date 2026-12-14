import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { reactive } from 'vue';
import { dataSources } from '../src/schema/data-sources';
import { authApi, type LibrarySyncItem } from '../src/services/auth-api';
import { useAuthStore } from '../src/stores/auth';
import { LIBRARY_SYNC_EVENT, useLibraryStore } from '../src/stores/library';
import { pinia } from '../src/stores/pinia';

function stubStorage(): void {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
      removeItem: (key: string) => data.delete(key),
      clear: () => data.clear(),
    },
  });
}

test('library.read 返回实时 getter，后台同步后页面数据自动更新', async () => {
  stubStorage();
  const dispatchEvent = mock.fn();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { dispatchEvent },
  });
  const library = useLibraryStore(pinia);
  const auth = useAuthStore(pinia);
  auth.status = 'authenticated';
  auth.user = { id: 'u1', username: 'viewer', role: 'user', totpEnabled: false };
  auth.csrfToken = 'csrf';
  library.favorites = [];
  library.history = [];

  const page = reactive<{ data: Record<string, unknown> }>({ data: {} });
  page.data.library = await dataSources['library.read']({ tab: 'history' });
  const items = () => (page.data.library as { history: { items: Array<{ seriesId: string }> } }).history.items;

  assert.equal(items().length, 0);

  mock.method(authApi, 'pushLibrary', async (_device: string, entries: LibrarySyncItem[]) => ({
    ok: true,
    count: entries.length,
    events: entries.length,
    version: 8,
    serverTime: 700,
  }));
  mock.method(authApi, 'pullLibrary', async () => ({
    items: [{
      kind: 'history',
      seriesId: 'from-cloud',
      payload: JSON.stringify({ title: '云端新历史', addedAt: 600 }),
      updatedAt: 600,
      deletedAt: null,
    }],
    serverTime: 700,
  }));

  await library.syncFromCloud(true);

  assert.equal(items()[0]?.seriesId, 'from-cloud', '后台拉取完成后页面快照应自动反映新记录');
  assert.ok(
    dispatchEvent.mock.calls.some((call) => (call.arguments[0] as Event)?.type === LIBRARY_SYNC_EVENT),
    '同步完成应发出页面重载信号',
  );
  mock.restoreAll();
});
