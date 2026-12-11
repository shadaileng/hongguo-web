import { MAX_PAGE_BYTES, REQUEST_TIMEOUT_MS } from '../constants.js';
import { HongguoError } from '../errors.js';
import type { HttpClient, HttpRequestInit, HttpResponse } from '../ports.js';

export interface FetchHttpClientOptions {
  fetchImpl?: typeof fetch;
  /** Hosts the client may contact. A string matches the host and its subdomains. */
  allowedHosts?: string[] | ((hostname: string) => boolean);
  timeoutMs?: number;
  /** Browsers silently drop these headers; strip them so requests stay predictable. */
  stripBrowserForbiddenHeaders?: boolean;
  /** Default redirect policy; the Node adapter uses `manual` to block redirect SSRF. */
  defaultRedirect?: 'follow' | 'error' | 'manual';
}

const FORBIDDEN_BROWSER_HEADERS = new Set([
  'user-agent',
  'referer',
  'cookie',
  'host',
  'origin',
  'connection',
  'content-length',
]);

function headersToObject(headers: Headers): Record<string, string> {
  const output: Record<string, string> = {};
  headers.forEach((value, key) => {
    output[key] = value;
  });
  return output;
}

function hostAllowed(
  hostname: string,
  allowed: FetchHttpClientOptions['allowedHosts'],
): boolean {
  if (!allowed) return true;
  const host = hostname.toLowerCase();
  if (typeof allowed === 'function') return allowed(host);
  return allowed.some((entry) => {
    const target = entry.toLowerCase();
    return host === target || host.endsWith(`.${target}`);
  });
}

async function readBody<T>(response: Response, init: HttpRequestInit): Promise<T> {
  const maxBytes = init.maxBytes ?? MAX_PAGE_BYTES;
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HongguoError('响应体过大，已拒绝读取', 'upstream');
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    throw new HongguoError('响应体过大，已拒绝读取', 'upstream');
  }
  if (init.responseType === 'json') {
    if (!text) return null as T;
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      if (response.status < 200 || response.status >= 300) {
        // An HTML error/challenge page must be classified by its HTTP status,
        // not as an unrecoverable shape change: the caller can then produce a
        // status-specific message and retry transient 429/5xx responses.
        return null as T;
      }
      throw new HongguoError('响应不是合法 JSON', 'format', { cause: error, fallback: true });
    }
  }
  return text as T;
}

/** A `fetch`-based transport that works in browsers, Node 18+ and workers. */
export function createFetchHttpClient(options: FetchHttpClientOptions = {}): HttpClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation is available in this runtime');
  }
  const defaultTimeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  return {
    async request<T = unknown>(init: HttpRequestInit): Promise<HttpResponse<T>> {
      let url: URL;
      try {
        url = new URL(init.url);
      } catch (error) {
        throw new HongguoError('无效的请求地址', 'input', { cause: error });
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new HongguoError('仅允许 http/https 请求', 'blocked');
      }
      if (!hostAllowed(url.hostname, options.allowedHosts)) {
        throw new HongguoError(`目标主机不在白名单：${url.hostname}`, 'blocked');
      }

      const controller = new AbortController();
      let timedOut = false;
      const timeoutMs = Math.max(1, init.timeoutMs ?? defaultTimeout);
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onAbort = () => controller.abort();
      if (init.signal) {
        if (init.signal.aborted) controller.abort();
        else init.signal.addEventListener('abort', onAbort, { once: true });
      }

      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(init.headers ?? {})) {
        if (options.stripBrowserForbiddenHeaders && FORBIDDEN_BROWSER_HEADERS.has(key.toLowerCase())) continue;
        headers[key] = value;
      }

      try {
        const response = await fetchImpl(url.toString(), {
          method: init.method ?? 'GET',
          headers,
          body: init.body,
          signal: controller.signal,
          redirect: init.redirect ?? options.defaultRedirect ?? 'follow',
        });
        const data = await readBody<T>(response, init);
        return {
          status: response.status,
          url: response.url || url.toString(),
          headers: headersToObject(response.headers),
          data,
        };
      } catch (error) {
        if (error instanceof HongguoError) throw error;
        if (timedOut) {
          throw new HongguoError('请求超时，请稍后重试', 'timeout', { cause: error });
        }
        if (controller.signal.aborted) {
          throw new HongguoError('请求已取消', 'upstream', { cause: error });
        }
        const message = error instanceof Error ? error.message : '未知错误';
        throw new HongguoError(`网络请求失败：${message}`, 'upstream', { cause: error });
      } finally {
        clearTimeout(timer);
        init.signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
