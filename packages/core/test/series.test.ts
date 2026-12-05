import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySeriesFields,
  buildRelatedGroups,
  filterSequels,
  groupRelatedSeries,
  nextSeasonQueries,
  parseSeasonTitle,
  rankUniqueSeries,
  seriesBaseMatches,
  seriesFieldsToCandidates,
  seriesStatusBadge,
  sourceOfSeriesId,
  type SeriesCandidate,
  type SeriesFieldsEntry,
} from '../src/providers/series.js';

function candidate(seriesId: string, title: string): SeriesCandidate {
  return { seriesId, title, cover: '', source: 'hongguo' };
}

test('parseSeasonTitle handles digits, Chinese numerals and bracket forms', () => {
  assert.deepEqual(parseSeasonTitle('全球死考三季'), {
    base: '全球死考', season: 3, explicit: true, invalid: false,
  });
  assert.deepEqual(parseSeasonTitle('全球死考第12季'), {
    base: '全球死考', season: 12, explicit: true, invalid: false,
  });
  assert.deepEqual(parseSeasonTitle('全球死考（第二季）'), {
    base: '全球死考', season: 2, explicit: true, invalid: false,
  });
  assert.deepEqual(parseSeasonTitle('全球死考 season3'), {
    base: '全球死考', season: 3, explicit: true, invalid: false,
  });
  assert.equal(parseSeasonTitle('全球死考').explicit, false);
  assert.equal(parseSeasonTitle('全球死考第零季').invalid, true);
});

test('nextSeasonQueries emits Chinese and numeric variants in order', () => {
  assert.deepEqual(nextSeasonQueries('全球死考', 4), ['全球死考第四季', '全球死考第4季']);
  assert.deepEqual(nextSeasonQueries('全球死考', 1), []);
  assert.deepEqual(nextSeasonQueries('', 2), []);
});

test('rankUniqueSeries removes duplicates and ranks exact titles first', () => {
  const ranked = rankUniqueSeries(
    [
      candidate('1', '全球死考第二季'),
      candidate('2', '全球死考'),
      candidate('2', '全球死考'),
      candidate('3', '其他剧'),
    ],
    '全球死考',
  );
  assert.deepEqual(ranked.map((item) => item.seriesId), ['2', '1', '3']);
});

test('findSequels keeps only same-source later seasons', () => {
  const series = candidate('100', '全球死考三季');
  const results = filterSequels(series, [
    candidate('101', '全球死考四季'),
    candidate('102', '全球死考二季'),
    candidate('103', '全球死考三季'),
    candidate('104', '全球死考五季'),
    candidate('dramabox:1', '全球死考六季'),
    candidate('105', '别的剧第二季'),
  ], 2);
  assert.deepEqual(results.map((item) => item.seriesId), ['101', '104']);
  assert.equal(sourceOfSeriesId('dramabox:1'), 'dramabox');
});

import { HongguoService } from '../src/service.js';

function searchPayload(titles: Array<[string, string]>) {
  return {
    searchList: titles.map(([id, title]) => ({
      name: title,
      video_data: { series_id: id, series_title: title, episode_cnt: 10 },
    })),
    totalCount: titles.length,
    totalPages: 1,
    pageNum: 1,
    hasMore: false,
  };
}

function serviceWithSearch(handler: (keyword: string) => unknown) {
  return new HongguoService({
    http: {
      async request({ url }) {
        const keyword = new URL(url).searchParams.get('query') ?? '';
        const data = handler(keyword);
        return { status: 200, url, headers: {}, data };
      },
    },
  });
}

test('searchSeries supplements the next season and ranks results', async () => {
  const api = serviceWithSearch((keyword) => {
    if (keyword === '全球死考') {
      return searchPayload([
        ['7700000000000001', '全球死考一季'],
        ['7700000000000002', '全球死考二季'],
        ['7700000000000003', '全球死考三季'],
      ]);
    }
    return searchPayload([['7700000000000004', '全球死考四季']]);
  });

  const result = await api.searchSeries('全球死考');

  assert.equal(result.success, true);
  assert.deepEqual(
    result.candidates.map((item) => item.seriesId),
    ['7700000000000001', '7700000000000002', '7700000000000003', '7700000000000004'],
  );
  assert.equal(result.partial, false);
});

