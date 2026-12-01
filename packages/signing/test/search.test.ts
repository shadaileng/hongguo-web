import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlaybackIdentity } from '../src/device.js';
import {
  buildSignedSearchRequest,
  createSignedSearchClient,
  parseAppSearchResponse,
} from '../src/search.js';

const identity: PlaybackIdentity = Object.freeze({
  device_id: '1234567890123456789',
  iid: '2234567890123456789',
  cdid: 'synthetic-device',
});

function payload() {
  return {
    code: 0,
    search_tabs: [
      { tab_type: 7, data: [{ cell_name: '广告', video_data: [] }] },
      {
        tab_type: 11,
        has_more: true,
        search_id: 'sid-1',
        passback: 'pass-1',
        next_offset: 20,
        data: [
          { cell_name: '广告', video_data: [] },
          {
            cell_name: '',
            search_high_light: { title: { text: '全球死考 第一季' } },
            video_data: [
              {
                series_id: '7700000000000000001',
                title: '全球死考 第一季',
                cover: 'https://p3-novel.byteimg.com/cover.jpg',
                episode_cnt: 785,
                content_type: 1004,
              },
              {
                series_id: 'abc',
                title: 'bad',
                content_type: 1004,
              },
            ],
          },
          {
            cell_name: '全球死考 第二季',
            video_data: [
              {
                series_id: '7700000000000000002',
                cover: 'https://p3-novel.byteimg.com/heic.heic?x=1',
                episode_cnt: 120,
                content_type: 1004,
              },
            ],
          },
        ],
      },
    ],
  };
}

test('buildSignedSearchRequest targets the App search API with all signature headers', () => {
  const request = buildSignedSearchRequest({
    keyword: '全球死考',
    page: 1,
    identity,
    now: 1_700_000_000_000,
  });
  const url = new URL(request.url);

  assert.equal(url.hostname, 'api5-normal-sinfonlinea.fqnovel.com');
  assert.equal(url.pathname, '/reading/bookapi/search/tab/v');
  assert.equal(url.searchParams.get('tab_type'), '11');
  assert.equal(url.searchParams.get('version_name'), '7.2.2.32');
  assert.equal(request.init.method, 'GET');
  for (const header of ['x-argus', 'x-ladon', 'x-gorgon', 'x-helios', 'x-medusa']) {
    assert.ok(request.init.headers[header], `missing ${header}`);
  }
  assert.match(request.init.headers['x-gorgon'] ?? '', /^8404[0-9a-f]+$/);
});

test('parseAppSearchResponse filters ads and invalid rows', () => {
  const result = parseAppSearchResponse(payload(), 1);

  assert.equal(result.items.length, 2);
  assert.equal(result.items[0]?.seriesId, '7700000000000000001');
  assert.equal(result.items[0]?.title, '全球死考 第一季');
  assert.equal(result.items[0]?.episodeCount, 785);
  assert.equal(result.items[1]?.cover, '');
  assert.equal(result.hasMore, true);
});

test('createSignedSearchClient maps the raw response into a SearchResult', async () => {
  const client = createSignedSearchClient({
    device: {
      async get() { return identity; },
      async register() { return identity; },
      reset() {},
    },
    requester: async () => payload(),
  });

  const result = await client.search('全球死考', 1);
  assert.equal(result.items.length, 2);
  assert.equal(result.page, 1);
});
