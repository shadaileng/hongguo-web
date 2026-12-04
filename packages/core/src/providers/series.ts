import type { DramaSummary, SeriesCandidate, SourceId } from '../types.js';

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
      if (next.base !== current.base) return false;
      if (next.season <= Math.max(current.season, afterSeason)) return false;
      seen.add(id);
      return true;
    })
    .slice()
    .sort((a, b) => parseSeasonTitle(a.title).season - parseSeasonTitle(b.title).season)
    .slice(0, 10);
}

/**
 * Splits same-title candidates into adjacent sequels/prequels and the rest of
 * the series. Uses title season parsing (no author data is available upstream).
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
    if (!source || !next.base || next.base !== base.base || next.invalid) continue;
    if (sourceOfSeriesId(id) !== source) continue;
    seen.add(id);
    if (base.explicit && next.explicit && Math.abs(next.season - base.season) === 1) {
      related.push(item);
    } else {
      sameSeries.push(item);
    }
  }
  // Sequel (+1) before prequel (-1), each ordered by season ascending.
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
