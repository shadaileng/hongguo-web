import assert from 'node:assert/strict';
import { test } from 'node:test';
import { md5 } from '../src/crypto/md5.js';
import { sm3 } from '../src/crypto/sm3.js';
import { toHex } from '../src/crypto/hex.js';
import { HongguoError } from '../src/errors.js';
import { findAppVid, mergeEpisodeList, parseEpisodeListHtml } from '../src/providers/episodes.js';
import { parseFallbackPlayPayload } from '../src/providers/play.js';
import { parseSearchResponse } from '../src/providers/search.js';
import { HongguoService } from '../src/service.js';
import { readRouterData } from '../src/util/router-data.js';
import { isPublicMediaUrl, normalizeVid, seriesIdFromShareUrl } from '../src/util/url.js';

test('readRouterData extracts a nested JSON literal without executing scripts', () => {
  const html = '<script>window._ROUTER_DATA = {"loaderData":{"a":{"b":"}{\\"x"}}};</script>';
  const data = readRouterData(html);
  assert.deepEqual(data, { loaderData: { a: { b: '}{"x' } } });
});

test('parseSearchResponse normalises video_data rows', () => {
  const parsed = parseSearchResponse({
    searchList: [
      {
        name: 'fallback name',
        video_data: {
          series_id: '7707574881889553432',
          series_title: '红果短剧漫游追剧夜',
          series_cover: 'https://example.com/cover.jpg',
          episode_cnt: 47,
          tags: ['都市', '逆袭'],
        },
      },
      { name: 'dup', video_data: { series_id: '7707574881889553432', series_title: 'dup' } },
      { name: 'bad', video_data: { series_id: 'abc' } },
    ],
    totalCount: 139,
    totalPages: 14,
    pageNum: 1,
    hasMore: true,
  });
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0]?.title, '红果短剧漫游追剧夜');
  assert.equal(parsed.items[0]?.episodeCount, 47);
  assert.equal(parsed.total, 139);
  assert.equal(parsed.hasMore, true);
});

test('parseEpisodeListHtml keeps vid order and web availability', () => {
  const router = {
    loaderData: {
      'player_(series_id)/page': {
        isSuccess: true,
        series_id: '123456',
        seriesDetail: {
          series_id: '123456',
          series_name: '测试剧',
          series_cover: 'https://example.com/c.jpg',
          series_intro: '简介',
          tags: ['都市'],
          episode_right_text: '全2集',
          accessible_episode_cnt: 1,
          vid_list: ['1001', '1002'],
        },
      },
    },
  };
  const html = `<script>window._ROUTER_DATA = ${JSON.stringify(router)};</script>`;
  const detail = parseEpisodeListHtml(html, '123456');
  assert.equal(detail.total, 2);
  assert.equal(detail.episodes[0]?.vid, '1001');
  assert.equal(detail.episodes[1]?.index, 2);
  assert.equal(detail.episodes[0]?.webAvailable, true);
  assert.equal(detail.episodes[1]?.webAvailable, false);
});

test('parseFallbackPlayPayload validates host, expiry and protocol', () => {
  const now = 1_700_000_000_000;
  const source = parseFallbackPlayPayload(
    {
      main_url: 'https://v3-hgweb.qznovelvod.com/video/tos/cn/x.mp4?a=1',
      url_expire: Math.floor(now / 1000) + 600,
      base_resp: { StatusCode: 0 },
    },
    { vid: '1001', now },
  );
  assert.ok(source);
  assert.equal(source?.quality, '360p');
  assert.equal(source?.expiresAt, Math.floor(now / 1000) * 1000 + 600_000);

  const expired = parseFallbackPlayPayload(
    {
      main_url: 'https://v3-hgweb.qznovelvod.com/x.mp4',
      url_expire: Math.floor(now / 1000) - 10,
      base_resp: { StatusCode: 0 },
    },
    { vid: '1001', now },
  );
  assert.equal(expired, null);

  const internal = parseFallbackPlayPayload(
    { main_url: 'https://127.0.0.1/x.mp4', base_resp: { StatusCode: 0 } },
    { vid: '1001', now },
  );
  assert.equal(internal, null);
});

