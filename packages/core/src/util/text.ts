const ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

/** Decode the HTML entities that appear in server-rendered page data. */
export function decodeHtml(value: string): string {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|quot|apos|amp|lt|gt|nbsp);/gi, (entity, key: string) => {
    if (key[0] !== '#') return ENTITIES[key.toLowerCase()] ?? entity;
    const code = key[1]?.toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

export function stripTags(value: string): string {
  return String(value).replace(/<[^>]*>/g, ' ');
}

/** Decode entities, strip tags and collapse whitespace. */
export function cleanText(value: unknown): string {
  return decodeHtml(stripTags(String(value ?? '')))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalise the escaped slashes/ampersands used inside SSR JSON payloads. */
export function cleanUrl(value: unknown): string {
  return String(value ?? '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/g, '&')
    .trim();
}

export function safeCover(value: unknown): string {
  const url = cleanUrl(value);
  return /^https?:\/\//i.test(url) ? url : '';
}

/** Remove Range query params and escaped characters from a media URL. */
export function normalizeVideoUrl(raw: unknown): string {
  return cleanUrl(raw)
    .replace(/([?&])Range=[^&]*/gi, '$1')
    .replace(/[?&]$/, '');
}

export function firstNonEmpty(...values: unknown[]): string {
  for (const value of values) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text) return text;
  }
  return '';
}

export function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toInteger(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
