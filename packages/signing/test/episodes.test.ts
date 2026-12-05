import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { preserveLargeIntegers, type SignedHttpInit } from '../src/client.js';
import {
  buildEpisodeListRequest,
  createSignedEpisodeListClient,
  parseSignedEpisodeList,
} from '../src/episodes.js';
import type { PlaybackDevice, PlaybackIdentity } from '../src/device.js';

const SERIES = '7711182077240036377';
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

function payload(overrides: Record<string, unknown> = {}) {
  return {
    code: 0,
    data: {
      video_data: {
        series_id: SERIES,
        series_title: '全球死考三季',
        series_cover: 'https://p3-novel.byteimg.com/cover.jpg',
        series_intro: '简介',
        episode_cnt: 3,
        video_list: [
          { vid: '7700000000000000002', vid_index: 3, title: 'C' },
          { vid: '7700000000000000000', vid_index: 1, title: 'A', disable_play: true },
          { vid: '7700000000000000001', vid_index: 2, title: 'B', cover_url: 'https://x.test/b.jpg' },
        ],
        ...overrides,
      },
    },
  };
}

test('buildEpisodeListRequest signs a gzip detail body for the App endpoint', () => {
  const now = 1_700_000_000_000;
  const request = buildEpisodeListRequest({ seriesId: SERIES, identity, now });
  const url = new URL(request.url);

  assert.equal(url.hostname, 'api5-normal-sinfonlineb.fqnovel.com');
  assert.equal(url.pathname, '/novel/player/video_detail/v1/');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.headers['Content-Encoding'], 'gzip');
  assert.equal(request.init.headers['User-Agent'], 'okhttp/4.12.0');
  assert.ok(request.init.headers['x-ss-stub']);
  assert.ok(request.init.body);

  const body = JSON.parse(gunzipSync(request.init.body!).toString('utf8')) as Record<string, any>;
  assert.equal(body.series_id, SERIES);
  assert.equal(body.biz_param.video_id_type, 1);
  assert.equal(body.biz_param.source, 4);
});

test('parseSignedEpisodeList sorts by vid_index and marks disabled episodes', () => {
  const list = parseSignedEpisodeList(payload(), SERIES);

  assert.equal(list.seriesId, SERIES);
  assert.deepEqual(
    list.episodes.map((episode) => episode.index),
    [1, 2, 3],
  );
  assert.equal(list.episodes[0]?.locked, true);
  assert.equal(list.episodes[2]?.vid, '7700000000000000002');
  assert.equal(list.episodes[1]?.cover, 'https://x.test/b.jpg');
});

test('parseSignedEpisodeList rejects mismatches, duplicates and short lists', () => {
  assert.throws(() => parseSignedEpisodeList(payload(), '7700000000000000000'), /SERIES_MISMATCH/);
  assert.throws(
    () =>
      parseSignedEpisodeList(
        payload({
          video_list: [
            { vid: '7700000000000000000', vid_index: 1 },
            { vid: '7700000000000000000', vid_index: 2 },
          ],
          episode_cnt: 2,
        }),
        SERIES,
      ),
    /INVALID_RESPONSE/,
  );
  assert.throws(
    () =>
      parseSignedEpisodeList(
        payload({
          episode_cnt: 4,
          video_list: [{ vid: '7700000000000000000', vid_index: 1 }],
        }),
        SERIES,
      ),
    /INCOMPLETE_LIST/,
  );
  assert.throws(() => parseSignedEpisodeList({ code: 110001 }, SERIES), /BUSINESS_REJECTED/);
});

test('parseSignedEpisodeList accepts the nested preload response shape', () => {
  const flat = payload();
  const nested = { code: 0, data: { [SERIES]: { video_data: flat.data.video_data } } };

  const list = parseSignedEpisodeList(nested, SERIES);
  assert.equal(list.episodes.length, 3);
  assert.equal(list.episodes[1]?.vid, '7700000000000000001');
});

