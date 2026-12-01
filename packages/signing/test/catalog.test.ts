import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAppCatalogRequest, parseAppCatalogPayload } from '../src/catalog.js';

test('buildAppCatalogRequest targets the signed category endpoint', () => {
  const request = buildAppCatalogRequest({
    config: { reqScene: 'default', genre: 'short_play' },
    offset: 0,
    sessionId: '',
    now: 1_700_000_000_000,
  });
  const url = new URL(request.url);

  assert.equal(url.hostname, 'api5-normal-sinfonlineb.fqnovel.com');
  assert.equal(url.pathname, '/reading/distribution/category/landpage/v/');
  assert.equal(request.init.method, 'POST');
  for (const header of ['x-gorgon', 'x-medusa', 'x-ss-stub', 'x-khronos']) {
    assert.ok(request.init.headers[header], `missing ${header}`);
  }
});

test('parseAppCatalogPayload maps rows into DramaSummary items', () => {
  const result = parseAppCatalogPayload({
    code: 0,
    data: {
      has_more: true,
      next_offset: 50,
      session_id: 'sid',
      video_data: [
        {
          series_id: '7700000000000000001',
          title: '上新测试',
          cover: 'https://p3-reading-sign.fqnovelpic.com/novel-pic/abc123~tplv-heic:400:0.heic?x=1',
          episode_cnt: 12,
          tag_info: { text: '新剧' },
          sub_title_list: [{ content: '今日上新' }],
        },
        { series_id: 'bad', title: 'invalid' },
      ],
    },
  });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.seriesId, '7700000000000000001');
  assert.equal(result.items[0]?.episodeLabel, '今日上新');
  assert.equal(result.items[0]?.cover, 'https://p3-novel.byteimg.com/novel-pic/abc123~tplv-shrink:640:0.image');
  assert.equal(result.hasMore, true);
  assert.equal(result.nextOffset, 50);
});
