import {
  CATEGORIES,
  RANKINGS,
  SITE_ORIGIN,
} from '../constants.js';
import { HongguoError } from '../errors.js';
import type { CatalogResult, DramaSummary, Genre } from '../types.js';
import { decodeHtml, isRecord, toInteger } from '../util/text.js';
import { findCategoryLoader, readRouterData } from '../util/router-data.js';

export interface PublicMetadata {
  episodeLabel: string;
  completionStatus: DramaSummary['completionStatus'];
  publishedAt: number | null;
}

export function isCategory(value: string): boolean {
  return (CATEGORIES as readonly string[]).includes(value);
}

export function isRanking(value: string): boolean {
  return (RANKINGS as readonly string[]).includes(value);
}

export function publicMetadata(item: Record<string, any> | undefined, now = Date.now()): PublicMetadata {
  const episodeLabel =
    typeof item?.episode_right_text === 'string' ? item.episode_right_text.trim().slice(0, 80) : '';
  const completionStatus: DramaSummary['completionStatus'] =
    /^(?:全\s*\d+\s*集|已完结|完结)$/.test(episodeLabel)
      ? 'completed'
      : /连载|更新至\s*\d+\s*集/.test(episodeLabel)
        ? 'ongoing'
        : 'unknown';
  const raw = Number(item?.first_visible_time);
  const timestamp = raw < 1e12 ? raw * 1000 : raw;
  const publishedAt =
    Number.isFinite(timestamp) && timestamp > 0 && timestamp <= now ? timestamp : null;
  return { episodeLabel, completionStatus, publishedAt };
}

function emptyResult(sourceUrl: string, page: number, pageTitle = ''): CatalogResult {
  return {
    items: [],
    page,
    total: 0,
    totalPages: 0,
    genres: [],
    pageTitle,
    sourceUrl,
    unsupported: false,
    emptyMessage: '',
  };
}

/** Parse a `/category/{type}[/{genre}]` page's `_ROUTER_DATA`. */
export function parseCatalogPage(
  html: string,
  category: string,
  page: number,
  sourceUrl: string,
  now = Date.now(),
): CatalogResult {
  const router = readRouterData(html);
  const data = findCategoryLoader(router, category);
  if (!data || data.isSuccess === false || !Array.isArray(data.recommendList)) {
    throw new HongguoError('来源目录暂不可用，请重试或打开来源页面', 'format', { fallback: true });
  }
  const pageTitle = typeof data.seo?.title === 'string' ? data.seo.title : '';
  if (category === 'comic') {
    return {
      ...emptyResult(sourceUrl, 1, pageTitle),
      unsupported: true,
      emptyMessage: '漫画属于图文阅读，暂不支持视频播放或下载；请切换「漫剧」或打开来源页面阅读。',
    };
  }
  const seen = new Set<string>();
  const items: DramaSummary[] = [];
  for (const raw of data.recommendList as unknown[]) {
    if (!isRecord(raw)) continue;
    const id = String(raw.series_id ?? '');
    const title = typeof raw.series_name === 'string' ? raw.series_name.trim() : '';
    if (!/^\d{6,}$/.test(id) || !title || seen.has(id)) continue;
    seen.add(id);
    const tags = Array.isArray(raw.tags)
      ? raw.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 4)
      : [];
    items.push({
      seriesId: id,
      title,
      cover: typeof raw.series_cover === 'string' ? raw.series_cover : '',
      episodeCount: Number(raw.episode_cnt) || 0,
      tags,
      rank: null,
      heat: '',
      url: `${SITE_ORIGIN}/detail?series_id=${id}`,
      ...publicMetadata(raw, now),
    });
  }
  const genres: Genre[] = [];
  for (const row of Array.isArray(data.selectorList) ? data.selectorList : []) {
    if (!isRecord(row) || !Array.isArray(row.items)) continue;
    for (const item of row.items) {
      if (!isRecord(item)) continue;
      const slug = String(item.selector_item_id ?? '');
      const label = typeof item.show_name === 'string' ? item.show_name : '';
      if (/^[a-z0-9-]+$/.test(slug) && label) genres.push({ slug, label });
    }
  }
  return {
    items,
    page: Number(data.pagination?.pageNum) || page,
    total: Number(data.pagination?.total) || 0,
    totalPages: Number(data.pagination?.totalPages) || 0,
    genres,
    pageTitle,
    sourceUrl,
    unsupported: false,
    emptyMessage: '',
  };
}

/**
 * Parse a `/rank/{board}` page. The streaming SSR payload is embedded in a
 * `mergeLoaderData` script argument, with rendered `<article>` cards as a
 * fallback when that payload is absent.
 */
