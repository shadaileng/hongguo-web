import { SEARCH_ENDPOINT, SITE_ORIGIN } from '../constants.js';
import { HongguoError } from '../errors.js';
import type { DramaSummary, SearchResult } from '../types.js';
import { cleanText, cleanUrl, isRecord } from '../util/text.js';

export function normalizeKeyword(value: unknown): string {
  return String(value ?? '').normalize('NFKC').trim();
}

function safeCover(value: unknown): string {
  const url = cleanUrl(value);
  return /^https?:\/\//i.test(url) ? url : '';
}

function episodeCountOf(video: Record<string, any>): number {
  const count = Number(video.episode_cnt);
  if (Number.isInteger(count) && count > 0) return count;
  const right = String(video.episode_right_text ?? '');
  const match = right.match(/(\d+)\s*集/);
  return match ? Number(match[1]) : 0;
}

function tagsOf(video: Record<string, any>): string[] {
  const list = Array.isArray(video.tags)
    ? video.tags
    : Array.isArray(video.category_list)
      ? video.category_list
      : [];
  const tags: string[] = [];
  for (const item of list) {
    const label = typeof item === 'string' ? item : item?.name ?? item?.tag_name ?? item?.title;
    const text = String(label ?? '').trim();
    if (text && !tags.includes(text)) tags.push(text);
    if (tags.length >= 4) break;
  }
  return tags;
}

export interface ParsedSearch {
  items: DramaSummary[];
  total: number;
  totalPages: number;
  page: number;
  hasMore: boolean;
}

/** Convert the undocumented `/api/search/result` payload into domain results. */
export function parseSearchResponse(payload: unknown): ParsedSearch {
  if (payload == null || payload === '') {
    throw new HongguoError('搜索响应为空', 'upstream');
  }
  if (typeof payload === 'string') {
    throw new HongguoError('搜索返回了网页内容', 'upstream');
  }
  if (!isRecord(payload)) {
    throw new HongguoError('搜索返回异常数据', 'format', { fallback: true });
  }
  if (typeof payload.code === 'string') {
    throw new HongguoError(`搜索服务暂不可用（${payload.message || payload.code}）`, 'upstream');
  }
  if (!Array.isArray(payload.searchList)) {
    throw new HongguoError('搜索返回异常数据', 'format', { fallback: true });
  }

  const items: DramaSummary[] = [];
  const seen = new Set<string>();
  for (const raw of payload.searchList as unknown[]) {
    if (!isRecord(raw)) continue;
    const videoData = raw.video_data;
    const video = isRecord(videoData) && Object.keys(videoData).length > 0 ? videoData : raw;
    const seriesId = String(video.series_id ?? raw.series_id ?? raw.keyword ?? '').trim();
    const title = cleanText(video.series_name ?? video.series_title ?? raw.name ?? video.title ?? '');
    if (!/^\d{6,}$/.test(seriesId) || !title || seen.has(seriesId)) continue;
    seen.add(seriesId);
    items.push({
      seriesId,
      title,
      cover: safeCover(video.series_cover ?? video.cover ?? ''),
      episodeCount: episodeCountOf(video),
      tags: tagsOf(video),
      episodeLabel: typeof video.episode_right_text === 'string' ? video.episode_right_text.trim() : '',
      completionStatus: 'unknown',
      publishedAt: null,
      rank: null,
      heat: '',
      url: `${SITE_ORIGIN}/detail?series_id=${seriesId}`,
    });
  }

  if (items.length === 0 && payload.searchList.length > 0) {
    throw new HongguoError('搜索返回的条目无法识别', 'format', { fallback: true });
  }

  const total = Number(payload.totalCount);
  const totalPages = Number(payload.totalPages);
  const page = Number(payload.pageNum);
  return {
    items,
    total: Number.isFinite(total) && total >= 0 ? total : items.length,
    totalPages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 0,
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    hasMore: payload.hasMore === true,
  };
}

export function buildSearchUrl(keyword: string, page: number): string {
  const url = new URL(SEARCH_ENDPOINT);
  url.searchParams.set('aid', '8662');
  url.searchParams.set('query', keyword);
  url.searchParams.set('page', String(page));
  return url.toString();
}

export function toSearchResult(parsed: ParsedSearch, keyword: string): SearchResult {
  return { ...parsed, keyword };
}
