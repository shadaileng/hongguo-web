import {
  HongguoError,
  type HongguoErrorKind,
} from '@hongguo/core/error';
import type {
  CatalogQuery,
  CatalogResult,
  DetailQuery,
  DramaDetail,
  DramaSummary,
  HongguoApi,
  PlayQuery,
  PlaySource,
  SearchQuery,
  SearchResult,
  SeriesCandidate,
  SeriesFieldsQuery,
  SeriesFieldsResult,
  SeriesSearchResult,
} from '@hongguo/core';

export interface BffClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface ErrorPayload {
  error?: { message?: string; kind?: HongguoErrorKind; status?: number; retryable?: boolean };
  message?: string;
}

function queryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Thin REST client for `apps/server`. */
export class BffClient implements HongguoApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: BffClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  listCatalog(query: CatalogQuery = {}): Promise<CatalogResult> {
    return this.request<CatalogResult>(
      `/api/catalog${queryString({
        category: query.category,
        genre: query.genre,
        page: query.page,
        source: query.source,
        refresh: query.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  search(keyword: string, query: SearchQuery = {}): Promise<SearchResult> {
    return this.request<SearchResult>(
      `/api/search${queryString({
        q: keyword,
        page: query.page,
        source: query.source,
        refresh: query.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  getDetail(seriesId: string, query: DetailQuery = {}): Promise<DramaDetail> {
    return this.request<DramaDetail>(
      `/api/detail/${encodeURIComponent(seriesId)}${queryString({
        source: query.source,
        refresh: query.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  listNewReleases(): Promise<DramaSummary[]> {
    return this.request<DramaSummary[]>('/api/new-releases');
  }

  suggest(prefix: string): Promise<string[]> {
    return this.request<string[]>(`/api/suggest${queryString({ q: prefix })}`);
  }

  searchSeries(keyword: string, query: SearchQuery & { afterSeason?: number } = {}): Promise<SeriesSearchResult> {
    return this.request<SeriesSearchResult>(
      `/api/series/search${queryString({
        q: keyword,
        afterSeason: query.afterSeason,
        page: query.page,
        source: query.source,
        refresh: query.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  findSequels(
    series: Pick<SeriesCandidate, 'seriesId' | 'title'>,
    options: { query?: SearchQuery } = {},
  ): Promise<SeriesSearchResult> {
    return this.request<SeriesSearchResult>(
      `/api/series/sequels/${encodeURIComponent(series.seriesId)}${queryString({
        title: series.title,
        source: options.query?.source,
        refresh: options.query?.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  fetchSeriesFields(query: SeriesFieldsQuery): Promise<SeriesFieldsResult> {
    return this.request<SeriesFieldsResult>('/api/series/related', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesId: query.seriesId, candidateIds: query.candidateIds }),
    });
  }

  listSeriesPlan(seriesId: string): Promise<SeriesFieldsResult> {
    return this.request<SeriesFieldsResult>(
      `/api/series/plan/${encodeURIComponent(seriesId)}`,
    );
  }

  getPlaySource(query: PlayQuery): Promise<PlaySource> {
    return this.request<PlaySource>(
      `/api/play${queryString({
        vid: query.vid,
        seriesId: query.seriesId,
        source: query.source,
        quality: query.quality,
        refresh: query.forceRefresh ? 1 : undefined,
      })}`,
    );
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: { Accept: 'application/json', ...(init.headers ?? {}) },
        signal: controller.signal,
      });
    } catch (error) {
      throw new HongguoError(
        controller.signal.aborted
          ? 'BFF 请求超时，请检查服务是否启动'
          : `无法连接 BFF：${error instanceof Error ? error.message : '未知错误'}`,
        'upstream',
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (error) {
        throw new HongguoError('BFF 返回了非 JSON 响应', 'format', { cause: error, status: response.status });
      }
    }

    if (!response.ok) {
      const errorPayload = (payload ?? {}) as ErrorPayload;
      const message =
        errorPayload.error?.message ??
        errorPayload.message ??
        `BFF 请求失败（HTTP ${response.status}）`;
      const kind = errorPayload.error?.kind ?? 'upstream';
      const retryable =
        typeof errorPayload.error?.retryable === 'boolean'
          ? errorPayload.error.retryable
          : response.status >= 500 || response.status === 429;
      throw new HongguoError(message, kind, { status: response.status, retryable });
    }
    return payload as T;
  }
}

export function createBffClient(options: BffClientOptions): HongguoApi {
  return new BffClient(options);
}

export type {
  CatalogQuery,
  CatalogResult,
  DetailQuery,
  DramaDetail,
  DramaSummary,
  HongguoApi,
  PlayQuery,
  PlaySource,
  SearchQuery,
  SearchResult,
  SeriesFieldsQuery,
  SeriesFieldsResult,
};
