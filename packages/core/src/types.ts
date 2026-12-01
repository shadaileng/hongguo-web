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
  title: string;
  cover: string;
  source: SourceId | string;
}

export interface SeriesSearchResult {
  success: boolean;
  keyword: string;
  results: SeriesCandidate[];
  candidates: SeriesCandidate[];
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