test('isPublicMediaUrl blocks private targets', () => {
  assert.equal(isPublicMediaUrl('https://v3-hgweb.qznovelvod.com/x.mp4'), true);
  assert.equal(isPublicMediaUrl('http://127.0.0.1/x'), false);
  assert.equal(isPublicMediaUrl('http://10.0.0.5/x'), false);
  assert.equal(isPublicMediaUrl('http://localhost/x'), false);
  assert.equal(isPublicMediaUrl('ftp://example.com/x'), false);
});

test('seriesIdFromShareUrl accepts ids, share URLs and page text', () => {
  assert.equal(seriesIdFromShareUrl('7704577081954274328'), '7704577081954274328');
  assert.equal(
    seriesIdFromShareUrl('https://hongguoduanju.com/detail?series_id=7704577081954274328'),
    '7704577081954274328',
  );
  assert.equal(seriesIdFromShareUrl('series_id=7704577081954274328'), '7704577081954274328');
});

test('pure JS digests match known vectors', () => {
  assert.equal(toHex(md5('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(
    toHex(sm3('abc')),
    '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0',
  );
});

test('getPlaySource turns a restricted fallback response into preview-only', async () => {
  const api = new HongguoService({
    http: {
      async request({ url, method }) {
        if (url.includes('fallback-play-info')) {
          return {
            status: 403,
            url,
            headers: {},
            data: { error: 'public_fallback_unavailable' },
          };
        }
        // The JSON-LD fallback page is unavailable too; the 403 must win.
        return { status: 404, url, headers: {}, data: '' };
      },
    },
  });

  await assert.rejects(
    () => api.getPlaySource({ vid: '7704580200943602750' }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'preview-only');
      assert.match(error.message, /暂未开放公开片源/);
      return true;
    },
  );
});

const TOKEN_VIDS = [
  'v1_UtF-tMv0ZQOLc6pG6Ac46pILong',
  'v1_1cZ5xjey0jKhgjCHcGanPbCvUgo',
];

test('parseEpisodeListHtml accepts tokenised vid_list entries', () => {
  const now = 1_700_000_000_000;
  const router = {
    loaderData: {
      'player_(series_id)/page': {
        isSuccess: true,
        series_id: '7668723822123568153',
        seriesDetail: {
          series_id: '7668723822123568153',
          series_name: '令牌分集测试',
          vid_list: TOKEN_VIDS,
          accessible_episode_cnt: 2,
        },
      },
    },
  };
  const html = `<script>window._ROUTER_DATA = ${JSON.stringify(router)};</script>`;
  const detail = parseEpisodeListHtml(html, '7668723822123568153');

  assert.equal(detail.total, 2);
  assert.deepEqual(
    detail.episodes.map((episode) => episode.vid),
    TOKEN_VIDS,
  );
  assert.equal(detail.episodes[1]?.index, 2);
  assert.equal(detail.webAccessibleEpisodes, 2);
});

test('normalizeVid keeps both numeric and tokenised ids and rejects junk', () => {
  assert.equal(normalizeVid('7704580200943602750'), '7704580200943602750');
  assert.equal(normalizeVid(TOKEN_VIDS[0]), TOKEN_VIDS[0]);
  assert.equal(normalizeVid('v1_bad id'), '');
  assert.equal(normalizeVid('javascript:alert(1)'), '');
});

test('getPlaySource resolves a tokenised vid through the fallback endpoint', async () => {
  const now = 1_700_000_000_000;
  const api = new HongguoService({
    clock: { now: () => now },
    http: {
      async request({ url, method }) {
        if (method === 'POST' && url.includes('fallback-play-info')) {
          return {
            status: 200,
            url,
            headers: {},
            data: {
              main_url: 'https://v3-hgweb.qznovelvod.com/video/tos/cn/x.mp4?a=1',
              url_expire: Math.floor(now / 1000) + 600,
              base_resp: { StatusCode: 0 },
            },
          };
        }
        return { status: 404, url, headers: {}, data: '' };
      },
    },
  });

  const source = await api.getPlaySource({
    vid: TOKEN_VIDS[0],
    seriesId: '7668723822123568153',
  });

  assert.equal(source.vid, TOKEN_VIDS[0]);
  assert.match(source.url, /^https:\/\//);
});

const FULL_SERIES = '7711182077240036377';
const PUBLIC_VIDS = [
  'v1_dnYsWS_sCDzIfAOQre7MChnU8Zs',
  'v1_dEbIIJaNaGbuv8BGn4cuomJ7kK4',
  'v1_n2FUzZ4XA3_T5IwIOxHrjIO75yg',
  'v1_CUEiR3_QBxnuecsWpqW_JjjZ09w',
  'v1_cO9I9xj2E5Paus3eqLtz4_OBNf4',
];

function fullSeriesHtml(announced = 6): string {
  const router = {
    loaderData: {
      'player_(series_id)/page': {
        isSuccess: true,
        series_id: FULL_SERIES,
        seriesDetail: {
          series_id: FULL_SERIES,
          series_name: '全集补全测试',
          vid_list: PUBLIC_VIDS,
          accessible_episode_cnt: PUBLIC_VIDS.length,
          episode_cnt: announced,
          episode_right_text: `全${announced}集`,
          series_episode_info: { episode_cnt: announced },
        },
      },
    },
  };
  return `<script>window._ROUTER_DATA = ${JSON.stringify(router)};</script>`;
}

function signedSnapshot(count: number, seriesId = FULL_SERIES, lockedIndexes: number[] = []) {
  return {
    seriesId,
    title: '全集补全测试',
    cover: 'https://p3-novel.byteimg.com/cover.jpg',
    intro: '',
    episodes: Array.from({ length: count }, (_, index) => ({
      vid: `77000000000000000${String(index + 1).padStart(2, '0')}`,
      index: index + 1,
      title: `第 ${index + 1} 集`,
      cover: '',
      locked: lockedIndexes.includes(index + 1),
    })),
  };
}

test('parseEpisodeListHtml exposes the advertised total separately from vid_list', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(311), FULL_SERIES);

  assert.equal(detail.total, 5);
  assert.equal(detail.announcedTotal, 311);
  assert.equal(detail.webAccessibleEpisodes, 5);
  assert.equal(detail.episodes[0]?.locked, undefined);
});

