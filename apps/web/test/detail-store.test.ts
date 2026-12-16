import assert from 'node:assert/strict';
import type { DramaDetail } from '@hongguo/core';
import { createPinia, setActivePinia } from 'pinia';
import test from 'node:test';
import { reconcileDetail, useDetailStore } from '../src/stores/detail.ts';

function detail(count: number, fallback?: string): DramaDetail {
  return {
    seriesId: '7700000000000000001',
    title: '测试剧',
    cover: '',
    intro: '',
    tags: [],
    episodeLabel: '',
    announcedTotal: 311,
    total: count,
    webAccessibleEpisodes: 5,
    episodes: Array.from({ length: count }, (_, index) => ({
      vid: `100${index + 1}`,
      index: index + 1,
      title: '',
      seriesId: '7700000000000000001',
      seriesTitle: '测试剧',
      cover: '',
      webAvailable: true,
    })),
    source: 'web',
    ...(fallback ? { episodeListFallback: fallback } : {}),
  };
}

test('5 集降级结果不覆盖已缓存的完整集数', () => {
  const full = detail(311);
  const degraded = detail(5, '官方全集列表暂不可用（EMPTY_RESPONSE），当前仅显示公开可见集数');

  const result = reconcileDetail(degraded, full);

  assert.equal(result.keptFullList, true);
  assert.equal(result.detail.episodes.length, 311);
  assert.match(result.detail.episodeListFallback ?? '', /EMPTY_RESPONSE/);
});

test('上游恢复后的完整列表正常替换旧缓存', () => {
  const restored = detail(311);
  const result = reconcileDetail(restored, detail(311));

  assert.equal(result.keptFullList, false);
  assert.equal(result.detail, restored);
});

test('peek 返回过期缓存并按来源与剧集隔离', () => {
  setActivePinia(createPinia());
  const store = useDetailStore();
  const cached = detail(311);
  store.entries['hongguo:7700000000000000001'] = {
    detail: cached,
    loading: false,
    error: 'UPSTREAM',
    loadedAt: 0,
  };

  assert.deepEqual(store.peek('7700000000000000001'), cached);
  assert.equal(store.peek('7700000000000000001', 'dramabox'), null);
  assert.equal(store.peek('7700000000000000002'), null);
  assert.equal(store.peek(''), null);
});

test('不同剧集的旧集数不会被复用', () => {
  const other = detail(311);
  other.seriesId = '7700000000000000002';

  const result = reconcileDetail(detail(5), other);

  assert.equal(result.keptFullList, false);
  assert.equal(result.detail.episodes.length, 5);
});
