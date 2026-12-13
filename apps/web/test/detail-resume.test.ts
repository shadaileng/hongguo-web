import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DramaDetail, Episode } from '@hongguo/core';
import { resumeEpisode } from '../src/schema/data-sources';

const SERIES_ID = '7700000000000000001';

function makeEpisode(index: number): Episode {
  return {
    vid: `v1_episode_${index}`,
    index,
    title: `第 ${index} 集`,
    seriesId: SERIES_ID,
    seriesTitle: '测试剧',
    cover: '',
    webAvailable: index <= 5,
  };
}

function makeDetail(count: number): DramaDetail {
  const episodes = Array.from({ length: count }, (_, i) => makeEpisode(i + 1));
  return {
    seriesId: SERIES_ID,
    title: '测试剧',
    cover: '',
    intro: '',
    tags: [],
    episodeLabel: '',
    announcedTotal: count,
    total: count,
    webAccessibleEpisodes: Math.min(count, 5),
    episodes,
    source: 'hongguo',
  };
}

test('无观看历史时播放第一集', () => {
  const result = resumeEpisode(makeDetail(6), 0);
  assert.equal(result?.vid, 'v1_episode_1');
  assert.equal(result?.index, 1);
  assert.equal(result?.label, '播放第一集');
  assert.equal(result?.resume, false);
});

test('有观看历史时继续播放记录的集数', () => {
  const result = resumeEpisode(makeDetail(6), 4);
  assert.equal(result?.vid, 'v1_episode_4');
  assert.equal(result?.index, 4);
  assert.equal(result?.label, '继续播放第 4 集');
  assert.equal(result?.resume, true);
});

test('历史集数超出当前剧集范围时回退第一集', () => {
  const result = resumeEpisode(makeDetail(5), 99);
  assert.equal(result?.vid, 'v1_episode_1');
  assert.equal(result?.label, '播放第一集');
  assert.equal(result?.resume, false);
});

test('无效历史集数按首播处理', () => {
  assert.equal(resumeEpisode(makeDetail(5), -3)?.resume, false);
  assert.equal(resumeEpisode(makeDetail(5), Number.NaN)?.resume, false);
});

test('暂无剧集数据时返回 null', () => {
  assert.equal(resumeEpisode(makeDetail(0), 3), null);
});
