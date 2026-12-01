import { isPublicMediaUrl } from '../util/url.js';
import type {
  CatalogQuery,
  CatalogResult,
  DramaDetail,
  DramaSummary,
  Episode,
  ExternalSourceId,
  Genre,
  PlaySource,
  SearchResult,
} from '../types.js';

export interface ExternalRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  responseType: 'text' | 'json';
  maxBytes?: number;
}

export interface ExternalProvider {
  id: ExternalSourceId;
  label: string;
  /** Accepts a prefixed id or an official share URL. */
  parseSeriesId(value: unknown): string;
  isSeriesId(value: unknown): boolean;
  catalogRequest(query: CatalogQuery): ExternalRequest;
  parseCatalog(raw: unknown, query: CatalogQuery): CatalogResult;
  searchRequest(keyword: string, page: number): ExternalRequest;
  parseSearch(raw: unknown, keyword: string, page: number): SearchResult;
  detailRequest(seriesId: string): ExternalRequest;
  parseDetail(raw: unknown, seriesId: string): DramaDetail;
  /** External sources re-read public detail metadata before issuing a play URL. */
  playRequest(vid: string): ExternalRequest;
  parsePlay(raw: unknown, vid: string): PlaySource;
}

const UA = 'Mozilla/5.0';
const MAX = 8 * 1024 * 1024;

function text(value: unknown): string {
  return String(value ?? '').replace(/<[^>]*>/g, '').trim();
}