export function parseRankingPage(
  html: string,
  category: string,
  page: number,
  sourceUrl: string,
  now = Date.now(),
): CatalogResult {
  const text = (value: unknown) => decodeHtml(String(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  const source = String(html);
  let data: Record<string, any> | undefined;

  for (const script of source.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = script[1] ?? '';
    if (!/data-fn-name=["']mergeLoaderData["']/.test(attrs)) continue;
    const encoded = attrs.match(/data-fn-args=(?:"([^"]*)"|'([^']*)')/);
    if (!encoded) continue;
    try {
      const args = JSON.parse(decodeHtml(encoded[1] ?? encoded[2] ?? ''));
      if (!Array.isArray(args) || args[0] !== `rank_${category}/page` || !Array.isArray(args[1])) continue;
      const content = args[1].find(
        (item: unknown) => isRecord(item) && item.key === 'content' && item.routerDataFnName === 'p',
      );
      if (isRecord(content) && Array.isArray(content.routerDataFnArgs) && content.routerDataFnArgs[0]) {
        const parsed = JSON.parse(content.routerDataFnArgs[0]);
        if (isRecord(parsed)) data = parsed;
      }
    } catch {
      /* some streamed responses only expose rendered cards */
    }
  }

  const seen = new Set<string>();
  const normalize = (item: Record<string, any>): DramaSummary | null => {
    const id = String(item.seriesId ?? '');
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const rank = Number(item.rank);
    if (!/^\d{6,}$/.test(id) || !title || !Number.isSafeInteger(rank) || rank < 1 || seen.has(id)) return null;
    seen.add(id);
    const cover = typeof item.cover === 'string' && /^https?:\/\//.test(item.cover) ? item.cover : '';
    return {
      seriesId: id,
      title,
      cover,
      episodeCount: Array.isArray(item.episodeVids) ? item.episodeVids.length : 0,
      tags: Array.isArray(item.tags)
        ? item.tags.filter((tag: unknown): tag is string => typeof tag === 'string').slice(0, 4)
        : [],
      rank,
      heat: typeof item.heatText === 'string' ? item.heatText.trim() : '',
      url: `${SITE_ORIGIN}/detail?series_id=${id}`,
      ...publicMetadata(item, now),
    };
  };

  let items: DramaSummary[] =
    data && data.isSuccess !== false && Array.isArray(data.rankList)
      ? (data.rankList as unknown[])
          .map((item) => (isRecord(item) ? normalize(item) : null))
          .filter((item): item is DramaSummary => item !== null)
      : [];

  if (items.length === 0) {
    for (const match of source.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
      const article = match[1] ?? '';
      const heading = article.match(/<h2\b[^>]*\bid=["']rank-title-(\d+)["'][^>]*>([\s\S]*?)<\/h2>/i);
      if (!heading || !article.includes(`/detail?series_id=${heading[1]}`)) continue;
      const cover = article.match(/<img\b[^>]*\bsrc=(?:"([^"]*)"|'([^']*)')/i);
      const tags = article.match(/<p\b[^>]*class=["'][^"']*pc-categories-[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const item = normalize({
        seriesId: heading[1],
        title: text(heading[2]),
        rank: article.match(/<span\b[^>]*>\s*(\d+)\s*<\/span>/i)?.[1],
        heatText: text(article).match(/[\d.,]+\s*[万亿]?\s*热度/)?.[0] ?? '',
        cover: cover ? decodeHtml(cover[1] ?? cover[2] ?? '') : '',
        tags: tags
          ? Array.from(tags[1]?.matchAll(/<span\b[^>]*>([\s\S]*?)<\/span>/gi) ?? [], (tag) => text(tag[1]))
          : [],
      });
      if (item) items.push(item);
    }
  }

  if (items.length === 0) {
    throw new HongguoError('来源榜单暂不可用，请重试或打开来源页面', 'format', { fallback: true });
  }

  const nav = source.match(/<nav\b[^>]*aria-label=["']榜单分页["'][^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? '';
  const current =
    Number(data?.pagination?.pageNum) ||
    Number(nav.match(/aria-current=["']page["'][^>]*>(\d+)/)?.[1]) ||
    page;
  const pages = Array.from(nav.matchAll(/href=["']([^"']+)["']/g), (match) => {
    try {
      const url = new URL(decodeHtml(match[1] ?? ''), SITE_ORIGIN);
      return url.origin === SITE_ORIGIN && url.pathname === `/rank/${category}`
        ? Number(url.searchParams.get('page')) || 1
        : 0;
    } catch {
      return 0;
    }
  });
  const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return {
    items,
    page: current,
    total: 0,
    totalPages: Number(data?.pagination?.totalPages) || Math.max(current, ...pages),
    genres: [],
    pageTitle: titleMatch ? text(titleMatch[1]) : '',
    sourceUrl,
    unsupported: false,
    emptyMessage: '',
  };
}

export function buildCatalogUrl(options: { category?: string; genre?: string; page?: number } = {}): {
  url: string;
  ranking: boolean;
  category: string;
  page: number;
} {
  const category = String(options.category ?? 'real-drama');
  const ranking = isRanking(category);
  if (!isCategory(category) && !ranking) {
    throw new HongguoError('无效的目录分类', 'input');
  }
  const genre = String(options.genre ?? '');
  if (genre && (!/^[a-z0-9-]+$/.test(genre) || ranking)) {
    throw new HongguoError('无效的目录题材', 'input');
  }
  const page = Math.max(1, toInteger(options.page, 1) || 1);
  const url = `${SITE_ORIGIN}/${ranking ? 'rank' : 'category'}/${category}${genre ? `/${genre}` : ''}${
    page > 1 ? `?page=${page}` : ''
  }`;
  return { url, ranking, category, page };
}

export function parseCatalogByKind(
  html: string,
  options: { category: string; page: number; sourceUrl: string; ranking: boolean },
  now = Date.now(),
): CatalogResult {
  return options.ranking
    ? parseRankingPage(html, options.category, options.page, options.sourceUrl, now)
    : parseCatalogPage(html, options.category, options.page, options.sourceUrl, now);
}
