import type { HongguoApi } from './api.js';
import { createMemoryCache } from './cache.js';
import * as constants from './constants.js';
import { md5 } from './crypto/md5.js';
import { sm3 } from './crypto/sm3.js';
import { toHex } from './crypto/hex.js';
import { HongguoError, isRetryableError, toHongguoError } from './errors.js';
import { createFetchHttpClient } from './http/fetch-client.js';
import { createConsoleLogger, parseLogLevel, silentLogger, LOG_LEVELS, type LogLevel } from './logger.js';
import * as ports from './ports.js';
import { buildCatalogUrl, parseCatalogByKind, parseCatalogPage, parseRankingPage } from './providers/catalog.js';
import { findAppVid, mergeEpisodeList, parseEpisodeListHtml } from './providers/episodes.js';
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
  toSeriesCandidate,
} from './providers/series.js';
import {
  isProtectedPlayerPage,
  parseFallbackPlayPayload,
  parseVideoObjectPlaySource,
} from './providers/play.js';
import {
  buildSearchUrl,
  normalizeKeyword,
  parseSearchResponse,
  toSearchResult,
} from './providers/search.js';
import { buildSuggestUrl, parseSuggestResponse } from './providers/suggest.js';
import { HongguoService } from './service.js';
import * as types from './types.js';
import { readRouterData, findCategoryLoader, findPlayerLoader, loaderDataOf } from './util/router-data.js';
import {
  asArray,
  cleanText,
  cleanUrl,
  decodeHtml,
  firstNonEmpty,
  isRecord,
  normalizeVideoUrl,
  safeCover,
  stripTags,
  toInteger,
} from './util/text.js';
import { isHttpsPublicUrl, isPublicMediaUrl, normalizeSeriesId, normalizeVid, seriesIdFromShareUrl } from './util/url.js';

export type { HongguoApi };
export { createMemoryCache };
export { SITE_ORIGIN, EXTERNAL_SOURCE_HOSTS } from './constants.js';
export { constants, ports, types };
export { md5, sm3, toHex };
export { HongguoError, isRetryableError, toHongguoError };
export { createFetchHttpClient };
export { createConsoleLogger, parseLogLevel, silentLogger, LOG_LEVELS };
export type { LogLevel } from './logger.js';
export { HongguoService };
export { buildCatalogUrl, parseCatalogByKind, parseCatalogPage, parseRankingPage };
export { getExternalSource, externalSourceOf, listExternalSources } from './providers/external.js';
export type { ExternalProvider, ExternalRequest } from './providers/external.js';
export { findAppVid, mergeEpisodeList, parseEpisodeListHtml };
export {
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
  toSeriesCandidate,
};
export { isProtectedPlayerPage, parseFallbackPlayPayload, parseVideoObjectPlaySource };
export { buildSearchUrl, normalizeKeyword, parseSearchResponse, toSearchResult };
export { buildSuggestUrl, parseSuggestResponse };
export { readRouterData, findCategoryLoader, findPlayerLoader, loaderDataOf };
export {
  asArray,
  cleanText,
  cleanUrl,
  decodeHtml,
  firstNonEmpty,
  isRecord,
  normalizeVideoUrl,
  safeCover,
  stripTags,
  toInteger,
};
export { isHttpsPublicUrl, isPublicMediaUrl, normalizeSeriesId, normalizeVid, seriesIdFromShareUrl };

export type * from './types.js';
export type * from './ports.js';
export type { FetchHttpClientOptions } from './http/fetch-client.js';
export type { HongguoErrorKind, HongguoErrorOptions } from './errors.js';
export type { HongguoServiceOptions } from './service.js';
export type { RouterData } from './util/router-data.js';
export type { ParsedSearch } from './providers/search.js';
export type { PlayParseContext } from './providers/play.js';
export type { PublicMetadata } from './providers/catalog.js';
