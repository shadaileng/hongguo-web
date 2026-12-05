import { createHash, randomUUID } from 'node:crypto';
import { isPublicMediaUrl } from '@hongguo/core';
import { deriveContentKey } from './content-key.js';
import { decryptMp4Buffer } from './mp4.js';

// CDN edges observed in signed-play redirects: three origin families plus
// Baidu CDN/GLSB edges used for the final media hop.
const MEDIA_HOST = /(?:^|\.)(?:qznovelvod|fqnovelvod|douyinvod|bdcgslb)\.com$/i;
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_REDIRECTS = 3;

class MediaFetchError extends Error {
  constructor(code: string, readonly detail = '') {
    super(code);
  }
}

/** Only a bare hostname may be logged, never a URL with tokens or query strings. */
function safeHost(value: string): string {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return /^[a-z0-9.-]{1,253}$/.test(host) ? host : '<redacted>';
  } catch {
    return '<redacted>';
  }
}

export interface MediaSource {
  url: string;
  /** Raw spade_a token; null means the media is already cleartext. */
  spadeA: string | null;
  /** Optional SDK User-Agent required by some CDN edges. Bounded by register(). */
  userAgent?: string;
}

export interface MediaFetchResult {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export type MediaFetcher = (
  url: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<MediaFetchResult>;

export interface MediaResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export interface MediaProxyOptions {
  fetcher?: MediaFetcher;
  maxBytes?: number;
  ttlMs?: number;
  now?: () => number;
  /** Failure log sink; receives only allow-listed codes and a token hash. */
  logger?: { warn(message: string): void };
}

const MEDIA_CODES = new Set([
  'BLOCKED',
  'REDIRECT_BLOCKED',
  'MEDIA_FETCH_FAILED',
  'MEDIA_TOO_LARGE',
  'INVALID_CONTENT_KEY',
  'DECRYPT_FAILED',
]);

/** Only controlled codes reach logs or the browser; raw upstream text never does. */
function mediaErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'MEDIA_FETCH_FAILED';
  const message = error.message;
  return /^HTTP_\d{3}$/.test(message) || MEDIA_CODES.has(message) ? message : 'DECRYPT_FAILED';
}

function tokenHash(token: string): string {
  return createHash('sha1').update(token).digest('hex').slice(0, 8);
}

export interface MediaProxy {
  /** Registers a validated media source and returns an opaque, short-lived token. */
  register(source: MediaSource): string;
  /** Returns the registered source for a token, or null. */
  resolve(token: string): MediaSource | null;
  /** Serves a full or Range request for a token. */
  serve(token: string, rangeHeader?: string, signal?: AbortSignal): Promise<MediaResponse>;
  clear(): void;
}

/**
 * Follow CDN redirects manually: `redirect: 'manual'` preserves SSRF protection,
 * and every hop is re-checked against the same HTTPS host allow-list.
 */
const defaultFetcher: MediaFetcher = async (url, init) => {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, {
      headers: init.headers,
      redirect: 'manual',
      signal: init.signal,
    });
    if (response.status < 300 || response.status >= 400) {
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body: Buffer.from(await response.arrayBuffer()),
      };
    }
    const location = response.headers.get('location');
    if (!location || hop === MAX_REDIRECTS) {
      throw new MediaFetchError('REDIRECT_BLOCKED', `hops=${hop + 1}`);
    }
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      throw new MediaFetchError('REDIRECT_BLOCKED', 'host=<redacted>');
    }
    if (!isValidMediaUrl(next.href) || !MEDIA_HOST.test(next.hostname)) {
      throw new MediaFetchError('REDIRECT_BLOCKED', `host=${safeHost(next.href)}`);
    }
    current = next.href;
  }
  throw new MediaFetchError('REDIRECT_BLOCKED', `hops=${MAX_REDIRECTS + 1}`);
};

function isValidMediaUrl(value: unknown): value is string {
  if (!isPublicMediaUrl(value)) return false;
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && MEDIA_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

interface Range {
  start: number;
  end: number;
}

function parseRange(header: string | undefined, length: number): Range | null | 'invalid' {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return 'invalid';
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, length - suffix), end: length - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : length - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= length) {
    return 'invalid';
  }
  return { start, end: Math.min(end, length - 1) };
}

