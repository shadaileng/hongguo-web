import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LibraryItem } from '../src/stores/library';
import {
  libraryItemOf,
  mergeLibrarySnapshots,
  sortForDisplay,
  toCloudPayload,
  type CloudLibraryRow,
} from '../src/stores/library-merge';

function item(seriesId: string, overrides: Partial<LibraryItem> = {}): LibraryItem {
  const base = libraryItemOf({ seriesId, title: seriesId, addedAt: 100, tags: ['hongguo'] });
  assert.ok(base);
  return { ...base, ...overrides };
}

function row(
  seriesId: string,
  payload: Record<string, unknown>,
  overrides: Partial<CloudLibraryRow> = {},
): CloudLibraryRow {
  return {
    kind: 'history',
    seriesId,
    payload: JSON.stringify(payload),
    updatedAt: 200,
    deletedAt: null,
    ...overrides,
  };
}

test('云端与本地条目取并集，不受 100/30 上限截断', () => {
  const localFavorites = Array.from({ length: 110 }, (_, index) => item(`fav-${index}`));
  const merged = mergeLibrarySnapshots(
    { favorites: localFavorites, history: [] },
    [row('cloud-history', { title: '云端剧' })],
    new Set(),
  );
  assert.equal(merged.favorites.length, 110);
  assert.equal(merged.history.length, 1);
  assert.equal(merged.history[0]?.seriesId, 'cloud-history');
});

test('历史字段级合并：进度取最大、最近观看时间取最新、非空封面保留', () => {
  const merged = mergeLibrarySnapshots(
    {
      favorites: [],
      history: [item('s1', { addedAt: 300, episodeCount: 12, cover: '', lastEpisodeIndex: 5 })],
    },
    [row('s1', { title: 's1', addedAt: 100, episodeCount: 30, cover: 'new-cover', lastEpisodeIndex: 12 }, {
      conflict: true,
    })],
    new Set(),
  );
  const result = merged.history[0];
  assert.equal(result?.lastEpisodeIndex, 12, '观看进度不倒退');
  assert.equal(result?.addedAt, 300, '历史记录不能因另一端旧副本回到更早分组');
  assert.equal(result?.episodeCount, 30);
  assert.equal(result?.cover, 'new-cover');
  assert.equal(result?.conflict, true);
});

test('收藏字段级合并仍保留最早加入时间', () => {
  const merged = mergeLibrarySnapshots(
    { favorites: [item('fav-1', { addedAt: 300 })], history: [] },
    [row('fav-1', { title: 'fav-1', addedAt: 100 }, { kind: 'favorite' })],
    new Set(),
  );
  assert.equal(merged.favorites[0]?.addedAt, 100);
});

test('墓碑删除本地条目，但本次已上行的同键变更不被复活', () => {
  const local = { favorites: [], history: [item('s1')] };
  const removed = mergeLibrarySnapshots(local, [row('s1', {}, { deletedAt: 400 })], new Set());
  assert.equal(removed.history.length, 0);

  const kept = mergeLibrarySnapshots(local, [row('s1', {}, { deletedAt: 400 })], new Set(['history:s1']));
  assert.equal(kept.history.length, 1);
});

test('本地独有条目进入补传列表，payload 含客户端时间与来源', () => {
  const merged = mergeLibrarySnapshots(
    { favorites: [item('local-only', { tags: ['dramabox'] })], history: [] },
    [],
    new Set(),
  );
  assert.equal(merged.missing.length, 1);
  assert.equal(merged.missing[0]?.kind, 'favorite');
  const payload = JSON.parse(merged.missing[0]?.payload ?? '{}') as Record<string, unknown>;
  assert.equal(payload.source, 'dramabox');
  assert.equal(typeof payload.clientUpdatedAt, 'number');
});

test('展示排序按加入时间倒序，状态顺序不被修改', () => {
  const items = [item('old', { addedAt: 1 }), item('new', { addedAt: 2 })];
  const displayed = sortForDisplay(items).map((row) => row.seriesId);
  assert.deepEqual(displayed, ['new', 'old']);
  assert.equal(items[0]?.seriesId, 'old');
  assert.match(toCloudPayload(items[0] ?? item('fallback')), /clientUpdatedAt/);
});
