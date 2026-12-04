import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  filterSequels,
  groupRelatedSeries,
  nextSeasonQueries,
  parseSeasonTitle,
  rankUniqueSeries,
  sourceOfSeriesId,
  type SeriesCandidate,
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
  // Sequel before prequel; duplicates, other titles and other sources are dropped.
  assert.deepEqual(groups.related.map((item) => item.seriesId), ['4', '2']);
  assert.deepEqual(groups.sameSeries.map((item) => item.seriesId), ['5', '1']);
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