test('signed episode client falls back to the preload route on an empty response', async () => {
  const calls: string[] = [];
  const flat = payload();
  const nested = { code: 0, data: { [SERIES]: { video_data: flat.data.video_data } } };
  const client = createSignedEpisodeListClient({
    device: fakeDevice(),
    now: () => 1_700_000_000_000,
    async requester(url: string, _init: SignedHttpInit) {
      calls.push(new URL(url).pathname);
      if (calls.length === 1) throw new Error('EMPTY_RESPONSE');
      return nested;
    },
  });

  const list = await client.fetchEpisodeList(SERIES);

  assert.equal(list.episodes.length, 3);
  assert.deepEqual(calls, [
    '/novel/player/video_detail/v1/',
    '/novel/player/multi_video_detail/preload/v1',
  ]);
});

test('signed episode client rejects invalid ids and reports a final failure', async () => {
  const client = createSignedEpisodeListClient({
    device: fakeDevice(),
    sleep: async () => {},
    requester: async () => {
      throw new Error('EMPTY_RESPONSE');
    },
  });

  await assert.rejects(() => client.fetchEpisodeList('v1_token'), /INVALID_SERIES_ID/);
  await assert.rejects(() => client.fetchEpisodeList(SERIES), /EMPTY_RESPONSE/);
});

test('signed episode client rotates the anonymous identity once on business rejection', async () => {
  const rotated: PlaybackIdentity = {
    ...identity,
    device_id: '3234567890123456789',
    iid: '4234567890123456789',
  };
  let generation = 0;
  const calls: string[] = [];
  const rotatingDevice: PlaybackDevice = {
    async get() {
      return generation === 0 ? identity : rotated;
    },
    async register() {
      return generation === 0 ? identity : rotated;
    },
    reset() {
      generation += 1;
    },
  };
  const client = createSignedEpisodeListClient({
    device: rotatingDevice,
    now: () => 1_700_000_000_000,
    async requester(url: string, _init: SignedHttpInit) {
      calls.push(new URL(url).pathname);
      if (generation === 0) throw new Error('BUSINESS_REJECTED');
      return payload();
    },
  });

  const list = await client.fetchEpisodeList(SERIES);

  assert.equal(list.episodes.length, 3);
  assert.equal(generation, 1);
  assert.deepEqual(calls, [
    '/novel/player/video_detail/v1/',
    '/novel/player/video_detail/v1/',
  ]);
});

test('signed episode client retries with fresh identities up to three rounds', async () => {
  let resets = 0;
  const device: PlaybackDevice = {
    ...fakeDevice(),
    reset() {
      resets += 1;
    },
  };
  let attempts = 0;
  const client = createSignedEpisodeListClient({
    device,
    sleep: async () => {},
    requester: async () => {
      attempts += 1;
      throw new Error('BUSINESS_REJECTED');
    },
  });

  await assert.rejects(() => client.fetchEpisodeList(SERIES), /BUSINESS_REJECTED/);
  assert.equal(attempts, 3);
  assert.equal(resets, 2);
});

test('signed episode client succeeds on the third identity round', async () => {
  let generation = 0;
  const device: PlaybackDevice = {
    ...fakeDevice(),
    reset() {
      generation += 1;
    },
  };
  const client = createSignedEpisodeListClient({
    device,
    sleep: async () => {},
    requester: async () => {
      if (generation < 2) throw new Error('BUSINESS_REJECTED');
      return payload();
    },
  });

  const list = await client.fetchEpisodeList(SERIES);

  assert.equal(list.episodes.length, 3);
  assert.equal(generation, 2);
});

test('preserveLargeIntegers keeps 19-digit series ids and vids exact', () => {
  const raw =
    '{"series_id":7711182077240036377,"vid":7700000000000000001,' +
    '"episode_cnt":311,"name":"7711182077240036377"}';
  const parsed = JSON.parse(
    preserveLargeIntegers(raw, ['series_id', 'vid']),
  ) as Record<string, unknown>;

  assert.equal(parsed.series_id, '7711182077240036377');
  assert.equal(parsed.vid, '7700000000000000001');
  assert.equal(parsed.episode_cnt, 311);
  assert.equal(parsed.name, '7711182077240036377');
});
