import assert from 'node:assert/strict';
import type { PlaySource } from '@hongguo/core';
import test from 'node:test';
import { failedRefreshEntry, type PlayEntry } from '../src/stores/play.ts';

const now = Date.now();

function source(expiresAt: number | null): PlaySource {
  return {
    url: '/api/media/token',
    vid: '7700000000000000001',
    quality: '1080p',
    width: 1920,
    height: 1080,
    codec: 'hevc',
    source: 'app',
    userAgent: null,
    referer: null,
    expiresAt,
  };
}

function entry(previous: PlaySource, loadedAt: number): PlayEntry {
  return { source: previous, loading: false, error: null, loadedAt, stale: false };
}

test('刷新失败但旧 token 仍有效时保留旧播放源并标记 stale', () => {
  const previous = source(now + 60_000);
  const result = failedRefreshEntry(entry(previous, now - 40_000), new Error('UPSTREAM'));

  assert.equal(result.source, previous);
  assert.equal(result.stale, true);
  assert.equal(result.error, 'UPSTREAM');
  assert.equal(result.loadedAt, now - 40_000, '保留旧时间戳，保证下次激活继续重试');
});

test('旧 token 已过期时刷新失败不返回旧源', () => {
  const previous = source(now - 1000);
  const result = failedRefreshEntry(entry(previous, now - 40_000), new Error('UPSTREAM'));

  assert.equal(result.source, null);
  assert.equal(result.stale, false);
  assert.equal(result.loadedAt, 0);
});

test('没有旧条目时刷新失败返回空源', () => {
  const result = failedRefreshEntry(undefined, 'boom');

  assert.equal(result.source, null);
  assert.equal(result.stale, false);
  assert.equal(result.error, 'boom');
  assert.equal(result.loadedAt, 0);
});
