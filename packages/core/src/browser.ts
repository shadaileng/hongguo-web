import { md5 } from './crypto/md5.js';
import { sm3 } from './crypto/sm3.js';
import { toHex } from './crypto/hex.js';
import { createFetchHttpClient, type FetchHttpClientOptions } from './http/fetch-client.js';
import type { CryptoPort, HttpClient } from './ports.js';
import { HongguoService, type HongguoServiceOptions } from './service.js';

export type * from './types.js';
export type * from './ports.js';
export type { HongguoApi } from './api.js';
export type { HongguoServiceOptions } from './service.js';

export interface BrowserHttpClientOptions extends FetchHttpClientOptions {
  allowedHosts?: string[] | ((hostname: string) => boolean);
}

/** Browser transport: strips forbidden headers and defaults to the official host. */
export function createBrowserHttpClient(options: BrowserHttpClientOptions = {}): HttpClient {
  return createFetchHttpClient({
    stripBrowserForbiddenHeaders: true,
    allowedHosts: ['hongguoduanju.com'],
    ...options,
  });
}

/** WebCrypto-backed port; MD5/SM3 are carried in pure JS because browsers omit them. */
export function createWebCrypto(): CryptoPort {
  return {
    randomBytes(size: number): Uint8Array {
      const bytes = new Uint8Array(size);
      globalThis.crypto.getRandomValues(bytes);
      return bytes;
    },
    md5: (data) => toHex(md5(data)),
    sm3: (data) => toHex(sm3(data)),
  };
}

export interface BrowserClientOptions extends Omit<HongguoServiceOptions, 'http'> {
  http?: HttpClient;
  allowedHosts?: string[] | ((hostname: string) => boolean);
}

/** Pure-frontend client. Subject to the upstream site's CORS policy. */
export function createBrowserHongguoClient(options: BrowserClientOptions = {}): HongguoService {
  const { http, allowedHosts, ...rest } = options;
  return new HongguoService({
    ...rest,
    http: http ?? createBrowserHttpClient({ allowedHosts }),
  });
}