test('mergeEpisodeList keeps a numeric appVid alias on public token episodes', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(6), FULL_SERIES);
  const signed = signedSnapshot(6);
  const merged = mergeEpisodeList(detail, signed);

  assert.equal(merged.episodes[0]?.vid, PUBLIC_VIDS[0]);
  assert.equal(merged.episodes[0]?.appVid, signed.episodes[0]?.vid);
  assert.equal(findAppVid(merged, PUBLIC_VIDS[0]!), signed.episodes[0]?.vid);
  assert.equal(findAppVid(merged, 'no-such-vid'), null);
});

test('mergeEpisodeList fills hidden episodes by number and keeps public vids', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(6), FULL_SERIES);
  const merged = mergeEpisodeList(detail, signedSnapshot(6));

  assert.equal(merged.total, 6);
  assert.equal(merged.announcedTotal, 6);
  assert.deepEqual(
    merged.episodes.slice(0, 5).map((episode) => episode.vid),
    PUBLIC_VIDS,
  );
  assert.equal(merged.episodes[5]?.index, 6);
  assert.equal(merged.episodes[5]?.webAvailable, false);
  assert.equal(merged.episodes[5]?.locked, false);
  assert.equal(merged.webAccessibleEpisodes, 5);
});

test('mergeEpisodeList marks only upstream disable_play episodes as locked', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(6), FULL_SERIES);
  const merged = mergeEpisodeList(detail, signedSnapshot(6, FULL_SERIES, [6]));

  assert.equal(merged.episodes[4]?.locked, undefined);
  assert.equal(merged.episodes[5]?.locked, true);
});

test('mergeEpisodeList never advertises episodes missing from both lists', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(8), FULL_SERIES);
  const merged = mergeEpisodeList(detail, signedSnapshot(6));

  assert.equal(merged.total, 6);
  assert.equal(merged.episodes.length, 6);
});

test('mergeEpisodeList ignores a mismatched or incomplete signed list', () => {
  const detail = parseEpisodeListHtml(fullSeriesHtml(6), FULL_SERIES);

  assert.equal(mergeEpisodeList(detail, signedSnapshot(6, '7700000000000000000')).total, 5);
  assert.equal(mergeEpisodeList(detail, signedSnapshot(2)).total, 5);
});