function httpsUrl(value: unknown, allowedHost?: RegExp): string {
  try {
    const url = new URL(String(value ?? ''));
    if (url.protocol !== 'https:' || url.username || url.password || !isPublicMediaUrl(url.href)) return '';
    if (allowedHost && !allowedHost.test(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

function nextData(raw: unknown): Record<string, unknown> {
  const html = String(raw ?? '');
  const match = html.match(/<script\b(?=[^>]*\bid=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
  if (!match) throw new Error('官网数据格式已变化，请稍后重试');
  try {
    const parsed = JSON.parse(match[1]!) as { props?: { pageProps?: Record<string, unknown> } };
    const props = parsed?.props?.pageProps;
    if (!props || typeof props !== 'object') throw new Error('invalid page props');
    return props;
  } catch {
    throw new Error('官网数据格式已变化，请稍后重试');
  }
}

function summary(input: {
  seriesId: string;
  title: string;
  cover?: string;
  episodeCount?: number;
  tags?: string[];
  source: ExternalSourceId;
  url?: string;
}): DramaSummary {
  return {
    seriesId: input.seriesId,
    title: input.title,
    cover: input.cover ?? '',
    episodeCount: input.episodeCount ?? 0,
    tags: input.tags ?? [],
    episodeLabel: '选集',
    completionStatus: 'unknown',
    publishedAt: null,
    rank: null,
    heat: '',
    url: input.url ?? '',
  };
}

function catalogResult(
  items: DramaSummary[],
  page: number,
  options: Partial<CatalogResult> = {},
): CatalogResult {
  const unique = new Map(items.map((item) => [item.seriesId, item]));
  const list = [...unique.values()];
  return {
    items: list,
    page,
    total: options.total ?? list.length,
    totalPages: options.totalPages ?? (list.length ? page : 0),
    genres: options.genres ?? [],
    pageTitle: options.pageTitle ?? '',
    sourceUrl: options.sourceUrl ?? '',
    unsupported: false,
    emptyMessage: list.length ? '' : '暂无可用剧集',
  };
}

function searchResult(items: DramaSummary[], keyword: string, page: number, hasMore: boolean, total: number): SearchResult {
  const unique = new Map(items.map((item) => [item.seriesId, item]));
  return { items: [...unique.values()], keyword, page, total, totalPages: 0, hasMore };
}

function detailOf(
  seriesId: string,
  title: string,
  cover: string,
  intro: string,
  tags: string[],
  episodes: Episode[],
  source: ExternalSourceId,
): DramaDetail {
  return {
    seriesId,
    title,
    cover,
    intro,
    tags,
    episodeLabel: `共 ${episodes.length} 集`,
    announcedTotal: episodes.length,
    total: episodes.length,
    webAccessibleEpisodes: episodes.filter((ep) => ep.webAvailable === true).length,
    episodes,
    source,
  };
}

function playOf(url: string, vid: string, source: ExternalSourceId, referer: string): PlaySource {
  return {
    url,
    vid,
    quality: 'source',
    width: null,
    height: null,
    codec: '',
    source,
    userAgent: UA,
    referer,
    expiresAt: null,
  };
}

function lockedPlay(source: ExternalSourceId, message: string): PlaySource {
  return {
    url: '',
    vid: '',
    quality: '',
    width: null,
    height: null,
    codec: '',
    source,
    userAgent: null,
    referer: null,
    expiresAt: null,
    ...({ locked: true, error: message } as Record<string, unknown>),
  } as PlaySource;
}

function isPlainId(value: string, pattern: RegExp): boolean {
  return pattern.test(value);
}

const NUM = /^\d{1,24}$/;
const TOKEN = /^[a-zA-Z0-9_-]{1,200}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/* ---------------------------------- DramaBox --------------------------------- */

const dramabox: ExternalProvider = {
  id: 'dramabox',
  label: 'DramaBox（海外）',
  parseSeriesId(value) {
    const raw = String(value ?? '').trim();
    if (raw.startsWith('dramabox:')) {
      const parts = raw.split(':');
      if (parts.length === 2 && isPlainId(parts[1]!, NUM)) return raw;
      throw new Error('DramaBox 剧集编号无效');
    }
    try {
      const url = new URL(raw);
      const id = url.pathname.match(/^\/(?:drama|movie)\/(\d{1,24})(?:\/|$)/)?.[1];
      if (url.protocol !== 'https:' || !['www.dramabox.com', 'www.dramaboxdb.com'].includes(url.hostname) || !id) {
        throw new Error('share');
      }
      return `dramabox:${id}`;
    } catch {
      throw new Error('请输入 DramaBox 英文官网剧集链接');
    }
  },
  isSeriesId(value) {
    return String(value ?? '').startsWith('dramabox:') && String(value).split(':').length === 2;
  },
  catalogRequest(query) {
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    return {
      url: `https://www.dramabox.com${page === 1 ? '/browse' : `/browse/0/${page}`}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.dramabox.com/', 'Accept-Language': 'en-US,en;q=0.9' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parseCatalog(raw, query) {
    const props = nextData(raw);
    const books = Array.isArray(props.bookList) ? props.bookList : [];
    const items = books.flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.bookId ?? '');
      const title = text(book.bookName ?? book.name);
      if (!isPlainId(id, NUM) || !title) return [];
      return [summary({
        seriesId: `dramabox:${id}`,
        title,
        cover: httpsUrl(book.cover ?? book.coverWap),
        episodeCount: Number(book.chapterCount ?? book.totalChapterNum) || 0,
        source: 'dramabox',
        url: `https://www.dramabox.com/drama/${id}`,
      })];
    });
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const pages = Number(props.pages);
    return catalogResult(items, page, {
      total: Number(props.totalNum) || 0,
      totalPages: Number.isSafeInteger(pages) && pages > 0 ? pages : 0,
      pageTitle: 'DramaBox（海外）',
      sourceUrl: 'https://www.dramabox.com/browse',
    });
  },
  searchRequest(keyword, page) {
    return {
      url: `https://www.dramabox.com/search?searchValue=${encodeURIComponent(keyword)}&page=${page}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.dramabox.com/', 'Accept-Language': 'en-US,en;q=0.9' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parseSearch(raw, keyword, page) {
    const props = nextData(raw);
    const books = Array.isArray(props.bookList) ? props.bookList : [];
    const items = books.flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.bookId ?? '');
      const title = text(book.bookName ?? book.name);
      if (!isPlainId(id, NUM) || !title) return [];
      return [summary({ seriesId: `dramabox:${id}`, title, cover: httpsUrl(book.cover ?? book.coverWap), source: 'dramabox' })];
    });
    return searchResult(items, keyword, page, Number(props.totalPage) > page, Number(props.totalNum) || 0);
  },
  detailRequest(seriesId) {
    const id = this.parseSeriesId(seriesId).split(':')[1]!;
    return {
      url: `https://www.dramabox.com/drama/${id}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.dramabox.com/', 'Accept-Language': 'en-US,en;q=0.9' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parseDetail(raw, seriesId) {
    const props = nextData(raw);
    const book = (props.bookInfo ?? {}) as Record<string, unknown>;
    const title = text(book.bookName ?? book.name);
    const cover = httpsUrl(book.cover ?? book.coverWap);
    const chapters = Array.isArray(props.chapterList) ? props.chapterList : [];
    const episodes: Episode[] = chapters.flatMap((value, index) => {
      const chapter = value as Record<string, unknown>;
      const cid = String(chapter.id ?? '');
      if (!isPlainId(cid, NUM)) return [];
      return [{
        vid: `${seriesId}:${cid}`,
        index: Number(chapter.index) + 1 || index + 1,
        title: text(chapter.name) || `第 ${index + 1} 集`,
        seriesId,
        seriesTitle: title,
        cover,
        webAvailable: chapter.unlock === true,
      }];
    });
    if (!title || !episodes.length) throw new Error('DramaBox 返回的剧集或分集数据异常');
    return detailOf(seriesId, title, cover, text(book.introduction), [], episodes, 'dramabox');
  },
  playRequest(vid) {
    const parts = String(vid).split(':');
    return {
      url: `https://www.dramabox.com/drama/${parts[1]}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.dramabox.com/' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parsePlay(raw, vid) {
    const parts = String(vid).split(':');
    const props = nextData(raw);
    const chapters = Array.isArray(props.chapterList) ? props.chapterList : [];
    const chapter = chapters.find((value) => String((value as Record<string, unknown>).id) === parts[2]) as
      | Record<string, unknown>
      | undefined;
    if (!chapter) throw new Error('DramaBox 未找到该分集');
    if (chapter.unlock !== true) return lockedPlay('dramabox', '该集未公开解锁，请在 DramaBox 官方平台确认观看权限');
    const url = httpsUrl(chapter.mp4, /(?:^|\.)dramaboxdb\.com$/i);
    if (!url || chapter.m3u8Flag === true || !/\.mp4$/i.test(new URL(url).pathname)) {
      throw new Error('DramaBox 当前仅支持官方公开未加密 MP4');
    }
    return playOf(url, vid, 'dramabox', 'https://www.dramabox.com/');
  },
};

/* ---------------------------------- ReelShort -------------------------------- */

const reelshort: ExternalProvider = {
  id: 'reelshort',
  label: 'ReelShort（海外）',
  parseSeriesId(value) {
    const raw = String(value ?? '').trim();
    if (raw.startsWith('reelshort:')) {
      const parts = raw.split(':');
      if (parts.length === 3 && isPlainId(parts[1]!, TOKEN) && SLUG.test(parts[2]!) && parts[2]!.length <= 200) return raw;
      throw new Error('ReelShort 剧集编号无效');
    }
    try {
      const url = new URL(raw);
      const match = url.pathname.match(/^\/movie\/([a-z0-9-]+)-([a-zA-Z0-9_]+)\/?$/);
      if (url.hostname !== 'www.reelshort.com' || !match) throw new Error('share');
      return `reelshort:${match[2]}:${match[1]}`;
    } catch {
      throw new Error('请输入 ReelShort 官网剧集链接');
    }
  },
  isSeriesId(value) {
    return String(value ?? '').startsWith('reelshort:');
  },
  catalogRequest() {
    return {
      url: 'https://www.reelshort.com/',
      headers: { 'User-Agent': UA, Referer: 'https://www.reelshort.com/', 'Accept-Language': 'en-US,en;q=0.9' },
      responseType: 'text',
      maxBytes: 4 * 1024 * 1024,
    };
  },
  parseCatalog(raw, query) {
    const props = nextData(raw);
    const fallback = (props.fallback ?? {}) as Record<string, unknown>;
    const hall = (fallback['/api/ms/hall/webInfo'] ?? {}) as Record<string, unknown>;
    const shelves = Array.isArray(hall.bookShelfList) ? hall.bookShelfList : [];
    const books = shelves.flatMap((shelf) => {
      const list = (shelf as Record<string, unknown>).books;
      return Array.isArray(list) ? list : [];
    });
    const items = books.slice(0, 12).flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.book_id ?? book._id ?? '');
      const title = text(book.book_title);
      const slugTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ +/g, '-');
      if (!isPlainId(id, TOKEN) || !title || !SLUG.test(slugTitle)) return [];
      return [summary({
        seriesId: `reelshort:${id}:${slugTitle}`,
        title,
        cover: httpsUrl(book.book_pic),
        episodeCount: Number(book.chapter_count) || 0,
        source: 'reelshort',
        url: `https://www.reelshort.com/movie/${slugTitle}-${id}`,
      })];
    });
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    return catalogResult(items, page, { totalPages: page === 1 ? 1 : 0, pageTitle: 'ReelShort（海外）', sourceUrl: 'https://www.reelshort.com/' });
  },
  searchRequest(keyword, page) {
    return {
      url: `https://www.reelshort.com/search?keywords=${encodeURIComponent(keyword)}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.reelshort.com/' },
      responseType: 'text',
      maxBytes: 4 * 1024 * 1024,
    };
  },
  parseSearch(raw, keyword, page) {
    const props = nextData(raw);
    const data = (props.data ?? {}) as Record<string, unknown>;
    const books = Array.isArray(data.books) ? data.books : [];
    const items = books.flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.book_id ?? book._id ?? '');
      const title = text(book.book_title);
      const slugTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ +/g, '-');
      if (!isPlainId(id, TOKEN) || !title || !SLUG.test(slugTitle)) return [];
      return [summary({ seriesId: `reelshort:${id}:${slugTitle}`, title, cover: httpsUrl(book.book_pic), source: 'reelshort' })];
    });
    return searchResult(items, keyword, page, false, items.length);
  },
  detailRequest(seriesId) {
    const parts = this.parseSeriesId(seriesId).split(':');
    return {
      url: `https://www.reelshort.com/movie/${parts[2]}-${parts[1]}`,
      headers: { 'User-Agent': UA, Referer: 'https://www.reelshort.com/' },
      responseType: 'text',
      maxBytes: 4 * 1024 * 1024,
    };
  },
  parseDetail(raw, seriesId) {
    const props = nextData(raw);
    const data = (props.data ?? {}) as Record<string, unknown>;
    const title = text(data.book_title);
    const cover = httpsUrl(data.book_pic);
    const list = Array.isArray(data.online_base) ? data.online_base : [];
    const seen = new Set<number>();
    const episodes: Episode[] = [];
    for (const value of list) {
      const ep = value as Record<string, unknown>;
      const number = Number(ep.serial_number);
      const chapterId = String(ep.chapter_id ?? '');
      if (!Number.isSafeInteger(number) || number <= 0 || number > 9999 || !isPlainId(chapterId, TOKEN)) continue;
      if (seen.has(number)) continue;
      seen.add(number);
      episodes.push({
        vid: `${seriesId}:${number}:${chapterId}`,
        index: number,
        title: text(ep.chapter_name) || `第 ${number} 集`,
        seriesId,
        seriesTitle: title,
        cover,
        webAvailable: !['locked', 'is_locked', 'is_lock', 'isCharge'].some(
          (key) => [true, 1, '1'].includes(ep[key] as boolean | number | string),
        ),
      });
    }
    if (!title || !episodes.length) throw new Error('ReelShort 返回的剧集或分集数据异常');
    return detailOf(seriesId, title, cover, text(data.special_desc), [], episodes, 'reelshort');
  },
  playRequest(vid) {
    const parts = String(vid).split(':');
    if (parts.length !== 5) throw new Error('ReelShort 分集编号无效');
    return {
      url: `https://www.reelshort.com/episodes/episode-${parts[3]}-${parts[2]}-${parts[1]}-${parts[4]}?play_time=1`,
      headers: { 'User-Agent': UA, Referer: 'https://www.reelshort.com/' },
      responseType: 'text',
      maxBytes: 4 * 1024 * 1024,
    };
  },
  parsePlay(raw, vid) {
    const props = nextData(raw);
    const data = (props.data ?? {}) as Record<string, unknown>;
    const parts = String(vid).split(':');
    if (Number(data.serial_number) !== Number(parts[3])) throw new Error('ReelShort 返回的分集与请求不一致');
    const url = httpsUrl(data.video_url);
    if (!url) return lockedPlay('reelshort', '该集未提供公开播放地址，请在 ReelShort 官方平台确认观看权限');
    return playOf(url, vid, 'reelshort', 'https://www.reelshort.com/');
  },
};