/**
 * Range-capable media proxy. Downloads a registered source once, decrypts it
 * in memory (when a spade_a token is present) and serves byte ranges from the
 * decrypted buffer. The CDN URL and key never leave the BFF.
 */
export function createMediaProxy(options: MediaProxyOptions = {}): MediaProxy {
  const fetcher = options.fetcher ?? defaultFetcher;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = options.now ?? Date.now;
  const logger = options.logger;
  const sources = new Map<string, MediaSource>();
  const cache = new Map<string, { buffer: Buffer; expiresAt: number }>();

  async function decrypted(token: string, source: MediaSource, signal?: AbortSignal): Promise<Buffer> {
    const cached = cache.get(token);
    if (cached && cached.expiresAt > now()) return cached.buffer;
    if (!isValidMediaUrl(source.url)) throw new Error('BLOCKED');

    const headers: Record<string, string> = { Range: 'bytes=0-', Accept: 'video/mp4' };
    if (source.userAgent) headers['User-Agent'] = source.userAgent;
    let response: MediaFetchResult;
    try {
      response = await fetcher(source.url, { headers, signal });
    } catch (error) {
      if (error instanceof MediaFetchError) throw error;
      throw new Error('MEDIA_FETCH_FAILED');
    }
    if (response.status !== 200 && response.status !== 206) throw new Error(`HTTP_${response.status}`);
    const declared = Number(response.headers['content-length'] ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes) throw new Error('MEDIA_TOO_LARGE');
    if (response.body.length > maxBytes) throw new Error('MEDIA_TOO_LARGE');

    let buffer = response.body;
    if (source.spadeA) {
      const key = deriveContentKey(source.spadeA);
      if (!key) throw new Error('INVALID_CONTENT_KEY');
      try {
        buffer = decryptMp4Buffer(buffer, key);
      } catch {
        throw new Error('DECRYPT_FAILED');
      }
    }
    if (buffer.length > maxBytes) throw new Error('MEDIA_TOO_LARGE');
    cache.set(token, { buffer, expiresAt: now() + ttlMs });
    return buffer;
  }

  return {
    register(source: MediaSource): string {
      if (!isValidMediaUrl(source.url)) throw new Error('BLOCKED');
      const userAgent = source.userAgent?.trim();
      if (userAgent && (userAgent.length > 512 || /[\r\n]/.test(userAgent))) {
        throw new Error('BLOCKED');
      }
      const token = randomUUID();
      sources.set(
        token,
        Object.freeze({ url: source.url, spadeA: source.spadeA, ...(userAgent ? { userAgent } : {}) }),
      );
      return token;
    },
    resolve(token: string): MediaSource | null {
      return sources.get(token) ?? null;
    },
    async serve(token: string, rangeHeader?: string, signal?: AbortSignal): Promise<MediaResponse> {
      const source = sources.get(token);
      if (!source) return { status: 404, headers: {}, body: Buffer.alloc(0) };
      const startedAt = now();
      let buffer: Buffer;
      try {
        buffer = await decrypted(token, source, signal);
      } catch (error) {
        const code = mediaErrorCode(error);
        const status = code === 'BLOCKED' ? 400 : 502;
        const detail = error instanceof MediaFetchError ? error.detail : '';
        logger?.warn(
          `media:error status=${status} code=${code}${detail ? ` ${detail}` : ''} token=${tokenHash(token)} ms=${now() - startedAt}`,
        );
        return {
          status,
          headers: {},
          body: Buffer.from(JSON.stringify({ error: { message: code, kind: 'upstream' } })),
        };
      }
      const range = parseRange(rangeHeader, buffer.length);
      if (range === 'invalid') {
        return {
          status: 416,
          headers: { 'Content-Range': `bytes */${buffer.length}` },
          body: Buffer.alloc(0),
        };
      }
      const base = {
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/mp4',
        'Cache-Control': 'private, max-age=60',
      };
      if (!range) {
        return { status: 200, headers: { ...base, 'Content-Length': String(buffer.length) }, body: buffer };
      }
      const body = buffer.subarray(range.start, range.end + 1);
      return {
        status: 206,
        headers: {
          ...base,
          'Content-Length': String(body.length),
          'Content-Range': `bytes ${range.start}-${range.end}/${buffer.length}`,
        },
        body,
      };
    },
    clear(): void {
      sources.clear();
      cache.clear();
    },
  };
}
