import assert from 'node:assert/strict';
import test from 'node:test';
import { DATA_TTL_MS, isFreshEntry } from '../src/stores/cache-freshness.ts';

const now = 1_700_000_000_000;

test('页面激活时仍新鲜的条目直接复用', () => {
  assert.equal(isFreshEntry({ loadedAt: now - 1 }, false, now), true);
  assert.equal(isFreshEntry({ loadedAt: now - DATA_TTL_MS + 1 }, false, now), true);
});

test('超过 TTL 的条目被判为过期，触发后台刷新', () => {
  assert.equal(isFreshEntry({ loadedAt: now - DATA_TTL_MS }, false, now), false);
  assert.equal(isFreshEntry({ loadedAt: now - 60 * 60 * 1000 }, false, now), false);
});

test('手动刷新穿透缓存，即使条目仍新鲜', () => {
  assert.equal(isFreshEntry({ loadedAt: now }, true, now), false);
});

test('无有效时间戳的条目绝不复用', () => {
  assert.equal(isFreshEntry(undefined, false, now), false);
  assert.equal(isFreshEntry(null, false, now), false);
  assert.equal(isFreshEntry({}, false, now), false);
  assert.equal(isFreshEntry({ loadedAt: Number.NaN }, false, now), false);
  assert.equal(isFreshEntry({ loadedAt: now + 1000 }, false, now), false);
});
