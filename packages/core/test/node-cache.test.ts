import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createSqliteCache } from '../src/node-cache.js';

test('SQLite cache stores JSON values, expires them and supports delete/clear', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hongguo-cache-'));
  const file = path.join(dir, 'cache.db');
  let clock = 1_000_000;
  const cache = createSqliteCache(file, () => clock);
  try {
    assert.equal(cache.get('missing'), undefined);
    cache.set('a', { value: [1, 2, 3] }, 1000);
    assert.deepEqual(cache.get('a'), { value: [1, 2, 3] });

    clock += 1001;
    assert.equal(cache.get('a'), undefined, 'expired entry is removed');

    cache.set('b', 'value', 5000);
    cache.delete('b');
    assert.equal(cache.get('b'), undefined);

    cache.set('c', 1, 5000);
    cache.set('d', 2, 5000);
    cache.clear();
    assert.equal(cache.get('c'), undefined);
    assert.equal(cache.get('d'), undefined);
  } finally {
    cache.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SQLite cache survives a new handle on the same file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hongguo-cache-'));
  const file = path.join(dir, 'cache.db');
  const first = createSqliteCache(file, () => 0);
  first.set('persisted', { ok: true }, 60_000);
  first.close();

  const second = createSqliteCache(file, () => 0);
  try {
    assert.deepEqual(second.get('persisted'), { ok: true });
  } finally {
    second.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
