/**
 * Fault-injection check for playback degradation. Starts no long-lived
 * services and makes no real upstream calls: the SDK, V5 and public fallback
 * are all stubbed in memory.
 *
 *   pnpm run check:degradation
 */
import type { HongguoApi, PlaySource } from '@hongguo/core';
import type { SignedPlayOption } from '@hongguo/signing';
import { createSignedPlaybackBridge } from '../src/signed-playback.js';

const VID = '7700000000000000001';
const OTHER_VID = '7700000000000000002';

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(32)} ${detail}`);
}

function signedOption(): SignedPlayOption {
  return {
    url: 'https://v3-hgweb.qznovelvod.com/video/tos/cn/x.mp4?a=1',
    vid: VID,
    quality: '1080p',
    codec: 'hevc',
    width: 1920,
    height: 1080,
    spadeA: null,
    source: 'api',
  };
}

function publicSource(): PlaySource {
  return {
    url: '/api/media/public-token',
    vid: VID,
    quality: '360p',
    width: 640,
    height: 360,
    codec: 'h264',
    source: 'web',
    userAgent: null,
    referer: null,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
}

let v5Down = false;
let publicDown = false;

const base = {
  async getPlaySource() {
    if (publicDown) throw new Error('PUBLIC_DOWN');
    return publicSource();
  },
  async getDetail() {
    throw new Error('DETAIL_DOWN');
  },
} as unknown as HongguoApi;

const bridge = createSignedPlaybackBridge({
  enabled: true,
  playRetryEnabled: false,
  pythonDecoder: {
    enabled: false,
    async decode() {
      throw new Error('SDK_DISABLED');
    },
    async stop() {},
  },
  playOptionsFetcher: async () => {
    if (v5Down) throw new Error('V5_DOWN');
    return [signedOption()];
  },
});
const api = bridge.wrap(base);

try {
  const first = await api.getPlaySource({ vid: VID, quality: 'auto' });
  record(
    '首轮 V5 取源成功',
    first.url.startsWith('/api/media/') && first.stale !== true,
    `${first.quality} ${first.source}`,
  );

  v5Down = true;
  publicDown = true;
  const stale = await api.getPlaySource({ vid: VID, quality: 'auto', forceRefresh: true });
  record(
    '三链路全失败返回 stale 旧源',
    stale.url === first.url && stale.stale === true,
    `sameUrl=${stale.url === first.url} stale=${stale.stale}`,
  );

  let rejected = false;
  try {
    await api.getPlaySource({ vid: OTHER_VID, quality: 'auto' });
  } catch {
    rejected = true;
  }
  record('无缓存时全失败仍抛错', rejected, `rejected=${rejected}`);
} catch (error) {
  record('脚本执行', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
}

const failed = results.filter((item) => !item.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exitCode = 1;
