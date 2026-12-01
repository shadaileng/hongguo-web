import { SITE_ORIGIN } from '../constants.js';
import { cleanText, isRecord } from '../util/text.js';

const MAX_SUGGESTIONS = 10;

/** Builds the official search-suggestion URL. */
export function buildSuggestUrl(prefix: string): string {
  const query = cleanText(prefix).slice(0, 50);
  const url = new URL('/api/search/suggestion/', SITE_ORIGIN);
  url.searchParams.set('aid', '8662');
  url.searchParams.set('query', query);
  return url.href;
}

/** Parses suggestion names from the upstream payload. */
export function parseSuggestResponse(payload: unknown): string[] {
  const record = isRecord(payload) ? payload : {};
  const rows = Array.isArray(record.suggestionList) ? record.suggestionList : [];
  const output: string[] = [];
  for (const row of rows) {
    const item = isRecord(row) ? row : {};
    // `keyword` is an upstream opaque token, not user-facing text.
    const name = cleanText(item.name ?? item.word);
    if (!name || output.includes(name)) continue;
    output.push(name);
    if (output.length >= MAX_SUGGESTIONS) break;
  }
  return output;
}
