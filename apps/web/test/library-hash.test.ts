import assert from 'node:assert/strict';
import { test } from 'node:test';
import { libraryLocalHash } from '../src/stores/library-hash';
import type { LibraryItem } from '../src/stores/library';

function item(seriesId: string, overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    seriesId,
    title: '测试剧',
    cover: '',
    episodeCount: 0,
    tags: ['hongguo'],
    episodeLabel: '',
    completionStatus: 'unknown',
    publishedAt: null,
    rank: null,
    heat: '',
    url: '',
    addedAt: 1,
    updatedAt: 100,
    ...overrides,
  };
}

test('libraryLocalHash matches MD5 of canonical empty snapshot', () => {
  assert.equal(libraryLocalHash([], []), 'd751713988987e9331980363e24189ce');
});

test('libraryLocalHash ignores write metadata and detects logical changes', () => {
  const base = libraryLocalHash([], [item('s1')]);
  assert.equal(base, 'b253d2d56c744a4f0fcc640c58579f58', '应与服务端 librarySnapshotHash 一致');
  assert.equal(base, libraryLocalHash([], [item('s1', { updatedAt: 999 })]));
  assert.notEqual(base, libraryLocalHash([], [item('s1', { title: '另一个标题' })]));
  assert.notEqual(base, libraryLocalHash([item('s1')], []), 'kind 不同 hash 应不同');
});
