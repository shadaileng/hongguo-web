export const SITE_ORIGIN = 'https://hongguoduanju.com';

/** Public hosts used by the optional external source adapters. */
export const EXTERNAL_SOURCE_HOSTS = [
  'www.dramabox.com',
  'www.reelshort.com',
  'www.kuaikaw.cn',
  'xifan-api-cn.youlishipin.com',
];

export const SEARCH_ENDPOINT = `${SITE_ORIGIN}/api/search/result`;
export const FALLBACK_PLAY_ENDPOINT = `${SITE_ORIGIN}/api/video/protected/fallback-play-info`;

export const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export const WEB_REFERER = `${SITE_ORIGIN}/`;

/** Video content types exposed by the public catalog. */
export const CATEGORIES = ['real-drama', 'comic-drama', 'ai-drama', 'comic'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Ranking boards exposed by the public catalog. */
export const RANKINGS = ['hot-drama', 'hot-real-drama', 'hot-comic-drama', 'hot-ai-drama'] as const;
export type Ranking = (typeof RANKINGS)[number];

export const CATEGORY_LABELS: Record<string, string> = {
  'real-drama': '真人短剧',
  'comic-drama': '漫剧',
  'ai-drama': 'AI 短剧',
  comic: '漫画',
};

export const RANKING_LABELS: Record<string, string> = {
  'hot-drama': '热播总榜',
  'hot-real-drama': '真人热播榜',
  'hot-comic-drama': '漫剧热播榜',
  'hot-ai-drama': 'AI 热播榜',
};

export const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': WEB_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'Accept-Language': 'zh-CN,zh;q=0.9',
  Referer: WEB_REFERER,
};

export const MAX_PAGE_BYTES = 8 * 1024 * 1024;
export const CATALOG_CACHE_TTL_MS = 120_000;
export const SEARCH_CACHE_TTL_MS = 60_000;
/** Mirrors the upstream desktop client: one retry with linear backoff. */
export const SEARCH_RETRIES = 1;
export const SEARCH_RETRY_DELAY_MS = 400;
export const DETAIL_CACHE_TTL_MS = 60_000;
export const PLAY_CACHE_TTL_MS = 45_000;
export const REQUEST_TIMEOUT_MS = 12_000;
