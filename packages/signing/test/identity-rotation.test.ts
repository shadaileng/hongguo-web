import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSignedPlaybackClient } from '../src/client.js';
import type { PlaybackIdentity, PlaybackDevice } from '../src/device.js';

const VID = '7704580213098679358';

function rotatingDevice() {
  let generation = 0;
  let resets = 0;
  const identity = (): PlaybackIdentity =>
    Object.freeze({
      device_id: String(1_000_000 + generation),
      iid: String(2_000_000 + generation),
      cdid: `synthetic-${generation}`,
    });
  const device: PlaybackDevice = {
    async get() { return identity(); },
    async register() { return identity(); },
    reset() { resets++; generation++; },
  };
  return { device, resets: () => resets, generation: () => generation };
}

function clientFor(
  device: PlaybackDevice,
  requester: Parameters<typeof createSignedPlaybackClient>[0]['requester'],
  now: () => number,
) {
  return createSignedPlaybackClient({
    device,
    requester,
    now,
    sleep: async () => {},
    minIntervalMs: 0,
    identityResetAfterMs: 30_000,
  });
}

function model(url: string) {
  return {
    data: {
      video_model_data: {
        [VID]: {
          video_model: {
            video_list: {
              one: { main_url: url, codec_type: 'h264', quality_desc: '720p', vwidth: 1280, vheight: 720 },
            },
          },
        },
      },
    },
  };
}

test('empty responses rotate the device identity once within a single call', async () => {
  const { device, resets } = rotatingDevice();
  const ids = new Set<string>();
  const client = clientFor(device, async (url) => {
    ids.add(new URL(url).searchParams.get('device_id') ?? '');
    throw new Error('EMPTY_RESPONSE');
  }, () => 1_000_000_000_000);

  await assert.rejects(client.fetchPlayOptions(VID), /EMPTY_RESPONSE/);
  assert.equal(resets(), 1, 'one rotation per call');
  assert.equal(ids.size, 2, 'two distinct identities were attempted');
});

test('identity rotation respects the 30s cooldown between calls', async () => {
  let clock = 1_000_000_000_000;
  const { device, resets } = rotatingDevice();
  const client = clientFor(device, async () => { throw new Error('EMPTY_RESPONSE'); }, () => clock);

  await assert.rejects(client.fetchPlayOptions(VID));
  assert.equal(resets(), 1);

  // Immediately: within-call rotation and post-call rotation are both cooled down.
  await assert.rejects(client.fetchPlayOptions(VID));
  assert.equal(resets(), 1);

  clock += 30_000;
  await assert.rejects(client.fetchPlayOptions(VID));
  assert.equal(resets(), 2);
});

test('non-identity failures never rotate the device', async () => {
  const { device, resets } = rotatingDevice();
  const ids = new Set<string>();
  const client = clientFor(device, async (url) => {
    ids.add(new URL(url).searchParams.get('device_id') ?? '');
    throw new Error('HTTP_500');
  }, () => 1_000_000_000_000);

  await assert.rejects(client.fetchPlayOptions(VID), /HTTP_500/);
  assert.equal(resets(), 0);
  assert.equal(ids.size, 1);
});

test('a fresh identity can succeed after an empty first round', async () => {
  const { device, resets } = rotatingDevice();
  const ids = new Set<string>();
  const client = clientFor(device, async (url) => {
    const id = new URL(url).searchParams.get('device_id') ?? '';
    ids.add(id);
    if (id === '1000000') throw new Error('EMPTY_RESPONSE');
    return model('https://v3-hgweb.qznovelvod.com/rotated.mp4');
  }, () => 1_000_000_000_000);

  const options = await client.fetchPlayOptions(VID);
  assert.equal(options.length, 1);
  assert.equal(resets(), 1);
  assert.equal(ids.size, 2);
});
