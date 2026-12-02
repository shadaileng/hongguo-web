import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPublicMediaUrl } from '@hongguo/core';
import {
  buildSignedRoutes,
  createSignedPlaybackClient,
  parseSignedPlayResponse,
  type SignedHttpInit,
} from '../src/client.js';
import type { PlaybackDevice, PlaybackIdentity } from '../src/device.js';

const VID = '7704580213098679358';
const identity: PlaybackIdentity = Object.freeze({
  device_id: '1234567890123456789',
  iid: '2234567890123456789',
  cdid: 'synthetic-device',
});

function fakeDevice(): PlaybackDevice {
  return {
    async get() { return identity; },
    async register() { return identity; },
    reset() {},
  };
}

function model(url: string, overrides: Record<string, unknown> = {}) {
  return {
    video_list: {
      one: {
        main_url: url,
        codec_type: 'h264',
        quality_desc: '1080p',
        vwidth: 1920,
        vheight: 1080,
        spade_a: 'synthetic-spade',
        ...overrides,
      },
    },
  };
}

test('parses signed video models and rejects private or non-whitelisted media hosts', () => {
  const payload = {
    data: {
      [VID]: {
        video_model: {
          video_list: {
            one: model('https://v3-hgweb.qznovelvod.com/video/a.mp4?token=1').video_list.one,
            two: model('https://127.0.0.1/secret.mp4').video_list.one,
          },
        },
      },
    },
  };
  const options = parseSignedPlayResponse(payload, VID);
  assert.equal(options.length, 1);
  assert.deepEqual(Object.keys(options[0]!).sort(), [
    'codec', 'height', 'quality', 'source', 'spadeA', 'url', 'vid', 'width',
  ]);
  assert.equal(options[0]!.quality, '1080p');
  assert.equal(options[0]!.source, 'api');
  assert.equal(options[0]!.spadeA, 'synthetic-spade');
  assert.ok(isPublicMediaUrl(options[0]!.url));
  assert.equal(parseSignedPlayResponse({ data: { [VID]: { video_model: model('https://example.test/a.mp4') } } }, VID).length, 0);
});

test('parses the preload route shape: video_model JSON string with an array video_list', () => {
  const row = (definition: string, vheight: number, vwidth: number) => ({
    main_url: `https://v95-sz-reading-video.qznovelvod.com/${definition}.mp4?token=${definition}`,
    backup_url: `https://v95-se-zjwztc-reading-video.qznovelvod.com/${definition}.mp4?token=${definition}`,
    video_meta: {
      definition,
      vwidth,
      vheight,
      codec_type: 'h264',
      vtype: 'mp4',
      bitrate: 1000,
      fps: 30,
    },
    encrypt_info: {
      encrypt: 0,
      kid: `kid-${definition}`,
      spade_a: `spade-${definition}`,
      encryption_method: 0,
    },
    check_info: { check_info: `check-${definition}` },
    volume: {},
    quality_type: 0,
    pallas_fid_labels: '',
    feature_id: `feature-${definition}`,
    gear_des_key: '',
  });
  const arrayModel = {
    status: 10,
    version: 3,
    video_id: VID,
    video_duration: 66.247,
    video_list: [
      row('360p', 360, 640),
      row('480p', 480, 854),
      row('540p', 540, 960),
      row('720p', 720, 1280),
      row('1080p', 1080, 1920),
    ],
  };
  const payload = {
    data: {
      [VID]: {
        disable_vsr: false,
        expire_time: 0,
        video_height: 1080,
        video_model: JSON.stringify(arrayModel),
        video_width: 1920,
      },
    },
  };
  const options = parseSignedPlayResponse(payload, VID);
  // Each row contributes main + backup URLs; dedupe keeps both hosts per quality.
  assert.equal(options.length, 10);
  const qualities = options.map((option) => option.quality).sort();
  assert.deepEqual(qualities, ['1080p', '1080p', '360p', '360p', '480p', '480p', '540p', '540p', '720p', '720p']);
  const top = options.find((option) => option.quality === '1080p')!;
  assert.equal(top.width, 1920);
  assert.equal(top.height, 1080);
  assert.equal(top.spadeA, 'spade-1080p');
  assert.ok(top.url.includes('v95-sz-reading-video.qznovelvod.com'));
  assert.ok(isPublicMediaUrl(top.url));
});

