import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HongguoService } from '../src/service.js';

const SERIES = '7700000000000000001';
const PUBLIC_VIDS = ['1001', '1002', '1003', '1004', '1005'];

function publicHtml(): string {
  const router = {
    loaderData: {
      'player_(series_id)/page': {
        isSuccess: true,
        series_id: SERIES,
        seriesDetail: {
          series_id: SERIES,
          series_name: '降级测试',
          vid_list: PUBLIC_VIDS,
          accessible_episode_cnt: PUBLIC_VIDS.length,
          episode_cnt: 311,
        },
      },
    },
  };
  return `<script>window._ROUTER_DATA = ${JSON.stringify(router)};</script>`;
}

function signedSnapshot(count: number) {
  return {
    seriesId: SERIES,
    title: '降级测试',
    cover: '',
    intro: '',
    episodes: Array.from({ length: count }, (_, index) => ({
      vid: `77000000000000000${String(index + 1).padStart(2, '0')}`,
      index: index + 1,
      title: `第 ${index + 1} 集`,
      cover: '',
      locked: false,
    })),
  };
}

function service(fetchEpisodeList: () => Promise<ReturnType<typeof signedSnapshot>>): HongguoService {
  return new HongguoService({
    http: {
      async request({ url }) {
        if (url.includes(`/player/${SERIES}`)) {
          return { status: 200, url, headers: {}, data: publicHtml() };
        }
        return { status: 404, url, headers: {}, data: '' };
      },
    },
    episodeListPort: { fetchEpisodeList },
  });
}

test('集数接口降级时复用上次成功合并的完整集数', async () => {
  let upstreamDown = false;
  const api = service(async () => {
    if (upstreamDown) throw new Error('EMPTY_RESPONSE');
    return signedSnapshot(311);
  });

  const full = await api.getDetail(SERIES);
  assert.equal(full.episodes.length, 311);

  upstreamDown = true;
  const degraded = await api.getDetail(SERIES, { forceRefresh: true });

  assert.equal(degraded.episodes.length, 311, '降级后仍保留完整集数');
  assert.equal(degraded.episodes[5]?.vid, signedSnapshot(311).episodes[5]?.vid);
  assert.match(degraded.episodeListFallback ?? '', /已缓存的完整集数/);
});

test('从未成功合并过时仍降级为公开 5 集', async () => {
  const api = service(async () => {
    throw new Error('EMPTY_RESPONSE');
  });

  const detail = await api.getDetail(SERIES);

  assert.equal(detail.total, 5);
  assert.equal(detail.episodes.length, 5);
  assert.match(detail.episodeListFallback ?? '', /仅显示公开可见集数/);
});
