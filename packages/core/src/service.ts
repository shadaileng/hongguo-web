import { createMemoryCache } from './cache.js';
import {
  CATALOG_CACHE_TTL_MS,
  DEFAULT_HEADERS,
  DETAIL_CACHE_TTL_MS,
  FALLBACK_PLAY_ENDPOINT,
  MAX_PAGE_BYTES,
  PLAY_CACHE_TTL_MS,
  REQUEST_TIMEOUT_MS,
  SEARCH_CACHE_TTL_MS,
  SEARCH_RETRIES,
  SEARCH_RETRY_DELAY_MS,
  SITE_ORIGIN,
} from './constants.js';
import { HongguoError, toHongguoError } from './errors.js';
import { silentLogger } from './logger.js';
import type { CachePort, Clock, EpisodeListPort, HttpClient, Logger } from './ports.js';
import type { ExternalProvider, ExternalRequest } from './providers/external.js';
import { buildCatalogUrl, parseCatalogByKind } from './providers/catalog.js';
import { detailFromEpisodeList, mergeEpisodeList, parseEpisodeListHtml } from './providers/episodes.js';
import {
  isProtectedPlayerPage,
  parseFallbackPlayPayload,
  parseVideoObjectPlaySource,
} from './providers/play.js';
import { buildSearchUrl, normalizeKeyword, parseSearchResponse, toSearchResult } from './providers/search.js';
import { buildSuggestUrl, parseSuggestResponse } from './providers/suggest.js';
import {
  filterSequels as filterSeriesSequels,
  nextSeasonQueries,
  parseSeasonTitle,
  rankUniqueSeries,
  sourceOfSeriesId,
  toSeriesCandidate,
} from './providers/series.js';
import type {
  CatalogQuery,
  CatalogResult,
  DetailQuery,
  DramaDetail,
  PlayQuery,
  PlaySource,
  SearchQuery,
  SearchResult,
  SeriesCandidate,
  SeriesSearchResult,
} from './types.js';
import { normalizeSeriesId, normalizeVid } from './util/url.js';

export interface HongguoServiceOptions {
  http: HttpClient;
  cache?: CachePort;
  clock?: Clock;
  logger?: Logger;
  siteOrigin?: string;
  requestTimeoutMs?: number;
  catalogTtlMs?: number;
  searchTtlMs?: number;
  detailTtlMs?: number;
  playTtlMs?: number;
  /** Optional signed App list used to fill episodes hidden from guests. */
  episodeListPort?: EpisodeListPort;
}

const systemClock: Clock = { now: () => Date.now() };
const EXTERNAL_IDS = new Set(['dramabox', 'reelshort', 'hema', 'xifan']);

/** Cheap prefix check; the full provider module is loaded only on demand. */
function isExternalSource(value: unknown): boolean {
  return EXTERNAL_IDS.has(String(value ?? '').split(':')[0]);
}

/** Pull a short human-readable reason out of an upstream error payload. */
function upstreamErrorDetail(payload: unknown): string {
  if (typeof payload === 'string') return payload.trim().slice(0, 200);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '';
  const record = payload as Record<string, unknown>;
  const nested = record.error;
  const nestedMessage =
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? (nested as Record<string, unknown>).message
      : undefined;
  const value = record.message ?? record.code ?? nestedMessage;
  return typeof value === 'string' ? value.trim().slice(0, 200) : '';
}

/** Only short machine codes are logged; messages may embed signed URLs. */
function episodeListErrorLabel(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return /^[A-Z][A-Z0-9_]{2,39}$/.test(message) ? message : 'UNKNOWN';
}

function failureMessage(label: string, status: number, detail: string): string {
  const suffix = detail ? `（${detail}）` : '';
  if (status === 408) return `${label}超时，请稍后重试${suffix}`;
  if (status === 429) return `${label}请求过于频繁，请稍后重试${suffix}`;
  const reason = detail || `HTTP ${status}`;
  if (status >= 500) return `${label}服务暂不可用（${reason}）`;
  if (status >= 400) return `${label}接口已变化（${reason}）`;
  return `${label}失败（${reason}）`;
}