test('signed client tries preload first and falls back to the player route', async () => {
  const calls: Array<{ url: string; init: SignedHttpInit }> = [];
  const client = createSignedPlaybackClient({
    device: fakeDevice(),
    now: () => 1_800_000_000_000,
    requester: async (url, init) => {
      calls.push({ url, init });
      if (url.includes('reading.snssdk.com') || url.includes('video_tab')) throw new Error('EMPTY_RESPONSE');
      if (url.includes('/player/v1')) {
        return { data: { video_model_data: { [VID]: { video_model: model('https://v11-hgweb.qznovelvod.com/video/b.mp4') } } } };
      }
      return { data: {} };
    },
  });
  const options = await client.fetchPlayOptions(VID);
  assert.equal(options.length, 1);
  assert.equal(calls.length, 5); // EMPTY_RESPONSE is retried once per route, matching upstream
  assert.ok(calls[0]!.url.startsWith('https://reading.snssdk.com/'));
  assert.ok(calls[2]!.url.includes('/video_tab/'));
  assert.ok(calls[4]!.url.startsWith('https://api5-normal-sinfonlineb.fqnovel.com/'));
  for (const call of calls) {
    assert.ok(call.init.headers['x-khronos']);
    assert.ok(call.init.headers['x-medusa']);
    assert.ok(call.init.headers['x-helios']);
    assert.equal(new URL(call.url).searchParams.get('device_id'), identity.device_id);
  }
  const post = calls[0]!.init;
  assert.equal(post.method, 'POST');
  assert.equal(post.headers['Content-Encoding'], 'gzip');
  assert.equal(post.body?.[0], 0x1f);
  assert.equal(calls[2]!.init.method, 'GET');
});

test('a successful preload response short-circuits the remaining routes', async () => {
  let calls = 0;
  const client = createSignedPlaybackClient({
    device: fakeDevice(),
    now: () => 1_800_000_000_000,
    requester: async () => {
      calls++;
      return { data: { '1004': { [VID]: { video_model: JSON.stringify(model('https://v3-hgweb.qznovelvod.com/ok.mp4')) } } } };
    },
  });
  const options = await client.fetchPlayOptions(VID);
  assert.equal(options.length, 1);
  assert.equal(calls, 1);
});

test('remembers the successful route and tries it first on later calls', async () => {
  const calls: string[] = [];
  const client = createSignedPlaybackClient({
    device: fakeDevice(),
    now: () => 1_800_000_000_000,
    sleep: async () => {},
    minIntervalMs: 0,
    requester: async (url) => {
      calls.push(new URL(url).hostname);
      if (url.includes('reading.snssdk.com') || url.includes('video_tab')) throw new Error('EMPTY_RESPONSE');
      if (url.includes('/player/v1')) {
        return { data: { video_model_data: { [VID]: { video_model: model('https://v3-hgweb.qznovelvod.com/preferred.mp4') } } } };
      }
      return { data: {} };
    },
  });
  await client.fetchPlayOptions(VID);
  const before = calls.length;
  assert.ok(before >= 3);
  const options = await client.fetchPlayOptions(VID);
  assert.equal(options.length, 1);
  assert.equal(calls.length - before, 1, 'preferred route short-circuits all other routes');
  assert.equal(calls.at(-1), 'api5-normal-sinfonlineb.fqnovel.com');
});

test('buildSignedRoutes includes the upstream unsigned API fallback', () => {
  const routes = buildSignedRoutes(identity, VID, 1_800_000_000_000);
  assert.equal(routes.length, 8);
  assert.deepEqual(
    routes.map((route) => route.id),
    ['preload_current', 'video_tab', 'player_b', 'player_a', 'model_0', 'model_1', 'legacy', 'api_preload'],
  );
  const fallback = routes[7]!;
  assert.equal(fallback.init.method, 'POST');
  assert.equal(fallback.init.headers['Accept-Encoding'], 'gzip');
  assert.equal(new URL(fallback.url).searchParams.get('device_id'), identity.device_id);
});

test('business rejection short-circuits a route and rotates identity', async () => {
  let generation = 0;
  const device: PlaybackDevice = {
    async get() {
      return Object.freeze({
        device_id: String(1_000_000 + generation),
        iid: '2000000',
        cdid: `synthetic-${generation}`,
      });
    },
    async register() { return this.get(); },
    reset() { generation++; },
  };
  const client = createSignedPlaybackClient({
    device,
    now: () => 1_800_000_000_000,
    sleep: async () => {},
    minIntervalMs: 0,
    requester: async () => ({ code: 110001, data: {} }),
  });
  await assert.rejects(client.fetchPlayOptions(VID), /BUSINESS_REJECTED/);
  assert.equal(generation, 1, 'business rejection triggers identity rotation');
});

test('signed client reports failure when no endpoint returns a usable model', async () => {
  const client = createSignedPlaybackClient({
    device: fakeDevice(),
    now: () => 1_800_000_000_000,
    requester: async () => ({ data: {} }),
  });
  await assert.rejects(client.fetchPlayOptions(VID), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /NO_COMPATIBLE_SOURCE/);
    return true;
  });
});
