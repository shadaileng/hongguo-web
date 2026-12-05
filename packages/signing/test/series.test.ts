import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import type { SignedHttpInit } from '../src/client.js';
import type { PlaybackDevice, PlaybackIdentity } from '../src/device.js';
import {
  buildSeriesFieldsRequest,
  createSignedSeriesFieldsClient,
  parseSeriesFieldsResponse,
  buildSeriesPlanRequest,
  createSignedSeriesPlanClient,
  parseSeriesPlanResponse,
} from '../src/series.js';

const IDS = ['7711182077240036377', '7712425747163384857'];
const identity: PlaybackIdentity = Object.freeze({
  device_id: '1234567890123456789',
  iid: '2234567890123456789',
  cdid: 'synthetic-device',
});

function fakeDevice(): PlaybackDevice {
  return {
    async get() {
      return identity;
    },
    async register() {
      return identity;
    },
    reset() {},
  };
}

function response() {
  return {
    code: 0,
    data: {
      [IDS[0]!]: {
        base_info: {
          episode_cnt: 112,
          series_title: '从小学三年级开始的完美人生2',
          series_cover: 'https://p3-reading-sign.fqnovelpic.com/cover.jpg',
          series_status: 1,
        },
      },
    },
  };
}

test('buildSeriesFieldsRequest signs a gzip body with raw numeric req_ids', () => {
  const now = 1_700_000_000_000;
  const request = buildSeriesFieldsRequest({ seriesIds: IDS, identity, now });
  const url = new URL(request.url);

  assert.equal(url.hostname, 'api5-normal-sinfonlineb.fqnovel.com');
  assert.equal(url.pathname, '/reading/distribution/book_pack_fields/select_panel_series/v1/');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.headers['Content-Encoding'], 'gzip');
  assert.equal(request.init.headers['User-Agent'], 'okhttp/4.12.0');
  assert.ok(request.init.headers['x-ss-stub']);

  const text = gunzipSync(request.init.body!).toString('utf8');
  assert.match(text, new RegExp(`"req_ids":\\[${IDS.join(',')}\\]`));
  assert.doesNotMatch(text, /"req_ids":\["/);
  const body = JSON.parse(text) as Record<string, any>;
  assert.equal(body.book_pack_channel, 'select_panel_series');
  assert.deepEqual(body.req_fields, ['episode_cnt', 'series_title', 'series_cover', 'series_status']);
  // JSON.parse turns the raw literal into an imprecise number: this proves the
  // wire body did not round-trip through Number (which would change the id).
  assert.notEqual(String(body.req_ids[0]), IDS[0]);
});

test('buildSeriesFieldsRequest validates, de-duplicates and caps ids', () => {
  assert.throws(
    () => buildSeriesFieldsRequest({ seriesIds: ['v1_token'], identity, now: 1 }),
    /INVALID_SERIES_ID/,
  );
  const many = Array.from({ length: 30 }, (_, index) => `${index + 1}`);
  const text = gunzipSync(
    buildSeriesFieldsRequest({ seriesIds: [...many, ...many], identity, now: 1 }).init.body!,
  ).toString('utf8');
  const body = JSON.parse(text) as { req_ids: number[] };
  assert.equal(body.req_ids.length, 20);
  assert.deepEqual(body.req_ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
});

test('parseSeriesFieldsResponse maps base_info and rejects business errors', () => {
  const entries = parseSeriesFieldsResponse(response());
  assert.deepEqual(entries, [
    {
      seriesId: IDS[0],
      title: '从小学三年级开始的完美人生2',
      cover: 'https://p3-reading-sign.fqnovelpic.com/cover.jpg',
      episodeCount: 112,
      seriesStatus: 1,
    },
  ]);
  assert.throws(() => parseSeriesFieldsResponse({ code: 200001 }), /BUSINESS_REJECTED/);
  assert.throws(() => parseSeriesFieldsResponse({ code: 0, data: {} }), /EMPTY_RESPONSE/);
});

test('signed series client sends the batch ids through the signed requester', async () => {
  let captured: SignedHttpInit | null = null;
  const client = createSignedSeriesFieldsClient({
    device: fakeDevice(),
    now: () => 1_700_000_000_000,
    async requester(_url, init) {
      captured = init;
      return response();
    },
  });

  const entries = await client.fetchSeriesFields(IDS);

  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.seriesId, IDS[0]);
  assert.ok(captured && captured.body);
  assert.match(gunzipSync(captured.body!).toString('utf8'), new RegExp(IDS[0]!));
});

function planPayload() {
  return {
    code: 0,
    data: [
      {
        cell_name: '系列剧',
        video_data: [
          { series_id: IDS[0], title: '从小学三年级开始的完美人生', cover: 'https://p3.test/a.jpg', episode_cnt: 112 },
          { series_id: IDS[1], title: '从小学三年级开始的完美人生2', cover: '', episode_cnt: 0 },
        ],
      },
    ],
  };
}

test('buildSeriesPlanRequest uses the getPlan path and serialized snake_case params', () => {
  const request = buildSeriesPlanRequest({ seriesId: IDS[1]!, identity, now: 1_700_000_000_000 });
  const url = new URL(request.url);

  assert.equal(url.hostname, 'api5-normal.fqnovel.com');
  assert.equal(url.pathname, '/reading/bookapi/plan/v');
  assert.equal(request.init.method, 'GET');
  assert.equal(url.searchParams.get('scene'), '10');
  assert.equal(url.searchParams.get('from'), 'series_short_play_info');
  assert.equal(url.searchParams.get('book_id'), IDS[1]);
  assert.equal(url.searchParams.get('filter_ids'), IDS[1]);
  assert.equal(url.searchParams.get('is_horizontal_screen'), 'false');
  assert.equal(url.searchParams.get('source'), null);
});

test('parseSeriesPlanResponse maps the 系列剧 cell into season entries', () => {
  const entries = parseSeriesPlanResponse(planPayload());
  assert.deepEqual(entries, [
    { seriesId: IDS[0], title: '从小学三年级开始的完美人生', cover: 'https://p3.test/a.jpg', episodeCount: 112 },
    { seriesId: IDS[1], title: '从小学三年级开始的完美人生2', cover: '', episodeCount: 0 },
  ]);
  assert.throws(() => parseSeriesPlanResponse({ code: 101116 }), /BUSINESS_REJECTED/);
  assert.throws(() => parseSeriesPlanResponse({ code: 0, data: {} }), /EMPTY_RESPONSE/);
});

test('signed series plan client returns the official season list', async () => {
  let path = '';
  const client = createSignedSeriesPlanClient({
    device: fakeDevice(),
    now: () => 1_700_000_000_000,
    async requester(url: string) {
      path = new URL(url).pathname;
      return planPayload();
    },
  });

  const entries = await client.listSeriesPlan(IDS[1]!);

  assert.equal(entries.length, 2);
  assert.equal(path, '/reading/bookapi/plan/v');
  assert.equal(entries[1]?.episodeCount, 0);
  await assert.rejects(() => client.listSeriesPlan('v1_token'), /INVALID_SERIES_ID/);
});
