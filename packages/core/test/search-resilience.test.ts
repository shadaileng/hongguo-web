import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HttpClient, HttpRequestInit, HttpResponse } from '../src/ports.js';
import { HongguoError } from '../src/errors.js';
import { createFetchHttpClient } from '../src/http/fetch-client.js';
import { HongguoService } from '../src/service.js';

const UPSTREAM_502 = {
  code: 'upstream_unavailable',
  message: 'Search is temporarily unavailable.',
  failure_reason: 'resource_response_failed',
};

const OK_PAYLOAD = {
  searchList: [
    {
      name: '测试剧',
      video_data: {
        series_id: '7707574881889553432',
        series_title: '测试剧',
        series_cover: 'https://example.com/cover.jpg',
        episode_cnt: 12,
      },
    },
  ],
  totalCount: 1,
  pageNum: 1,
  totalPages: 1,
  hasMore: false,
};

function mockHttp(
  handler: (init: HttpRequestInit, call: number) => HttpResponse<unknown>,
): { http: HttpClient; calls: HttpRequestInit[] } {
  const calls: HttpRequestInit[] = [];
  return {
    calls,
    http: {
      async request<T = unknown>(init: HttpRequestInit): Promise<HttpResponse<T>> {
        calls.push(init);
        return handler(init, calls.length) as HttpResponse<T>;
      },
    },
  };
}

function response(init: HttpRequestInit, status: number, data: unknown): HttpResponse<unknown> {
  return { status, url: init.url, headers: {}, data };
}

test('a transient 502 is retried once and the second response succeeds', async () => {
  const { http, calls } = mockHttp((init, call) =>
    call === 1 ? response(init, 502, UPSTREAM_502) : response(init, 200, OK_PAYLOAD),
  );
  const api = new HongguoService({ http });

  const result = await api.search('红果', { forceRefresh: true });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.title, '测试剧');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /aid=8662.*query=/);
});

test('a persistent 502 keeps the upstream message and is marked retryable', async () => {
  const { http, calls } = mockHttp((init) => response(init, 502, UPSTREAM_502));
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'upstream');
      assert.equal(error.status, 502);
      assert.equal(error.retryable, true);
      assert.match(error.message, /Search is temporarily unavailable\./);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test('a format error is not retried because another request cannot fix the shape', async () => {
  const { http, calls } = mockHttp((init) => response(init, 200, { unexpected: true }));
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'format');
      assert.equal(error.fallback, true);
      return true;
    },
  );
  assert.equal(calls.length, 1);
});

test('a 429 is retried and keeps the rate-limit message', async () => {
  const { http, calls } = mockHttp((init) =>
    response(init, 429, { message: 'too many requests' }),
  );
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'upstream');
      assert.match(error.message, /请求过于频繁.*too many requests/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test('a 408 is classified as a timeout and retried within budget', async () => {
  const { http, calls } = mockHttp((init) => response(init, 408, ''));
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'timeout');
      assert.match(error.message, /搜索超时/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test('the retry budget is bounded by requestTimeoutMs', async () => {
  const { http, calls } = mockHttp((init) => response(init, 502, UPSTREAM_502));
  const api = new HongguoService({ http, requestTimeoutMs: 1200 });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'timeout');
      assert.match(error.message, /搜索超时/);
      return true;
    },
  );
  assert.equal(calls.length, 1);
});

test('an external 403 names the source and tells the user to switch back', async () => {
  const { http, calls } = mockHttp((init) => response(init, 403, ''));
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { source: 'dramabox', forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.status, 403);
      assert.equal(error.retryable, false);
      assert.match(error.message, /切回红果源/);
      return true;
    },
  );
  assert.equal(calls.length, 1);
});

test('an HTML challenge page is classified by status instead of JSON format', async () => {
  const fetchImpl = (async (url: string | URL | Request) => {
    void url;
    return new Response('<html>challenge</html>', {
      status: 302,
      headers: { 'content-type': 'text/html' },
    });
  }) as unknown as typeof fetch;
  const http = createFetchHttpClient({ fetchImpl, defaultRedirect: 'manual' });
  const api = new HongguoService({ http });

  await assert.rejects(
    () => api.search('红果', { forceRefresh: true }),
    (error: unknown) => {
      assert.ok(error instanceof HongguoError);
      assert.equal(error.kind, 'upstream');
      assert.equal(error.status, 302);
      assert.notEqual(error.message, '响应不是合法 JSON');
      return true;
    },
  );
});
