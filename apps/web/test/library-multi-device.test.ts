import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { authApi, type LibrarySyncItem } from '../src/services/auth-api';
import { libraryLocalHash } from '../src/stores/library-hash';
import { parseLibraryPayload } from '../src/stores/library-merge';
import {
  resetLibrarySyncRuntime,
  useLibraryStore,
  type LibraryItem,
} from '../src/stores/library';
import { useAuthStore } from '../src/stores/auth';
import { pinia } from '../src/stores/pinia';

type CloudRow = LibrarySyncItem & { conflict?: boolean };

function browserStorage(deviceId: string): void {
  const data = new Map<string, string>([['hongguo.library.device-id', deviceId]]);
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

function openBrowser(deviceId: string) {
  browserStorage(deviceId);
  resetLibrarySyncRuntime();
  setActivePinia(createPinia());
  return useLibraryStore();
}

function login(): void {
  const auth = useAuthStore(pinia);
  auth.status = 'authenticated';
  auth.user = { id: 'u1', username: 'viewer', role: 'user', totpEnabled: false };
  auth.csrfToken = 'csrf';
}

function createBackend() {
  let version = 0;
  let serverSeq = 0;
  let serverTime = 1000;
  const rows = new Map<string, CloudRow>();

  function key(row: Pick<CloudRow, 'kind' | 'seriesId'>): string {
    return `${row.kind}:${row.seriesId}`;
  }

  function currentHash(): string {
    const favorites: LibraryItem[] = [];
    const history: LibraryItem[] = [];
    for (const row of rows.values()) {
      if (row.deletedAt) continue;
      const parsed = parseLibraryPayload(row.payload, row.seriesId);
      if (!parsed) continue;
      (row.kind === 'favorite' ? favorites : history).push(parsed);
    }
    return libraryLocalHash(favorites, history);
  }

  return {
    hash: currentHash,
    async push(_deviceId: string, items: LibrarySyncItem[]) {
      for (const item of items) {
        const existing = rows.get(key(item));
        if (existing && existing.updatedAt > item.updatedAt) continue;
        rows.set(key(item), { ...item });
        version += 1;
        serverSeq += 1;
        serverTime += 1;
      }
      return {
        ok: true,
        count: items.length,
        events: items.length,
        version,
        serverSeq,
        hash: currentHash(),
        serverTime,
      };
    },
    async pull(
      _deviceId: string,
      _since: number,
      requestedVersion?: number,
      requestedHash?: string,
      _serverSeq?: number,
      localHash?: string,
    ) {
      const current = currentHash();
      const localMatches = !localHash || localHash === current;
      if (requestedHash === current && localMatches) {
        return { unchanged: true, hash: current, serverSeq, version, items: [], serverTime };
      }
      if (requestedVersion === version && localMatches) {
        return { unchanged: true, hash: current, serverSeq, version, items: [], serverTime };
      }
      return {
        unchanged: false,
        hash: current,
        serverSeq,
        version,
        items: [...rows.values()].map((row) => ({
          kind: row.kind,
          seriesId: row.seriesId,
          payload: row.payload,
          updatedAt: row.updatedAt,
          deletedAt: row.deletedAt,
          conflict: row.conflict,
        })),
        serverTime,
      };
    },
  };
}

async function settle(store: ReturnType<typeof useLibraryStore>): Promise<void> {
  await store.flushPending();
  await store.syncFromCloud(false);
}

test('两个浏览器交替同步：新增双向传播，删除墓碑不复活，最终游标收敛', async () => {
  const backend = createBackend();
  mock.method(authApi, 'pushLibrary', async (
    deviceId: string,
    items: LibrarySyncItem[],
  ) => backend.push(deviceId, items));
  mock.method(authApi, 'pullLibrary', async (
    deviceId: string,
    since: number,
    version?: number,
    hash?: string,
    serverSeq?: number,
    localHash?: string,
  ) => backend.pull(deviceId, since, version, hash, serverSeq, localHash));

  const a = openBrowser('browser-a-device');
  login();
  await settle(a);
  assert.equal(a.libraryHash, backend.hash(), '首次同步写回云端 hash');

  a.toggleFavorite({ seriesId: 'fav-a', title: 'A 收藏' });
  a.addHistory({ seriesId: 'hist-a', title: 'A 历史' });
  await settle(a);

  const b = openBrowser('browser-b-device');
  await settle(b);
  assert.deepEqual(
    [b.favorites.map((item) => item.seriesId), b.history.map((item) => item.seriesId)],
    [['fav-a'], ['hist-a']],
    'B 首次同步获得 A 的写入',
  );

  b.toggleFavorite({ seriesId: 'fav-b', title: 'B 收藏' });
  b.addHistory({ seriesId: 'hist-b', title: 'B 历史' });
  await settle(b);
  await settle(a);
  assert.deepEqual(
    [a.favorites.map((item) => item.seriesId).sort(), a.history.map((item) => item.seriesId).sort()],
    [['fav-a', 'fav-b'], ['hist-a', 'hist-b']],
    'A 再次同步获得 B 的写入',
  );

  const rewatch = b.history.find((item) => item.seriesId === 'hist-a');
  assert.ok(rewatch);
  rewatch.addedAt = Math.max(
    rewatch.addedAt,
    a.history.find((item) => item.seriesId === 'hist-a')?.addedAt ?? 0,
  ) + 60_000;
  await b.pushChange('history', rewatch);
  await settle(b);
  await settle(a);
  assert.equal(
    a.history.find((item) => item.seriesId === 'hist-a')?.addedAt,
    rewatch.addedAt,
    '另一端重看同一剧集后，最近观看时间不应被旧副本拉回',
  );

  b.removeHistory('hist-a');
  await settle(b);
  await settle(a);
  assert.equal(a.history.some((item) => item.seriesId === 'hist-a'), false, '删除墓碑传播到 A');
  assert.equal(b.history.some((item) => item.seriesId === 'hist-a'), false, 'B 本地保持删除');

  a.toggleFavorite({ seriesId: 'fav-c', title: 'A 新收藏' });
  await settle(a);
  await settle(b);
  assert.equal(b.favorites.some((item) => item.seriesId === 'fav-c'), true, 'A 的后续写入继续传播到 B');
  assert.equal(a.libraryHash, backend.hash(), 'A 游标与云端收敛');
  assert.equal(b.libraryHash, backend.hash(), 'B 游标与云端收敛');
  assert.equal(a.libraryHash, b.libraryHash, '两端 hash 一致');

  mock.restoreAll();
});