test('groupRelatedSeries splits adjacent seasons from the rest of the series', () => {
  const groups = groupRelatedSeries(
    { seriesId: '3', title: '全球死考三季' },
    [
      candidate('5', '全球死考第五季'),
      candidate('2', '全球死考第二季'),
      candidate('4', '全球死考第四季'),
      candidate('1', '全球死考'),
      candidate('9', '其他剧'),
      candidate('4', '全球死考第四季'),
      { seriesId: 'dramabox:4', title: '全球死考第四季', cover: '', source: 'dramabox' },
    ],
  );
  // All distinguishable seasons are sequels/prequels; untitled base stays same-series.
  assert.deepEqual(groups.related.map((item) => item.seriesId), ['5', '4', '2']);
  assert.deepEqual(groups.sameSeries.map((item) => item.seriesId), ['1']);
});

test('groupRelatedSeries treats titles without an explicit season as same-series only', () => {
  const groups = groupRelatedSeries(
    { seriesId: '1', title: '全球死考' },
    [candidate('2', '全球死考第二季'), candidate('3', '全球死考'), candidate('4', '其他剧')],
  );
  assert.deepEqual(groups.related, []);
  assert.deepEqual(groups.sameSeries.map((item) => item.seriesId), ['2', '3']);
});

test('findSequels keeps local candidates when search fails', async () => {
  const api = serviceWithSearch(() => {
    throw new Error('SEARCH_DOWN');
  });
  const series = { seriesId: '100', title: '全球死考三季' };
  const result = await api.findSequels(series, {
    localCandidates: [
      { seriesId: '101', title: '全球死考四季', cover: '', source: 'hongguo' },
      { seriesId: '102', title: '全球死考二季', cover: '', source: 'hongguo' },
    ],
  });

  assert.equal(result.success, true);
  assert.equal(result.partial, true);
  assert.deepEqual(result.results.map((item) => item.seriesId), ['101']);
});

test('applySeriesFields overlays official fields without changing the grouping title', () => {
  const candidates = [
    candidate('7711182077240036377', '全球死考四季'),
    candidate('7712425747163384857', '全球死考二季'),
  ];
  const fields: SeriesFieldsEntry[] = [
    {
      seriesId: '7711182077240036377',
      title: '全球死考4',
      cover: 'https://p3-reading-sign.fqnovelpic.com/official.jpg',
      episodeCount: 112,
      seriesStatus: 1,
    },
  ];

  const merged = applySeriesFields(candidates, fields);

  assert.equal(merged[0]?.seriesId, '7711182077240036377');
  assert.equal(merged[0]?.title, '全球死考四季');
  assert.equal(merged[0]?.displayTitle, '全球死考4');
  assert.equal(merged[0]?.displayCover, 'https://p3-reading-sign.fqnovelpic.com/official.jpg');
  assert.equal(merged[0]?.episodeCount, 112);
  assert.equal(merged[0]?.seriesStatus, 1);
  assert.equal(merged[1]?.displayTitle, undefined);
  assert.equal(merged[1]?.episodeCount, undefined);
});

test('buildRelatedGroups keeps search grouping when official fields fail and marks partial', () => {
  const current = { seriesId: '3', title: '全球死考三季' };
  const candidates = [candidate('2', '全球死考二季'), candidate('4', '全球死考四季')];
  const fallback = buildRelatedGroups(current, candidates, {
    success: false,
    items: [],
    partial: true,
    error: 'SIGNED_FAILED',
  });

  assert.deepEqual(fallback.related.map((item) => item.seriesId), ['4', '2']);
  assert.deepEqual(fallback.sameSeries, []);
  assert.equal(fallback.partial, true);

  const success = buildRelatedGroups(current, candidates, {
    success: true,
    items: [{ seriesId: '4', title: '全球死考4', episodeCount: 88 }],
    partial: false,
  });
  assert.deepEqual(success.related.map((item) => item.seriesId), ['4', '2']);
  assert.equal(success.related[0]?.displayTitle, '全球死考4');
  assert.equal(success.related[0]?.episodeCount, 88);
  assert.equal(success.partial, false);

  const noLookup = buildRelatedGroups(current, candidates);
  assert.equal(noLookup.partial, false);
  assert.equal(noLookup.related[0]?.displayTitle, undefined);
});