/**
 * The extracted core, expressed only in terms of ports. Both the Node BFF and
 * the pure-browser client instantiate this same class with different adapters.
 */
export class HongguoService {
  private readonly http: HttpClient;
  private readonly cache: CachePort;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly siteOrigin: string;
  private readonly requestTimeoutMs: number;
  private readonly catalogTtlMs: number;
  private readonly searchTtlMs: number;
  private readonly detailTtlMs: number;
  private readonly playTtlMs: number;
  private readonly episodeListPort: EpisodeListPort | undefined;
  /** Last full episode list per series, kept across TTL expiry so a degraded
   *  guest list cannot overwrite it while playback is in progress. */
  private readonly lastGoodDetails = new Map<string, DramaDetail>();

  constructor(options: HongguoServiceOptions) {
    this.http = options.http;
    this.clock = options.clock ?? systemClock;
    this.cache = options.cache ?? createMemoryCache(() => this.clock.now());
    this.logger = options.logger ?? silentLogger;
    this.siteOrigin = (options.siteOrigin ?? SITE_ORIGIN).replace(/\/$/, '');
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
    this.catalogTtlMs = options.catalogTtlMs ?? CATALOG_CACHE_TTL_MS;
    this.searchTtlMs = options.searchTtlMs ?? SEARCH_CACHE_TTL_MS;
    this.detailTtlMs = options.detailTtlMs ?? DETAIL_CACHE_TTL_MS;
    this.playTtlMs = options.playTtlMs ?? PLAY_CACHE_TTL_MS;
    this.episodeListPort = options.episodeListPort;
  }

  clearCache(): void {
    this.cache.clear();
    this.lastGoodDetails.clear();
  }

