import type {
  CatalogQuery,
  CatalogResult,
  DetailQuery,
  DramaDetail,
  DramaSummary,
  PlayQuery,
  PlaySource,
  SearchQuery,
  SearchResult,
  SeriesCandidate,
  SeriesFieldsQuery,
  SeriesFieldsResult,
  SeriesSearchResult,
} from './types.js';

/**
 * The four operations every transport must expose. `HongguoService` and the
 * BFF client both satisfy this interface, so the UI never knows which mode is
 * active.
 */
export interface HongguoApi {
  listCatalog(query?: CatalogQuery): Promise<CatalogResult>;
  search(keyword: string, query?: SearchQuery): Promise<SearchResult>;
  getDetail(seriesId: string, query?: DetailQuery): Promise<DramaDetail>;
  getPlaySource(query: PlayQuery): Promise<PlaySource>;
  /** Optional search suggestions. */
  suggest?(prefix: string): Promise<string[]>;
  /** Optional App new-release catalog. */
  listNewReleases?(): Promise<DramaSummary[]>;
  /** Optional sequel discovery, implemented by HongguoService and the BFF client. */
  searchSeries?(keyword: string, query?: SearchQuery & { afterSeason?: number }): Promise<SeriesSearchResult>;
  findSequels?(
    series: Pick<SeriesCandidate, 'seriesId' | 'title'>,
    options?: { localCandidates?: SeriesCandidate[]; query?: SearchQuery },
  ): Promise<SeriesSearchResult>;
  /** Optional official series-field lookup; only the signed BFF implements it. */
  fetchSeriesFields?(query: SeriesFieldsQuery): Promise<SeriesFieldsResult>;
  /** Official series-season list from `getCommonPlan` (series tab). */
  listSeriesPlan?(seriesId: string): Promise<SeriesFieldsResult>;
}
