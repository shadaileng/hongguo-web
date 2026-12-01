import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SignedPlayOption } from '../src/client.js';
import { meetsQuality, normalizeQuality, selectPlayOption } from '../src/quality.js';

function option(width: number, height: number, codec: string): SignedPlayOption {
  return {
    url: `https://v3-hgweb.qznovelvod.com/${width}x${height}.mp4`,
    vid: '123',
    quality: `${height}p`,
    codec,
    width,
    height,
    spadeA: null,
    source: 'api',
  };
}

test('normalizeQuality accepts all supported renditions', () => {
  for (const quality of ['auto', '1080p', '720p', '540p', '480p', '360p']) {
    assert.equal(normalizeQuality(quality), quality);
  }
  for (const bad of ['', '4k', '240p', 720, undefined, null]) {
    assert.throws(() => normalizeQuality(bad), /清晰度/);
  }
});

test('meetsQuality requires both dimensions and never silently downgrades', () => {
  assert.ok(meetsQuality({ width: 1920, height: 1080 }, '1080p'));
  assert.ok(meetsQuality({ width: 1280, height: 720 }, '720p'));
  assert.ok(meetsQuality({ width: 960, height: 540 }, '540p'));
  assert.ok(meetsQuality({ width: 854, height: 480 }, '480p'));
  assert.ok(meetsQuality({ width: 640, height: 360 }, '360p'));
  assert.ok(!meetsQuality({ width: 1280, height: 720 }, '1080p'));
  assert.ok(!meetsQuality({ width: 0, height: 1080 }, '1080p'));
  assert.ok(!meetsQuality({}, '720p'));
  assert.ok(meetsQuality({}, 'auto'));
});

test('selectPlayOption prefers H.264 at the requested tier', () => {
  const options = [
    option(1920, 1080, 'h265'),
    option(1280, 720, 'h264'),
    option(1920, 1080, 'h264'),
  ];
  assert.equal(selectPlayOption(options, 'auto')?.width, 1920);
  assert.equal(selectPlayOption(options, '1080p')?.codec, 'h264');
  assert.equal(selectPlayOption(options, '1080p')?.width, 1920);
  assert.equal(selectPlayOption(options, '720p')?.height, 720);
  assert.equal(selectPlayOption([option(640, 360, 'h264')], '360p')?.height, 360);
  assert.equal(selectPlayOption([option(960, 540, 'h264')], '480p')?.height, 540);
  assert.equal(selectPlayOption([option(1280, 720, 'h264')], '1080p'), null);
  assert.equal(selectPlayOption([option(640, 360, 'h264')], '720p'), null);
});