test('getDetail completes a short public list through the episode-list port', async () => {
  const calls: string[] = [];
  const api = new HongguoService({
    http: {
      async request({ url }) {
        if (url.includes(`/player/${FULL_SERIES}`)) {
          return { status: 200, url, headers: {}, data: fullSeriesHtml(6) };
        }
        return { status: 404, url, headers: {}, data: '' };
      },
    },
    episodeListPort: {
      async fetchEpisodeList(seriesId) {
        calls.push(seriesId);
        return signedSnapshot(6);
      },
    },
  });

  const detail = await api.getDetail(FULL_SERIES);

  assert.deepEqual(calls, [FULL_SERIES]);
  assert.equal(detail.total, 6);
  assert.equal(detail.episodes[5]?.locked, false);
});

test('getDetail keeps the public list when the signed episode list fails', async () => {
  const api = new HongguoService({
    http: {
      async request({ url }) {
        if (url.includes(`/player/${FULL_SERIES}`)) {
          return { status: 200, url, headers: {}, data: fullSeriesHtml(311) };
        }
        return { status: 404, url, headers: {}, data: '' };
      },
    },
    episodeListPort: {
      async fetchEpisodeList() {
        throw new Error('EMPTY_RESPONSE');
      },
    },
  });

  const detail = await api.getDetail(FULL_SERIES);

  assert.equal(detail.total, 5);
  assert.equal(detail.announcedTotal, 311);
  assert.equal(detail.episodes.some((episode) => episode.locked === true), false);
  assert.match(detail.episodeListFallback ?? '', /EMPTY_RESPONSE/);
});

test('getDetail falls back to the signed episode list when the public page is blocked', async () => {
  const calls: string[] = [];
  const snapshot = signedSnapshot(120);
  const api = new HongguoService({
    http: {
      async request({ url }) {
        // Anti-bot challenge: HTTP 200 with obfuscated JS and no _ROUTER_DATA.
        return {
          status: 200,
          url,
          headers: {},
          data: '<html><body></body><script>byted_acrawler.sign(...)</script></html>',
        };
      },
    },
    episodeListPort: {
      async fetchEpisodeList(seriesId) {
        calls.push(seriesId);
        return snapshot;
      },
    },
  });

  const detail = await api.getDetail(FULL_SERIES);

  assert.deepEqual(calls, [FULL_SERIES]);
  assert.equal(detail.source, 'app');
  assert.equal(detail.total, 120);
  assert.equal(detail.episodes.length, 120);
  assert.equal(detail.episodes[0]?.vid, snapshot.episodes[0]?.vid);
  assert.deepEqual(detail.episodes.slice(0, 3).map((item) => item.index), [1, 2, 3]);
});

test('getDetail still fails when both the public page and signed fallback are unavailable', async () => {
  const api = new HongguoService({
    http: {
      async request({ url }) {
        return { status: 200, url, headers: {}, data: '<html><body></body></html>' };
      },
    },
    episodeListPort: {
      async fetchEpisodeList() {
        throw new Error('EMPTY_RESPONSE');
      },
    },
  });

  await assert.rejects(() => api.getDetail(FULL_SERIES), /获取分集失败/);
});

test('parseEpisodeListHtml exposes optional social and season metadata', () => {
  const router = {
    loaderData: {
      'player_(series_id)/page': {
        isSuccess: true,
        series_id: FULL_SERIES,
        seriesSocialInfo: { series_favorite_count: '650837' },
        episodeSocialInfo: { episode_like_count: '94690' },
        season_info: { series_group_id: '7703077109895269401' },
        seriesDetail: {
          series_id: FULL_SERIES,
          series_name: '元数据测试',
          vid_list: PUBLIC_VIDS,
          accessible_episode_cnt: PUBLIC_VIDS.length,
          episode_cnt: 5,
        },
      },
    },
  };
  const html = `<script>window._ROUTER_DATA = ${JSON.stringify(router)};</script>`;
  const detail = parseEpisodeListHtml(html, FULL_SERIES);

  assert.deepEqual(detail.social, { favoriteCount: 650837, likeCount: 94690 });
  assert.equal(detail.seasonGroupId, '7703077109895269401');
  assert.deepEqual(detail.recommendations, []);
});
