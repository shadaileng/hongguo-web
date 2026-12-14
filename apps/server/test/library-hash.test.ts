import assert from 'node:assert/strict';
import test from 'node:test';
import { librarySnapshotHash, stableStringify } from '../src/user/library-hash.js';
import type { LibraryItemRow } from '../src/user/types.js';

function row(overrides: Partial<LibraryItemRow> = {}): LibraryItemRow {
  return {
    kind: 'history',
    seriesId: 's1',
    payload: JSON.stringify({ title: 'A', addedAt: 1 }),
    updatedAt: 100,
    deletedAt: null,
    revision: 1,
    ...overrides,
  };
}

test('stableStringify sorts object keys deterministically', () => {
  assert.equal(stableStringify({ b: 2, a: 1 }), stableStringify({ a: 1, b: 2 }));
  assert.equal(stableStringify([{ b: 2, a: 1 }]), stableStringify([{ a: 1, b: 2 }]));
});

test('librarySnapshotHash ignores write-time metadata', () => {
  const left = librarySnapshotHash([row()]);
  const right = librarySnapshotHash([row({ updatedAt: 999, revision: 7 })]);
  assert.equal(left, right, 'updatedAt/revision 不应改变内容 hash');
});

test('librarySnapshotHash ignores tombstones and payload write metadata', () => {
  const base = librarySnapshotHash([row()]);
  assert.equal(
    librarySnapshotHash([row({ deletedAt: 200 })]),
    'd751713988987e9331980363e24189ce',
    '墓碑行不参与逻辑快照 hash',
  );
  assert.notEqual(base, librarySnapshotHash([row({ deletedAt: 200 })]));
  assert.equal(
    base,
    librarySnapshotHash([row({ payload: JSON.stringify({ title: 'A', addedAt: 1, updatedAt: 999, clientUpdatedAt: 999 }) })]),
    'payload 中的写入元数据不改变 hash',
  );
});

test('librarySnapshotHash changes on logical content', () => {
  const base = librarySnapshotHash([row()]);
  assert.notEqual(base, librarySnapshotHash([row({ payload: JSON.stringify({ title: 'B', addedAt: 1 }) })]));
  assert.notEqual(base, librarySnapshotHash([row(), row({ seriesId: 's2' })]));
});

test('librarySnapshotHash is order-independent', () => {
  const a = row({ seriesId: 'a' });
  const b = row({ seriesId: 'b', kind: 'favorite' });
  assert.equal(librarySnapshotHash([a, b]), librarySnapshotHash([b, a]));
});