/* ----------------------------------- Hema ------------------------------------ */

const hema: ExternalProvider = {
  id: 'hema',
  label: '河马短剧',
  parseSeriesId(value) {
    const raw = String(value ?? '').trim();
    if (raw.startsWith('hema:')) {
      const parts = raw.split(':');
      if (parts.length === 2 && isPlainId(parts[1]!, NUM)) return raw;
      throw new Error('河马剧集编号无效');
    }
    try {
      const url = new URL(raw);
      const id = url.pathname.match(/^\/drama\/(\d{1,30})(?:\/|$)/)?.[1];
      if (url.hostname !== 'www.kuaikaw.cn' || !id) throw new Error('share');
      return `hema:${id}`;
    } catch {
      throw new Error('请输入河马官网剧集链接');
    }
  },
  isSeriesId(value) {
    return String(value ?? '').startsWith('hema:');
  },
  catalogRequest(query) {
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const slug = String(query.genre ?? '0');
    const path = slug === '0' && page === 1 ? '/browse' : `/browse/${slug}${page > 1 ? `/${page}` : ''}`;
    return {
      url: `https://www.kuaikaw.cn${path}`,
      headers: { 'User-Agent': UA, pname: 'www.kuaikaw.cn', Origin: 'https://www.kuaikaw.cn', Referer: 'https://www.kuaikaw.cn/' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parseCatalog(raw, query) {
    const props = nextData(raw);
    const genres: Genre[] = Array.isArray(props.typeThreeList)
      ? (props.typeThreeList as Array<Record<string, unknown>>).flatMap((item) => {
          const ids = Array.isArray(item.typeThreeIds) ? item.typeThreeIds : [];
          const label = text(item.name);
          return ids.length && label ? [{ slug: ids.map(String).join('-'), label }] : [];
        })
      : [];
    const books = Array.isArray(props.bookList) ? props.bookList : [];
    const items = books.flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.bookId ?? '');
      const title = text(book.bookName);
      if (!isPlainId(id, NUM) || !title) return [];
      return [summary({
        seriesId: `hema:${id}`,
        title,
        cover: httpsUrl(book.coverWap),
        episodeCount: Number(book.totalChapterNum) || 0,
        tags: Array.isArray(book.bookTypeThree)
          ? (book.bookTypeThree as Array<Record<string, unknown>>).map((tag) => text(tag.name)).filter(Boolean).slice(0, 4)
          : [],
        source: 'hema',
        url: `https://www.kuaikaw.cn/drama/${id}`,
      })];
    });
    return catalogResult(items, Math.max(1, Math.trunc(Number(query.page) || 1)), {
      genres,
      pageTitle: '河马短剧',
      sourceUrl: `https://www.kuaikaw.cn${String(query.genre ?? '') ? `/browse/${query.genre}` : '/browse'}`,
    });
  },
  searchRequest(keyword, page) {
    return {
      url: 'https://www.kuaikaw.cn/seo/video/6007',
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        pname: 'www.kuaikaw.cn',
        Origin: 'https://www.kuaikaw.cn',
        Referer: 'https://www.kuaikaw.cn/',
      },
      body: JSON.stringify({ sourceType: 1, keyword, index: page }),
      responseType: 'json',
      maxBytes: MAX,
    };
  },
  parseSearch(raw, keyword, page) {
    const response = (raw ?? {}) as Record<string, unknown>;
    const data = (response.data ?? {}) as Record<string, unknown>;
    const books = Array.isArray(data.bookList) ? data.bookList : [];
    const items = books.flatMap((value) => {
      const book = value as Record<string, unknown>;
      const id = String(book.bookId ?? '');
      const title = text(book.bookName);
      if (!isPlainId(id, NUM) || !title) return [];
      return [summary({ seriesId: `hema:${id}`, title, cover: httpsUrl(book.coverWap), source: 'hema' })];
    });
    return searchResult(items, keyword, page, data.isMore === 1 && items.length > 0, Number(data.totalSize) || 0);
  },
  detailRequest(seriesId) {
    const id = this.parseSeriesId(seriesId).split(':')[1]!;
    return {
      url: `https://www.kuaikaw.cn/drama/${id}`,
      headers: { 'User-Agent': UA, pname: 'www.kuaikaw.cn', Referer: 'https://www.kuaikaw.cn/' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parseDetail(raw, seriesId) {
    const props = nextData(raw);
    const book = (props.bookInfoVo ?? {}) as Record<string, unknown>;
    const title = text(book.bookName);
    const cover = httpsUrl(book.coverWap);
    const chapters = Array.isArray(props.chapterList) ? props.chapterList : [];
    const seen = new Set<string>();
    const episodes: Episode[] = [];
    for (const [index, value] of chapters.entries()) {
      const chapter = value as Record<string, unknown>;
      const cid = String(chapter.chapterId ?? '');
      if (!isPlainId(cid, NUM) || seen.has(cid)) continue;
      seen.add(cid);
      episodes.push({
        vid: `${seriesId}:${cid}`,
        index: Number(chapter.chapterIndex) || index + 1,
        title: text(chapter.chapterName) || `第 ${index + 1} 集`,
        seriesId,
        seriesTitle: title,
        cover,
        webAvailable: String(chapter.isCharge ?? '') === '0',
      });
    }
    if (!title || !episodes.length) throw new Error('河马返回的剧集或分集数据异常');
    return detailOf(seriesId, title, cover, '', [], episodes, 'hema');
  },
  playRequest(vid) {
    const parts = String(vid).split(':');
    return {
      url: `https://www.kuaikaw.cn/drama/${parts[1]}`,
      headers: { 'User-Agent': UA, pname: 'www.kuaikaw.cn', Referer: 'https://www.kuaikaw.cn/' },
      responseType: 'text',
      maxBytes: MAX,
    };
  },
  parsePlay(raw, vid) {
    const parts = String(vid).split(':');
    const props = nextData(raw);
    const chapters = Array.isArray(props.chapterList) ? props.chapterList : [];
    const chapter = chapters.find((value) => String((value as Record<string, unknown>).chapterId) === parts[2]) as
      | Record<string, unknown>
      | undefined;
    if (!chapter) throw new Error('河马未找到该分集');
    if (String(chapter.isCharge ?? '') !== '0') {
      return lockedPlay('hema', `第 ${Number(chapter.chapterIndex) || ''} 集当前锁定，请在河马官方平台确认可看范围`);
    }
    const video = (chapter.chapterVideoVo ?? {}) as Record<string, unknown>;
    const url = httpsUrl(video.mp4720p ?? video.mp4);
    if (!url) throw new Error('河马未提供有效 HTTPS 播放地址');
    return playOf(url, vid, 'hema', 'https://www.kuaikaw.cn/');
  },
};

/* ---------------------------------- Xifan ------------------------------------ */

const XIFAN_API = 'https://xifan-api-cn.youlishipin.com';
const xifanHeaders = { 'User-Agent': UA, Accept: 'application/json' };

function xifanContents(result: Record<string, unknown>): Array<Record<string, unknown>> {
  const elements = Array.isArray(result.elements) ? result.elements : [];
  return elements.flatMap((element) => {
    const contents = (element as Record<string, unknown>).contents;
    return Array.isArray(contents) ? contents as Array<Record<string, unknown>> : [];
  });
}

const xifan: ExternalProvider = {
  id: 'xifan',
  label: '西饭短剧',
  parseSeriesId(value) {
    const raw = String(value ?? '').trim();
    if (raw.startsWith('xifan:')) {
      const parts = raw.split(':');
      if (parts.length === 3 && parts.slice(1).every((part) => isPlainId(part, TOKEN))) return raw;
      throw new Error('西饭剧集编号无效');
    }
    throw new Error('西饭仅支持 `xifan:来源:剧集ID` 形式的编号');
  },
  isSeriesId(value) {
    return String(value ?? '').startsWith('xifan:');
  },
  catalogRequest(query) {
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const params = new URLSearchParams({
      reqType: 'aggregationPage',
      offset: String((page - 1) * 30),
      version: '2001001',
      androidVersionCode: '28',
    });
    return { url: `${XIFAN_API}/xifan/drama/portalPage?${params}`, headers: xifanHeaders, responseType: 'json', maxBytes: MAX };
  },
  parseCatalog(raw, query) {
    const result = (raw ?? {}) as Record<string, unknown>;
    const items = xifanContents(result).flatMap((value) => {
      const item = (value.duanjuVo ?? {}) as Record<string, unknown>;
      const source = String(item.source ?? '');
      const id = String(item.duanjuId ?? '');
      const title = text(item.title);
      if (!isPlainId(source, TOKEN) || !isPlainId(id, TOKEN) || !title) return [];
      return [summary({
        seriesId: `xifan:${source}:${id}`,
        title,
        cover: httpsUrl(item.coverImageUrl),
        episodeCount: Number(item.total) || 0,
        tags: Array.isArray(item.categories) ? (item.categories as unknown[]).map(text).filter(Boolean).slice(0, 4) : [],
        source: 'xifan',
      })];
    });
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    return catalogResult(items, page, { pageTitle: '西饭短剧', sourceUrl: XIFAN_API });
  },
  searchRequest(keyword, page) {
    const params = new URLSearchParams({
      keyword,
      pageIndex: String(page),
      version: '2001001',
      androidVersionCode: '28',
    });
    return { url: `${XIFAN_API}/xifan/search/getSearchList?${params}`, headers: xifanHeaders, responseType: 'json', maxBytes: MAX };
  },
  parseSearch(raw, keyword, page) {
    const result = (raw ?? {}) as Record<string, unknown>;
    const items = xifanContents(result).flatMap((value) => {
      const item = (value.duanjuVo ?? {}) as Record<string, unknown>;
      const source = String(item.source ?? '');
      const id = String(item.duanjuId ?? '');
      const title = text(item.title);
      if (!isPlainId(source, TOKEN) || !isPlainId(id, TOKEN) || !title) return [];
      return [summary({ seriesId: `xifan:${source}:${id}`, title, cover: httpsUrl(item.coverImageUrl), source: 'xifan' })];
    });
    return searchResult(items, keyword, page, items.length > 0, 0);
  },
  detailRequest(seriesId) {
    const parts = this.parseSeriesId(seriesId).split(':');
    const params = new URLSearchParams({
      source: parts[1]!,
      duanjuId: parts[2]!,
      version: '2001001',
      androidVersionCode: '28',
    });
    return { url: `${XIFAN_API}/xifan/drama/getDuanjuInfo?${params}`, headers: xifanHeaders, responseType: 'json', maxBytes: MAX };
  },
  parseDetail(raw, seriesId) {
    const result = (raw ?? {}) as Record<string, unknown>;
    const parts = this.parseSeriesId(seriesId).split(':');
    if (result.source !== parts[1] || String(result.duanjuId) !== parts[2] || !Array.isArray(result.episodeList)) {
      throw new Error('西饭返回的剧集与请求不一致');
    }
    const episodes: Episode[] = (result.episodeList as Array<Record<string, unknown>>).flatMap((ep, index) => {
      const id = String(ep.episodeId ?? '');
      if (!isPlainId(id, TOKEN)) return [];
      return [{
        vid: `${seriesId}:${id}`,
        index: Number(ep.index) || index + 1,
        title: text(ep.title) || `第 ${index + 1} 集`,
        seriesId,
        seriesTitle: text(result.title) || '未命名短剧',
        cover: httpsUrl(result.coverImageUrl),
        webAvailable: ep.unlock === true,
      }];
    }).sort((a, b) => a.index - b.index);
    if (!episodes.length) throw new Error('西饭分集列表为空');
    return detailOf(
      seriesId,
      text(result.title) || '未命名短剧',
      httpsUrl(result.coverImageUrl),
      '',
      [],
      episodes,
      'xifan',
    );
  },
  playRequest(vid) {
    const parts = String(vid).split(':');
    if (parts.length !== 4) throw new Error('西饭分集编号无效');
    const params = new URLSearchParams({
      source: parts[1]!,
      duanjuId: parts[2]!,
      version: '2001001',
      androidVersionCode: '28',
    });
    return { url: `${XIFAN_API}/xifan/drama/getDuanjuInfo?${params}`, headers: xifanHeaders, responseType: 'json', maxBytes: MAX };
  },
  parsePlay(raw, vid) {
    const parts = String(vid).split(':');
    const result = (raw ?? {}) as Record<string, unknown>;
    const episodes = Array.isArray(result.episodeList) ? result.episodeList as Array<Record<string, unknown>> : [];
    const ep = episodes.find((item) => String(item.episodeId) === parts[3]);
    if (!ep) throw new Error('西饭未找到该分集');
    if (ep.unlock !== true) {
      return lockedPlay('xifan', `第 ${Number(ep.index) || ''} 集当前锁定，请在西饭官方 App 确认可看范围`);
    }
    const url = httpsUrl(ep.playUrl);
    if (!url) throw new Error('西饭未提供有效 HTTPS 播放地址');
    return playOf(url, vid, 'xifan', XIFAN_API);
  },
};

const providers: Record<ExternalSourceId, ExternalProvider> = { dramabox, reelshort, hema, xifan };

export function getExternalSource(id: unknown): ExternalProvider | null {
  return typeof id === 'string' && id in providers ? providers[id as ExternalSourceId] : null;
}

/** Detects a prefixed external series/vid id (e.g. `dramabox:123`). */
export function externalSourceOf(value: unknown): ExternalSourceId | null {
  const prefix = String(value ?? '').split(':')[0];
  return getExternalSource(prefix)?.id ?? null;
}

export function listExternalSources(): Array<{ id: ExternalSourceId; label: string }> {
  return Object.values(providers).map(({ id, label }) => ({ id, label }));
}
