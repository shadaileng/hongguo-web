import type {
  DramaSummary,
  SeriesCandidate,
  SeriesFieldsEntry,
  SeriesFieldsResult,
  SourceId,
} from '../types.js';

export type { SeriesCandidate } from '../types.js';

export interface SeasonInfo {
  /** Title with the trailing season marker removed and normalised. */
  base: string;
  season: number;
  /** True when the title itself carried a season marker. */
  explicit: boolean;
  invalid: boolean;
}

const DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9,
};
const SEASON_PATTERN =
  /^(.*?)(?:(?:第)?([一二三四五六七八九十百零两\d]+)[季部]|[（(](?:第)?([一二三四五六七八九十百零两\d]+)(?:[季部])?[）)]|season(\d+))$/i;

function normalizeTitle(value: string): string {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function chineseToNumber(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  let total = 0;
  let digit = 0;
  for (const char of value) {
    if (char === '十' || char === '百') {
      total += (digit || 1) * (char === '十' ? 10 : 100);
      digit = 0;
    } else {
      digit = DIGITS[char] ?? 0;
    }
  }
  return /[十百]/.test(value) ? total + digit : Number([...value].map((char) => DIGITS[char]).join(''));
}

/** Parses a trailing season marker from a drama title. */
export function parseSeasonTitle(title: string): SeasonInfo {
  const text = normalizeTitle(title);
  const match = text.match(SEASON_PATTERN);
  if (!match) return { base: text, season: 1, explicit: false, invalid: false };
  const value = match[2] ?? match[3] ?? match[4] ?? '';
  const season = chineseToNumber(value);
  // A bare bracketed number is more likely a year than a season.
  if (match[3] && season > 99) return { base: text, season: 1, explicit: false, invalid: false };
  if (!Number.isSafeInteger(season) || season < 1 || season > 99) {
    return { base: text, season: 1, explicit: false, invalid: true };
  }
  return { base: match[1] ?? '', season, explicit: true, invalid: false };
}

/** Source-aware identity for a candidate, used to avoid cross-source matches. */
export function sourceOfSeriesId(id: string): SourceId | null {
  const value = String(id ?? '');
  if (/^\d{1,30}$/.test(value)) return 'hongguo';
  if (/^(?:dramabox|reelshort|hema|xifan):/.test(value)) return value.split(':')[0] as SourceId;
  return null;
}

function score(title: string, keyword: string): number {
  if (!keyword) return 2;
  return title === keyword ? 0 : title.includes(keyword) ? 1 : 2;
}

/** De-duplicates by series id and ranks by title relevance. */
export function rankUniqueSeries<T extends SeriesCandidate>(
  items: readonly T[],
  keyword: string,
): T[] {
  const seen = new Set<string>();
  const normalized = normalizeTitle(keyword);
  return items
    .filter((item) => {
      const id = String(item?.seriesId ?? '');
      if (!id || !item.title || seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice()
    .sort((a, b) => score(normalizeTitle(a.title), normalized) - score(normalizeTitle(b.title), normalized));
}

/** Two query strings for the next season: Chinese numeral first, digits second. */
export function nextSeasonQueries(base: string, season: number): string[] {
  if (!base || !Number.isInteger(season) || season < 2 || season > 99) return [];
  const digits = '零一二三四五六七八九';
  const chinese =
    season < 10
      ? digits[season]
      : `${season < 20 ? '' : digits[Math.floor(season / 10)]}十${season % 10 ? digits[season % 10] : ''}`;
  return [`${base}第${chinese}季`, `${base}第${season}季`];
}

/**
 * Later seasons sometimes drop the subtitle (`减肥系男神` vs
 * `减肥系男神，减一斤一份惊喜第三季`). Treat one normalised base that is a
 * prefix of the other as the same series, while requiring a meaningful prefix
 * length so short generic titles do not match everything.
 */
export function seriesBaseMatches(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return short.length >= 4 && long.startsWith(short);
}

/** Filters candidates down to sequels of `series` with a higher season number. */
export function filterSequels<T extends SeriesCandidate>(
  series: Pick<SeriesCandidate, 'seriesId' | 'title'>,
  candidates: readonly T[],
  afterSeason = 0,
): T[] {
  const current = parseSeasonTitle(series.title);
  const source = sourceOfSeriesId(series.seriesId);
  if (!current.base || current.invalid || !source) return [];
  const seen = new Set<string>([String(series.seriesId)]);
  return candidates
    .filter((candidate) => {
      const id = String(candidate.seriesId ?? '');
      const next = parseSeasonTitle(candidate.title);
      if (seen.has(id) || sourceOfSeriesId(id) !== source || !next.explicit || next.invalid) return false;
      if (!seriesBaseMatches(next.base, current.base)) return false;
      if (next.season <= Math.max(current.season, afterSeason)) return false;
      seen.add(id);
      return true;
    })
    .slice()
    .sort((a, b) => parseSeasonTitle(a.title).season - parseSeasonTitle(b.title).season)
    .slice(0, 10);
}

/**
 * Splits candidates into sequels/prequels and same-novel different dramas.
 * Official `系列剧` list entries are always seasons of the same drama, so they
 * all go to `related` regardless of title parsing. Search candidates still use
 * title season parsing; only ones with a distinguishable season become sequels.
 */
export function groupRelatedSeries<T extends SeriesCandidate>(
  current: Pick<SeriesCandidate, 'seriesId' | 'title'>,
  candidates: readonly T[],
  limit = 12,
): { related: T[]; sameSeries: T[] } {
  const base = parseSeasonTitle(current.title);
  const source = sourceOfSeriesId(current.seriesId);
  const seen = new Set<string>([String(current.seriesId)]);
  const related: T[] = [];
  const sameSeries: T[] = [];
  for (const item of candidates) {
    const id = String(item?.seriesId ?? '');
    if (!id || seen.has(id)) continue;
    const next = parseSeasonTitle(item.title);
    if (!source || sourceOfSeriesId(id) !== source) continue;
    // The official series tab already guarantees these are other seasons.
    if (item.fromSeriesPlan) {
      seen.add(id);
      related.push(item);
      continue;
    }
    if (!next.base || !seriesBaseMatches(next.base, base.base) || next.invalid) continue;
    seen.add(id);
    if (base.explicit && next.explicit && next.season !== base.season) {
      related.push(item);
    } else {
      sameSeries.push(item);
    }
  }
  // Higher seasons first, then lower seasons; official entries with no season
  // marker naturally sort last.
  related.sort((a, b) => {
    const deltaA = parseSeasonTitle(a.title).season - base.season;
    const deltaB = parseSeasonTitle(b.title).season - base.season;
    return deltaB - deltaA;
  });
  // Explicit seasons first, then by season number; ties keep candidate order.
  sameSeries.sort((a, b) => {
    const sa = parseSeasonTitle(a.title);
    const sb = parseSeasonTitle(b.title);
    if (sa.explicit !== sb.explicit) return sa.explicit ? -1 : 1;
    return sa.season - sb.season;
  });
  return { related: related.slice(0, limit), sameSeries: sameSeries.slice(0, limit) };
}

export function toSeriesCandidate(item: DramaSummary): SeriesCandidate {
  return {
    seriesId: item.seriesId,
    title: item.title,
    cover: item.cover,
    source: sourceOfSeriesId(item.seriesId) ?? 'hongguo',
  };
}

/**
 * Overlays official `book_pack_fields` values onto search candidates. The
 * search title is deliberately kept as `title`: upstream titles may end with a
 * bare season number (e.g. `...完整人生2`) that the season parser cannot read,
 * so grouping must stay on the search-derived title.
 */
export function applySeriesFields<T extends SeriesCandidate>(
  candidates: readonly T[],
  fields: readonly SeriesFieldsEntry[],
): T[] {
  const byId = new Map<string, SeriesFieldsEntry>();
  for (const entry of fields) {
    const id = String(entry?.seriesId ?? '');
    if (id) byId.set(id, entry);
  }
  return candidates.map((item) => {
    const official = byId.get(String(item.seriesId));
    if (!official) return { ...item };
    const episodeCount = Number(official.episodeCount);
    return {
      ...item,
      ...(official.title ? { displayTitle: official.title } : {}),
      ...(official.cover ? { displayCover: official.cover } : {}),
      ...(Number.isSafeInteger(episodeCount) && episodeCount >= 0 ? { episodeCount } : {}),
      ...(official.seriesStatus !== undefined ? { seriesStatus: official.seriesStatus } : {}),
    };
  });
}

/** Converts official series-field entries into display candidates. */
export function seriesFieldsToCandidates(
  fields: readonly SeriesFieldsEntry[],
): SeriesCandidate[] {
  const seen = new Set<string>();
  const candidates: SeriesCandidate[] = [];
  for (const entry of fields) {
    const seriesId = String(entry?.seriesId ?? '').trim();
    if (!seriesId || seen.has(seriesId)) continue;
    seen.add(seriesId);
    candidates.push({
      seriesId,
      title: String(entry.title ?? '') || seriesId,
      cover: String(entry.cover ?? ''),
      source: sourceOfSeriesId(seriesId) ?? 'hongguo',
      fromSeriesPlan: true,
      ...(entry.episodeCount !== undefined ? { episodeCount: entry.episodeCount } : {}),
      ...(entry.seriesStatus !== undefined ? { seriesStatus: entry.seriesStatus } : {}),
    });
  }
  return candidates;
}

/**
 * Final grouping used by the detail page. Official fields enrich display only;
 * a failed or partial lookup keeps the §4.5 search grouping and marks `partial`.
 */
export function buildRelatedGroups(
  current: Pick<SeriesCandidate, 'seriesId' | 'title'>,
  candidates: readonly SeriesCandidate[],
  fields?: SeriesFieldsResult | null,
): {
  related: SeriesCandidate[];
  sameSeries: SeriesCandidate[];
  partial: boolean;
} {
  const enriched = fields?.success ? applySeriesFields(candidates, fields.items) : candidates;
  const groups = groupRelatedSeries(current, enriched);
  return {
    ...groups,
    partial: Boolean(fields) && (!fields!.success || fields!.partial),
  };
}

/**
 * Badge text for the official `series_status`. Only `1` is verified as
 * released; the App series tab labels every not-yet-released season as a
 * reservation, so values above 1 render as 「预约」 until a real enum sample
 * lets us refine the mapping. Unknown/zero statuses render no badge.
 */
export function seriesStatusBadge(status?: number | null): string | null {
  if (status === undefined || status === null) return null;
  const value = Number(status);
  if (!Number.isFinite(value) || value <= 1) return null;
  return '预约';
}