  async listCatalog(query: CatalogQuery = {}): Promise<CatalogResult> {
    const external = query.source && isExternalSource(query.source)
      ? (await import('./providers/external.js')).getExternalSource(query.source)
      : null;
    if (external) {
      const page = Math.max(1, Math.trunc(Number(query.page) || 1));
      const key = `catalog:${external.id}:${page}:${query.genre ?? ''}`;
      const cached = query.forceRefresh ? undefined : this.cache.get<CatalogResult>(key);
      if (cached) return cached;
      this.logger.debug('catalog:external', external.id);
      const request = external.catalogRequest({ ...query, page });
      const raw = await this.requestExternal(request, external.id);
      const result = external.parseCatalog(raw, { ...query, page });
      this.cache.set(key, result, this.catalogTtlMs);
      return result;
    }
    const built = buildCatalogUrl(query);
    const key = `catalog:${built.url}`;
    if (!query.forceRefresh) {
      const cached = this.cache.get<CatalogResult>(key);
      if (cached) return cached;
    }
    this.logger.debug('catalog:fetch', built.url);
    const html = await this.getText(built.url, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    const result = parseCatalogByKind(
      html,
      {
        category: built.category,
        page: built.page,
        sourceUrl: built.url,
        ranking: built.ranking,
      },
      this.clock.now(),
    );
    this.cache.set(key, result, this.catalogTtlMs);
    return result;
  }

  async search(keyword: string, query: SearchQuery = {}): Promise<SearchResult> {
    const normalized = normalizeKeyword(keyword);
    if (!normalized) throw new HongguoError('请输入 1 至 200 字的搜索词', 'input');
    if (normalized.length > 200) throw new HongguoError('请输入 1 至 200 字的搜索词', 'input');
    const page = Math.max(1, Math.min(50, Math.trunc(Number(query.page) || 1)));
    const external = query.source && isExternalSource(query.source)
      ? (await import('./providers/external.js')).getExternalSource(query.source)
      : null;
    if (external) {
      const key = `search:${external.id}:${normalized}:${page}`;
      const cached = query.forceRefresh ? undefined : this.cache.get<SearchResult>(key);
      if (cached) return cached;
      this.logger.debug('search:external', external.id);
      const raw = await this.requestExternal(external.searchRequest(normalized, page), external.id);
      const result = external.parseSearch(raw, normalized, page);
      this.cache.set(key, result, this.searchTtlMs);
      return result;
    }
    const key = `search:${normalized}:${page}`;
    if (!query.forceRefresh) {
      const cached = this.cache.get<SearchResult>(key);
      if (cached) return cached;
    }

    // One bounded retry for transient upstream failures. Format/input errors are
    // returned immediately: another request cannot fix a changed payload shape.
    const startedAt = this.clock.now();
    let lastError: unknown;
    for (let attempt = 0; ; attempt += 1) {
      const remaining = this.requestTimeoutMs - (this.clock.now() - startedAt);
      if (remaining < 1000) {
        throw new HongguoError('搜索超时，请稍后重试', 'timeout', { cause: lastError });
      }
      const url = buildSearchUrl(normalized, page);
      this.logger.debug('search:fetch', url);
      try {
        const payload = await this.requestJson(url, {
          headers: {
            Accept: 'application/json, text/plain, */*',
            Referer: `${this.siteOrigin}/`,
          },
          timeoutMs: Math.min(this.requestTimeoutMs, remaining),
          label: '搜索',
        });
        const result = toSearchResult(parseSearchResponse(payload), normalized);
        this.cache.set(key, result, this.searchTtlMs);
        return result;
      } catch (error) {
        lastError = error;
        const normalizedError = error instanceof HongguoError ? error : toHongguoError(error, '搜索失败');
        const canRetry =
          attempt < SEARCH_RETRIES &&
          normalizedError.retryable &&
          normalizedError.kind !== 'format' &&
          !normalizedError.fallback;
        if (!canRetry) throw error;
        const delay = SEARCH_RETRY_DELAY_MS * (attempt + 1);
        const left = this.requestTimeoutMs - (this.clock.now() - startedAt);
        if (left < delay + 1000) {
          throw new HongguoError('搜索超时，请稍后重试', 'timeout', { cause: error });
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * One primary search plus at most two bounded supplement queries for the
   * next season. Search failures are reported, never thrown as 5xx.
   */
  async searchSeries(
    keyword: string,
    query: SearchQuery & { afterSeason?: number } = {},
  ): Promise<SeriesSearchResult> {
    const kw = String(keyword ?? '').trim();
    if (!kw || kw.length > 200) {
      return { success: false, keyword: kw, results: [], candidates: [], partial: false, error: '请输入 1 至 200 字的搜索词' };
    }
    const startedAt = this.clock.now();
    const deadline = startedAt + this.requestTimeoutMs;
    const primary = await this.search(kw, query);
    const results = primary.items.map(toSeriesCandidate);
    const candidates = [...results];
    const parsed = parseSeasonTitle(kw);
    const supplements: string[] = [];

    if (parsed.base && !parsed.invalid && parsed.season <= 99) {
      if (parsed.explicit) {
        const exact = candidates.some((item) => {
          const title = parseSeasonTitle(item.title);
          return title.base === parsed.base && title.season === parsed.season;
        });
        if (!exact) supplements.push(parsed.base);
      } else {
        const seasons = candidates
          .map((item) => parseSeasonTitle(item.title))
          .filter((item) => item.base === parsed.base && !item.invalid);
        if (seasons.length) {
          const known = new Set(seasons.map((item) => item.season));
          let next = (query.afterSeason ?? parsed.season) + 1;
          while (next <= 99 && known.has(next)) next += 1;
          supplements.push(...nextSeasonQueries(parsed.base, next));
        }
      }
    }

    const errors: string[] = [];
    if (primary.total === 0) errors.push('主搜索未返回结果');
    for (const supplement of supplements.slice(0, 2)) {
      if (this.clock.now() >= deadline) {
        errors.push('搜索时间预算已用完');
        break;
      }
      try {
        const response = await this.search(supplement, query);
        candidates.push(...response.items.map(toSeriesCandidate));
        if (response.total === 0) errors.push(`补充搜索无结果：${supplement}`);
      } catch (error) {
        errors.push(error instanceof Error ? error.message.slice(0, 120) : 'UNKNOWN');
      }
    }

    const ranked = rankUniqueSeries(candidates, kw);
    return {
      success: true,
      keyword: kw,
      results: ranked,
      candidates: ranked,
      partial: errors.length > 0,
      ...(errors.length ? { error: errors.join('；') } : {}),
    };
  }

  /** Finds sequels of a series, preferring local candidates before searching. */
  async findSequels(
    series: Pick<SeriesCandidate, 'seriesId' | 'title'>,
    options: { localCandidates?: SeriesCandidate[]; query?: SearchQuery } = {},
  ): Promise<SeriesSearchResult> {
    const parsed = parseSeasonTitle(series.title);
    const source = sourceOfSeriesId(series.seriesId);
    if (!parsed.base || parsed.invalid || !source) {
      return {
        success: false,
        keyword: series.title,
        results: [],
        candidates: [],
        partial: false,
        error: '剧名或季数无法识别，请按完整剧名搜索',
      };
    }
    const local = options.localCandidates
      ? filterSeriesSequels(series, options.localCandidates, parsed.season)
      : [];
    try {
      const response = await this.searchSeries(parsed.base, {
        ...options.query,
        source: options.query?.source ?? (source === 'hongguo' ? undefined : source),
        afterSeason: parsed.season,
      });
      if (!response.success) throw new Error(response.error || '来源搜索失败');
      const candidates = [...local, ...response.candidates];
      return {
        success: true,
        keyword: parsed.base,
        results: filterSeriesSequels(series, candidates, parsed.season),
        candidates,
        partial: response.partial,
        ...(response.error ? { error: response.error } : {}),
      };
    } catch (error) {
      return {
        success: local.length > 0,
        keyword: parsed.base,
        results: local,
        candidates: local,
        partial: true,
        error: `联网查找未完成：${error instanceof Error ? error.message.slice(0, 120) : 'UNKNOWN'}`,
      };
    }
  }

  /** Returns search suggestions; failures degrade to an empty list. */
  async suggest(prefix: string): Promise<string[]> {
    const query = String(prefix ?? '').trim();
    if (!query || query.length > 50) return [];
    const key = `suggest:${query}`;
    const cached = this.cache.get<string[]>(key);
    if (cached) return cached;
    try {
      const payload = await this.requestJson(buildSuggestUrl(query), {
        headers: { Accept: 'application/json' },
        label: '联想',
      });
      const result = parseSuggestResponse(payload);
      this.cache.set(key, result, this.searchTtlMs);
      return result;
    } catch {
      return [];
    }
  }

  async getDetail(input: string, query: DetailQuery = {}): Promise<DramaDetail> {
    let external: ExternalProvider | null = null;
    if ((query.source && isExternalSource(query.source)) || isExternalSource(input)) {
      const module = await import('./providers/external.js');
      external = query.source
        ? module.getExternalSource(query.source)
        : module.getExternalSource(module.externalSourceOf(input));
    }
    if (external) {
      const id = external.parseSeriesId(input);
      const key = `detail:${external.id}:${id}`;
      const cached = query.forceRefresh ? undefined : this.cache.get<DramaDetail>(key);
      if (cached) return cached;
      this.logger.debug('detail:external', id);
      const detail = external.parseDetail(await this.requestExternal(external.detailRequest(id), external.id), id);
      this.cache.set(key, detail, this.detailTtlMs);
      return detail;
    }
    const id = normalizeSeriesId(input);
    if (!id) throw new HongguoError('无效的剧集 ID', 'input');
    const key = `detail:${id}`;
    if (!query.forceRefresh) {
      const cached = this.cache.get<DramaDetail>(key);
      if (cached) return cached;
    }

    const candidates = [
      `${this.siteOrigin}/player/${encodeURIComponent(id)}`,
      `${this.siteOrigin}/detail?series_id=${encodeURIComponent(id)}`,
    ];
    let firstError: unknown;
    for (const url of candidates) {
      try {
        this.logger.debug('detail:fetch', url);
        const html = await this.getText(url);
        const detail = await this.completeDetail(parseEpisodeListHtml(html, id));
        this.cache.set(key, detail, this.detailTtlMs);
        return detail;
      } catch (error) {
        firstError ??= error;
      }
    }
    // The public site can serve a JS challenge page to datacenter IPs: the HTML
    // parses as a normal 200 but contains no _ROUTER_DATA. Both candidates above
    // then fail, which used to make /api/detail a hard 502. Fall back to the
    // signed App list so history, detail and autoplay still get episodes.
    if (this.episodeListPort) {
      try {
        const snapshot = await this.episodeListPort.fetchEpisodeList(id);
        if (snapshot.episodes.length > 0) {
          const detail = detailFromEpisodeList(snapshot);
          this.cache.set(key, detail, this.detailTtlMs);
          this.logger.warn(`detail:public-page-fallback episodes=${detail.episodes.length}`);
          return detail;
        }
      } catch (error) {
        this.logger.warn(`detail:signed-fallback-failed ${episodeListErrorLabel(error)}`);
      }
    }
    const message = firstError instanceof Error ? firstError.message : '未知错误';
    throw new HongguoError(`获取分集失败：${message}`, 'upstream', { cause: firstError });
  }

  async getPlaySource(query: PlayQuery): Promise<PlaySource> {
    let external: ExternalProvider | null = null;
    if (isExternalSource(query.vid) || (query.source && isExternalSource(query.source))) {
      const module = await import('./providers/external.js');
      const detected = module.externalSourceOf(query.vid) ?? query.source ?? null;
      external = detected ? module.getExternalSource(detected) : null;
    }
    if (external) {
      const vid = String(query.vid ?? '').trim();
      if (!vid) throw new HongguoError('无效的外部片源分集 ID', 'input');
      const key = `play:${external.id}:${vid}`;
      const cached = query.forceRefresh ? undefined : this.cache.get<PlaySource>(key);
      if (cached) return cached;
      const source = external.parsePlay(await this.requestExternal(external.playRequest(vid), external.id), vid);
      if (!source.url) {
        const message = (source as unknown as { error?: string }).error ?? '该集暂未提供公开播放地址';
        throw new HongguoError(message, 'preview-only');
      }
      this.cache.set(key, source, this.playTtlMs);
      return source;
    }
    const vid = normalizeVid(query.vid);
    if (!vid) throw new HongguoError('无效的分集视频 ID', 'input');
    const seriesId = query.seriesId ? normalizeSeriesId(query.seriesId) : '';
    this.logger.debug('play:start', vid, `series=${seriesId || '-'}`, `quality=${query.quality ?? 'auto'}`, `refresh=${query.forceRefresh ? '1' : '0'}`);
    const key = `play:${vid}`;
    if (!query.forceRefresh) {
      const cached = this.cache.get<PlaySource>(key);
      if (cached) {
        this.logger.debug('play:cache-hit', vid, `source=${cached.source}`, `quality=${cached.quality}`);
        return cached;
      }
    }

    let lastError: unknown;
    // The fallback endpoint is authoritative: when it says a video is not
    // publicly available, that is the message worth showing.
    let primaryError: HongguoError | null = null;

    // 1. The public fallback endpoint used by the official web player.
    try {
      const payload = await this.postJson(FALLBACK_PLAY_ENDPOINT, { item_id: vid }, 8_000);
      const source = parseFallbackPlayPayload(payload, {
        vid,
        seriesId: seriesId || undefined,
        siteOrigin: this.siteOrigin,
        now: this.clock.now(),
      });
      if (source) {
        this.logger.debug('play:resolved', vid, `source=${source.source}`, `quality=${source.quality}`, `cache=set`);
        this.cache.set(key, source, this.playTtlMs);
        return source;
      }
      lastError = new HongguoError('官网公开兜底接口未返回有效片源', 'not-found');
    } catch (error) {
      lastError = error;
      if (error instanceof HongguoError) primaryError = error;
    }

    // 2. JSON-LD `VideoObject.contentUrl` on the public player page.
    const candidates = seriesId
      ? [`${this.siteOrigin}/player/${encodeURIComponent(seriesId)}/${encodeURIComponent(vid)}`]
      : [];
    candidates.push(`${this.siteOrigin}/player/_/${encodeURIComponent(vid)}`);

    for (const url of candidates) {
      try {
        const html = await this.getText(url, { timeoutMs: 6_000 });
        if (isProtectedPlayerPage(html)) {
          throw new HongguoError('该分集在官网仅提供预览，请稍后重试或使用 App 片源', 'preview-only');
        }
        const source = parseVideoObjectPlaySource(html, {
          vid,
          seriesId: seriesId || undefined,
          siteOrigin: this.siteOrigin,
          now: this.clock.now(),
        });
        if (source) {
          this.cache.set(key, source, this.playTtlMs);
          return source;
        }
        lastError = new HongguoError('播放页未找到可播放的直链', 'not-found');
      } catch (error) {
        lastError = error;
        if (error instanceof HongguoError && error.kind === 'preview-only') throw error;
      }
    }

    const detail = lastError instanceof Error ? lastError.message : '未知错误';
    if (primaryError) throw primaryError;
    throw toHongguoError(
      lastError instanceof HongguoError
        ? lastError
        : new HongguoError(`未找到可播放片源：${detail}`, 'not-found', { cause: lastError }),
    );
  }

  /**
   * Fills guest-visible gaps with the signed App list. Any failure is logged by
   * code only and degrades to the public list: the detail page must stay usable
   * even when the signed gateway is blocked.
   */
  private async completeDetail(detail: DramaDetail): Promise<DramaDetail> {
    if (!this.episodeListPort) return detail;
    const announced = detail.announcedTotal ?? detail.episodes.length;
    if (announced <= detail.episodes.length) return detail;
    try {
      const snapshot = await this.episodeListPort.fetchEpisodeList(detail.seriesId);
      const merged = mergeEpisodeList(detail, snapshot);
      if (merged.total > detail.total) {
        this.logger.debug('detail:episode-list-merged', `${detail.total}->${merged.total}`);
      }
      if (merged.episodes.length > detail.episodes.length) {
        this.lastGoodDetails.delete(detail.seriesId);
        this.lastGoodDetails.set(detail.seriesId, merged);
        if (this.lastGoodDetails.size > 64) {
          const oldest = this.lastGoodDetails.keys().next().value;
          if (oldest !== undefined) this.lastGoodDetails.delete(oldest);
        }
      }
      return merged;
    } catch (error) {
      const label = episodeListErrorLabel(error);
      this.logger.warn(`detail:episode-list-fallback ${label}`);
      const lastGood = this.lastGoodDetails.get(detail.seriesId);
      if (lastGood && lastGood.episodes.length > detail.episodes.length) {
        this.logger.debug('detail:episode-list-reused', `${detail.episodes.length}->${lastGood.episodes.length}`);
        return {
          ...lastGood,
          episodeListFallback: `官方全集列表暂不可用（${label}），当前继续显示已缓存的完整集数`,
        };
      }
      return {
        ...detail,
        episodeListFallback: `官方全集列表暂不可用（${label}），当前仅显示公开可见集数`,
      };
    }
  }

  private async requestExternal(request: ExternalRequest, sourceId?: string): Promise<unknown> {
    const response = await this.http.request<unknown>({
      url: request.url,
      method: request.method ?? 'GET',
      headers: request.headers,
      body: request.body,
      responseType: request.responseType,
      timeoutMs: this.requestTimeoutMs,
      maxBytes: request.maxBytes ?? MAX_PAGE_BYTES,
      redirect: 'manual',
    });
    if (response.status < 200 || response.status >= 300) {
      const source = sourceId ? `「${sourceId}」` : '片源';
      if (response.status === 403) {
        throw new HongguoError(`外部片源${source}搜索被拒绝（HTTP 403），请在设置中切回红果源`, 'upstream', {
          status: response.status,
          retryable: false,
        });
      }
      if (response.status === 429) {
        throw new HongguoError(`外部片源${source}请求过于频繁（HTTP 429），请稍后重试`, 'upstream', {
          status: response.status,
          retryable: true,
        });
      }
      throw new HongguoError(`外部片源${source}请求失败（HTTP ${response.status}）`, 'upstream', {
        status: response.status,
      });
    }
    return response.data;
  }

  private async getText(
    url: string,
    options: { timeoutMs?: number; headers?: Record<string, string> } = {},
  ): Promise<string> {
    const response = await this.http.request<string>({
      url,
      method: 'GET',
      headers: { ...DEFAULT_HEADERS, ...options.headers },
      responseType: 'text',
      timeoutMs: options.timeoutMs ?? this.requestTimeoutMs,
      maxBytes: MAX_PAGE_BYTES,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new HongguoError(`请求失败（HTTP ${response.status}）`, 'upstream', {
        status: response.status,
      });
    }
    return typeof response.data === 'string' ? response.data : String(response.data ?? '');
  }

  private async requestJson(
    url: string,
    options: { timeoutMs?: number; headers?: Record<string, string>; label?: string } = {},
  ): Promise<unknown> {
    const label = options.label ?? '请求';
    const response = await this.http.request<unknown>({
      url,
      method: 'GET',
      headers: { ...DEFAULT_HEADERS, ...options.headers },
      responseType: 'json',
      timeoutMs: options.timeoutMs ?? this.requestTimeoutMs,
      maxBytes: 2 * 1024 * 1024,
    });
    if (response.status < 200 || response.status >= 300) {
      const detail = upstreamErrorDetail(response.data);
      const message = failureMessage(label, response.status, detail);
      if (response.status === 408) {
        throw new HongguoError(message, 'timeout', { status: response.status });
      }
      if (response.status === 429) {
        throw new HongguoError(message, 'upstream', { status: response.status, retryable: true });
      }
      if (response.status >= 500) {
        throw new HongguoError(message, 'upstream', { status: response.status, retryable: true });
      }
      if (response.status >= 400) {
        throw new HongguoError(message, 'format', { status: response.status, fallback: true });
      }
      throw new HongguoError(message, 'upstream', { status: response.status });
    }
    return response.data;
  }

  private async postJson(url: string, body: unknown, timeoutMs: number): Promise<unknown> {
    const response = await this.http.request<unknown>({
      url,
      method: 'POST',
      headers: {
        ...DEFAULT_HEADERS,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      responseType: 'json',
      timeoutMs,
      maxBytes: 64 * 1024,
      redirect: 'manual',
    });
    if (response.status !== 200) {
      const payload = response.data as { error?: unknown } | null;
      const code = typeof payload?.error === 'string' ? payload.error : '';
      if (response.status === 403 || code === 'public_fallback_unavailable') {
        throw new HongguoError(
          '该分集暂未开放公开片源（官网限制），请返回详情选择其他分集或稍后重试',
          'preview-only',
          { status: response.status, fallback: true },
        );
      }
      throw new HongguoError(`片源接口返回 HTTP ${response.status}`, 'upstream', {
        status: response.status,
        fallback: true,
      });
    }
    return response.data;
  }
}
