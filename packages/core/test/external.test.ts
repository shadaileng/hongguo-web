import assert from 'node:assert/strict';
import { test } from 'node:test';
import { externalSourceOf, getExternalSource } from '../src/providers/external.js';
import type { ExternalProvider } from '../src/providers/external.js';

function page(props: unknown): string {
  return `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props } })}</script></html>`;
}

function book(provider: ExternalProvider, raw: unknown, query: Parameters<ExternalProvider['parseCatalog']>[1]) {
  return provider.parseCatalog(raw, query);
}

test('external source detection and registry', () => {
  assert.equal(externalSourceOf('dramabox:123'), 'dramabox');
  assert.equal(externalSourceOf('reelshort:X:slug'), 'reelshort');
  assert.equal(externalSourceOf('hema:42'), 'hema');
  assert.equal(externalSourceOf('xifan:jiuzhou:123'), 'xifan');
  assert.equal(externalSourceOf('7704577081954274328'), null);
  for (const id of ['dramabox', 'reelshort', 'hema', 'xifan'] as const) {
    assert.ok(getExternalSource(id));
  }
});

test('dramabox parses SSR catalog, search, detail and public MP4', () => {
  const provider = getExternalSource('dramabox')!;
  const drama = {
    bookId: '123',
    bookName: '海外剧',
    cover: 'https://p6-novel.byteimg.com/a.jpg',
    chapterCount: 2,
    introduction: '简介',
  };
  const catalog = book(provider, page({ bookList: [drama], pages: 3, totalNum: 30 }), { page: 1 });
  assert.equal(catalog.items[0]?.seriesId, 'dramabox:123');
  assert.equal(catalog.totalPages, 3);
  const search = provider.parseSearch(page({ bookList: [drama], totalPage: 4, totalNum: 40 }), '海外', 1);
  assert.equal(search.items.length, 1);
  assert.equal(search.hasMore, true);

  const chapters = [
    { id: '11', index: 0, name: '第1集', unlock: true, mp4: 'https://v1.dramaboxdb.com/a.mp4' },
    { id: '12', index: 1, name: '第2集', unlock: false, mp4: 'https://v1.dramaboxdb.com/b.mp4' },
  ];
  const detail = provider.parseDetail(page({ bookInfo: drama, chapterList: chapters }), 'dramabox:123');
  assert.equal(detail.episodes.length, 2);
  assert.equal(detail.episodes[1]?.webAvailable, false);
  const play = provider.parsePlay(page({ chapterList: chapters }), 'dramabox:123:11');
  assert.equal(play.url, 'https://v1.dramaboxdb.com/a.mp4');
  const locked = provider.parsePlay(page({ chapterList: chapters }), 'dramabox:123:12');
  assert.equal(locked.url, '');
  assert.match((locked as unknown as { error: string }).error, /未公开解锁/);
});

test('hema parses SSR catalog and locked/unlocked play URLs', () => {
  const provider = getExternalSource('hema')!;
  const bookData = { bookId: '88', bookName: '河马剧', coverWap: 'https://img.example.com/a.jpg', totalChapterNum: 2 };
  const catalog = book(provider, page({
    typeThreeList: [{ name: '都市', typeThreeIds: ['1'] }],
    bookList: [bookData],
    page: 1,
  }), { page: 1 });
  assert.equal(catalog.items[0]?.seriesId, 'hema:88');
  assert.equal(catalog.genres[0]?.label, '都市');

  const search = provider.parseSearch(
    { retCode: 0, data: { bookList: [bookData], isMore: 1, totalSize: 12 } },
    '河马',
    1,
  );
  assert.equal(search.items.length, 1);
  assert.equal(search.total, 12);

  const chapters = [
    { chapterId: '1', chapterIndex: 1, chapterName: '第1集', isCharge: '0', chapterVideoVo: { mp4720p: 'https://v.kuaikaw.cn/a.mp4' } },
    { chapterId: '2', chapterIndex: 2, chapterName: '第2集', isCharge: '1', chapterVideoVo: {} },
  ];
  const detail = provider.parseDetail(page({ bookInfoVo: bookData, chapterList: chapters }), 'hema:88');
  assert.equal(detail.total, 2);
  assert.equal(detail.episodes[0]?.webAvailable, true);
  const play = provider.parsePlay(page({ chapterList: chapters }), 'hema:88:1');
  assert.equal(play.url, 'https://v.kuaikaw.cn/a.mp4');
  assert.equal(provider.parsePlay(page({ chapterList: chapters }), 'hema:88:2').url, '');
});

test('xifan parses JSON portal, search, detail and play', () => {
  const provider = getExternalSource('xifan')!;
  const vo = {
    source: 'jiuzhou',
    duanjuId: '123',
    title: '西饭剧',
    coverImageUrl: 'https://img.example.com/b.jpg',
    categories: ['都市', '逆袭'],
  };
  const portal = { elements: [{ contents: [{ duanjuVo: vo }] }], hasMore: true };
  const catalog = book(provider, portal, { page: 1 });
  assert.equal(catalog.items[0]?.seriesId, 'xifan:jiuzhou:123');
  assert.deepEqual(catalog.items[0]?.tags, ['都市', '逆袭']);
  const search = provider.parseSearch(portal, '西饭', 1);
  assert.equal(search.items.length, 1);

  const detailPayload = {
    source: 'jiuzhou',
    duanjuId: '123',
    title: '西饭剧',
    episodeList: [
      { episodeId: 'e1', index: 1, title: '第1集', unlock: true, playUrl: 'https://v.youlishipin.com/a.mp4' },
      { episodeId: 'e2', index: 2, title: '第2集', unlock: false, playUrl: '' },
    ],
  };
  const detail = provider.parseDetail(detailPayload, 'xifan:jiuzhou:123');
  assert.equal(detail.episodes[1]?.webAvailable, false);
  const play = provider.parsePlay(detailPayload, 'xifan:jiuzhou:123:e1');
  assert.equal(play.url, 'https://v.youlishipin.com/a.mp4');
});

test('reelshort parses SSR shelves, detail and episode page', () => {
  const provider = getExternalSource('reelshort')!;
  const books = [{ book_id: 'abc123', book_title: 'My Drama', book_pic: 'https://img.example.com/c.jpg', chapter_count: 2 }];
  const catalog = book(provider, page({
    fallback: { '/api/ms/hall/webInfo': { bookShelfList: [{ bookshelf_name: '热门', books }] } },
  }), { page: 1 });
  assert.equal(catalog.items[0]?.seriesId, 'reelshort:abc123:my-drama');
  const search = provider.parseSearch(page({ data: { books } }), 'My Drama', 1);
  assert.equal(search.items.length, 1);

  const onlineBase = [
    { serial_number: 1, chapter_id: 'c1', chapter_name: 'Ep 1' },
    { serial_number: 2, chapter_id: 'c2', chapter_name: 'Ep 2', is_locked: true },
  ];
  const detail = provider.parseDetail(page({ data: { book_title: 'My Drama', online_base: onlineBase } }), 'reelshort:abc123:my-drama');
  assert.equal(detail.episodes.length, 2);
  assert.equal(detail.episodes[1]?.webAvailable, false);
  const play = provider.parsePlay(
    page({ data: { serial_number: 1, video_url: 'https://v.reelshort.com/a.mp4' } }),
    'reelshort:abc123:my-drama:1:c1',
  );
  assert.equal(play.url, 'https://v.reelshort.com/a.mp4');
});