test('seriesFieldsToCandidates keeps official titles, counts and deduplicates ids', () => {
  const candidates = seriesFieldsToCandidates([
    { seriesId: '7706825646403488793', title: '减肥系男神，减一斤一份惊喜', episodeCount: 134, seriesStatus: 1 },
    { seriesId: '7709139082772761624', title: '减肥系男神，减一斤一份惊喜第二季', episodeCount: 139 },
    { seriesId: '7713963444155714585', title: '减肥系男神，减一斤一份惊喜第四季', episodeCount: 0 },
    { seriesId: '7709139082772761624', title: '重复项' },
  ]);

  assert.deepEqual(candidates.map((item) => item.seriesId), [
    '7706825646403488793',
    '7709139082772761624',
    '7713963444155714585',
  ]);
  assert.equal(candidates[2]?.title, '减肥系男神，减一斤一份惊喜第四季');
  assert.equal(candidates[2]?.episodeCount, 0);
  assert.equal(candidates[1]?.source, 'hongguo');
  assert.equal(candidates.every((item) => item.fromSeriesPlan === true), true);
});

test('official series plan seasons all go to related even without a season marker', () => {
  const candidates = seriesFieldsToCandidates([
    { seriesId: '7706825646403488793', title: '减肥系男神，减一斤一份惊喜', episodeCount: 134 },
    { seriesId: '7709139082772761624', title: '减肥系男神，减一斤一份惊喜第二季', episodeCount: 139 },
    { seriesId: '7713963444155714585', title: '减肥系男神，减一斤一份惊喜第四季', episodeCount: 0 },
  ]);
  const groups = groupRelatedSeries(
    { seriesId: '7711589859919399960', title: '减肥系男神，减一斤一份惊喜第三季' },
    candidates,
  );

  assert.deepEqual(groups.related.map((item) => item.seriesId), [
    '7713963444155714585',
    '7709139082772761624',
    '7706825646403488793',
  ]);
  assert.deepEqual(groups.sameSeries, []);
});

test('seriesStatusBadge shows reservation only for non-released official statuses', () => {
  assert.equal(seriesStatusBadge(1), null);
  assert.equal(seriesStatusBadge(2), '预约');
  assert.equal(seriesStatusBadge(3), '预约');
  assert.equal(seriesStatusBadge(0), null);
  assert.equal(seriesStatusBadge(undefined), null);
  assert.equal(seriesStatusBadge(null), null);
});

test('seriesBaseMatches accepts prefix variants but not unrelated subtitles', () => {
  assert.equal(seriesBaseMatches('减肥系男神', '减肥系男神减一斤一份惊喜'), true);
  assert.equal(seriesBaseMatches('减肥系男神减一斤一份惊喜', '减肥系男神'), true);
  assert.equal(seriesBaseMatches('减肥系男神减一斤一份惊喜', '减肥系男神我靠减重财富自由'), false);
  assert.equal(seriesBaseMatches('abc', 'abcd'), false);
});

test('groupRelatedSeries keeps seasons that drop the series subtitle', () => {
  const current = { seriesId: '7711589859919399960', title: '减肥系男神，减一斤一份惊喜第三季' };
  const groups = groupRelatedSeries(current, [
    candidate('7709139082772761624', '减肥系男神，减一斤一份惊喜第二季'),
    candidate('7712882686737533977', '减肥系男神第四季'),
    candidate('7712522500978002969', '减肥系男神第三季'),
    candidate('7706825646403488793', '减肥系男神，减一斤一份惊喜'),
    candidate('7712151272702364697', '减肥系男神，我靠减重财富自由第一季'),
  ]);

  assert.deepEqual(groups.related.map((item) => item.seriesId), [
    '7712882686737533977',
    '7709139082772761624',
  ]);
  assert.deepEqual(groups.sameSeries.map((item) => item.seriesId), [
    '7712522500978002969',
    '7706825646403488793',
  ]);
});
