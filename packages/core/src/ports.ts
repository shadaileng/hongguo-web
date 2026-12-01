import type { EpisodeListSnapshot } from './types.js';

/**
 * Optional signed App episode-list source. Implemented by `@hongguo/signing`
 * and injected by the Node BFF; the browser client leaves it undefined.
 */
export interface EpisodeListPort {
  fetchEpisodeList(seriesId: string, options?: { signal?: AbortSignal }): Promise<EpisodeListSnapshot>;
}

export interface HttpRequestInit {
  url: string;
  method?: 'GET' | 'POST' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Optional caller signal; aborts the request when triggered. */
  signal?: AbortSignal;
  responseType?: 'text' | 'json';
  /** Hard upper bound for the response body, in bytes. */
  maxBytes?: number;
  redirect?: 'follow' | 'error' | 'manual';
}

export interface HttpResponse<T = unknown> {
  status: number;
  url: string;
  headers: Record<string, string>;
  data: T;
}

/**
 * Transport port. Implementations may use `fetch`, `undici`, an Electron net
 * module or a test double, but the core never depends on a concrete transport.
 */
export interface HttpClient {
  request<T = unknown>(init: HttpRequestInit): Promise<HttpResponse<T>>;
}

export interface CachePort {
  get<T = unknown>(key: string): T | undefined;
  set<T = unknown>(key: string, value: T, ttlMs: number): void;
  delete(key: string): void;
  clear(): void;
}

export interface Clock {
  now(): number;
}

export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/**
 * Cryptography port. Only the signed App/SDK playback path needs it; the public
 * web path works with the transport port alone.
 */
export interface CryptoPort {
  randomBytes(size: number): Uint8Array;
  /** Lower-case hex MD5 digest. */
  md5(data: string | Uint8Array): string;
  /** Lower-case hex SM3 digest. */
  sm3(data: string | Uint8Array): string;
}
