export type CompletionStatus = 'completed' | 'ongoing' | 'unknown';

export interface DramaSummary {
  seriesId: string;
  title: string;
  cover: string;
  episodeCount: number;
  tags: string[];
  episodeLabel: string;
  completionStatus: CompletionStatus;
  publishedAt: number | null;
  rank: number | null;
  heat: string;
  url: string;
}

export interface Genre {
  slug: string;
  label: string;
}

export interface CatalogResult {
  items: DramaSummary[];
  page: number;
  total: number;
  totalPages: number;
  genres: Genre[];
  pageTitle: string;
  sourceUrl: string;
  unsupported: boolean;
  emptyMessage: string;
}

export interface SearchResult {
  items: DramaSummary[];
  keyword: string;
  page: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface Episode {
  vid: string;
  index: number;
  title: string;
  seriesId: string;
  seriesTitle: string;
  cover: string;
  webAvailable: boolean | null;
  /** Only present when the episode came from the signed App list. */
  locked?: boolean;
  /** Numeric App vid for the same episode, when the public vid is a token. */
  appVid?: string;
}

/** One entry from the signed App episode-list endpoint. */
export interface EpisodeListEntry {
  vid: string;
  index: number;
  title: string;
  cover: string;
  locked: boolean;
}

/** Normalised signed App episode list, independent of its transport. */
export interface EpisodeListSnapshot {
  seriesId: string;
  title: string;
  cover: string;
  intro: string;
  episodes: EpisodeListEntry[];
}

export type ExternalSourceId = 'dramabox' | 'reelshort' | 'hema' | 'xifan';
export type SourceId = 'hongguo' | ExternalSourceId;

export interface SeriesCandidate {
  seriesId: string;
  /** Search title; kept as the grouping key even when official fields arrive. */
  title: string;
  cover: string;
  source: SourceId | string;
  /** Official display title from `book_pack_fields`, when available. */
  displayTitle?: string;
  /** Official cover from `book_pack_fields`, when available. */
  displayCover?: string;
  /** Official episode count from `book_pack_fields`, when available. */
  episodeCount?: number;
  /** Upstream status; only the verified value `1` is currently interpreted. */
  seriesStatus?: number | null;
  /** Candidate came from the official `系列剧` season list (all are sequels/prequels). */
  fromSeriesPlan?: boolean;
}

export interface SeriesSearchResult {
  success: boolean;
  keyword: string;
  results: SeriesCandidate[];
  candidates: SeriesCandidate[];
  partial: boolean;
  error?: string;
}

/** Batch query for official series fields (signed App route only). */
export interface SeriesFieldsQuery {
  seriesId: string;
  candidateIds: string[];
}

export interface SeriesFieldsEntry {
  seriesId: string;
  title?: string;
  cover?: string;
  episodeCount?: number;
  seriesStatus?: number | null;
}

export interface SeriesFieldsResult {
  success: boolean;
  items: SeriesFieldsEntry[];
  partial: boolean;
  error?: string;
}

export interface DramaDetail {
  seriesId: string;
  title: string;
  cover: string;
  intro: string;
  tags: string[];
  episodeLabel: string;
  /** Total advertised by the page (`episode_cnt` / "全 N 集"), even if `vid_list` is shorter. */
  announcedTotal: number | null;
  total: number;
  webAccessibleEpisodes: number | null;
  episodes: Episode[];
  source: 'web' | 'app' | 'unknown' | SourceId;
  /** Optional engagement figures from the public page. */
  social?: { favoriteCount: number | null; likeCount: number | null } | null;
  /** Optional season-group id used by sequel discovery. */
  seasonGroupId?: string | null;
  /** Optional related dramas exposed by the public page. */
  recommendations?: DramaSummary[];
  /** Set when signed full-episode completion failed after all retries. */
  episodeListFallback?: string | null;
}

export type PlaySourceKind = 'web' | 'app' | 'sdk' | SourceId;

export interface PlaySource {
  url: string;
  vid: string;
  quality: string;
  width: number | null;
  height: number | null;
  codec: string;
  source: PlaySourceKind;
  userAgent: string | null;
  referer: string | null;
  expiresAt: number | null;
  /** Set when the BFF served a previously cached source after every resolver failed. */
  stale?: boolean;
}

export interface CatalogQuery {
  category?: string;
  genre?: string;
  page?: number;
  forceRefresh?: boolean;
  source?: SourceId;
}

export interface SearchQuery {
  page?: number;
  forceRefresh?: boolean;
  source?: SourceId;
}

export interface DetailQuery {
  forceRefresh?: boolean;
  source?: SourceId;
}

export interface PlayQuery {
  vid: string;
  seriesId?: string;
  forceRefresh?: boolean;
  source?: SourceId;
  /** Requested rendition: auto / 1080p / 720p / 540p / 480p / 360p. */
  quality?: string;
}
