import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto';
import { EXTERNAL_SOURCE_HOSTS, SITE_ORIGIN } from './constants.js';
import { toHex } from './crypto/hex.js';
import { sm3 } from './crypto/sm3.js';
import { createFetchHttpClient, type FetchHttpClientOptions } from './http/fetch-client.js';
import type { CryptoPort, HttpClient } from './ports.js';
import { HongguoService, type HongguoServiceOptions } from './service.js';

export * from './index.js';
export { createSqliteCache, type SqliteCachePort } from './node-cache.js';

export interface NodeHttpClientOptions extends FetchHttpClientOptions {
  allowedHosts?: string[] | ((hostname: string) => boolean);
}

/**
 * Node transport. Redirects are not followed automatically so a compromised
 * upstream cannot bounce the request to an internal address.
 */
export function createNodeHttpClient(options: NodeHttpClientOptions = {}): HttpClient {
  return createFetchHttpClient({
    allowedHosts: [new URL(SITE_ORIGIN).hostname, ...EXTERNAL_SOURCE_HOSTS],
    defaultRedirect: 'manual',
    ...options,
  });
}

export function createNodeCrypto(): CryptoPort {
  return {
    randomBytes: (size: number) => new Uint8Array(nodeRandomBytes(size)),
    md5: (data: string | Uint8Array) => createHash('md5').update(data).digest('hex'),
    // Node's OpenSSL build may omit SM3, so use the portable implementation.
    sm3: (data: string | Uint8Array) => toHex(sm3(data)),
  };
}

export interface NodeClientOptions extends Omit<HongguoServiceOptions, 'http'> {
  http?: HttpClient;
  allowedHosts?: string[] | ((hostname: string) => boolean);
}

/** Server-side client used by the BFF. */
export function createNodeHongguoClient(options: NodeClientOptions = {}): HongguoService {
  const { http, allowedHosts, ...rest } = options;
  return new HongguoService({
    ...rest,
    http: http ?? createNodeHttpClient({ allowedHosts }),
  });
}
