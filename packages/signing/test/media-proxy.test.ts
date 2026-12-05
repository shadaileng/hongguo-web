import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMediaProxy, type MediaFetchResult } from '../src/media-proxy.js';
import { decryptMp4Buffer } from '../src/mp4.js';
import { buildEncryptedMp4, KEY, makeSpadeA } from './helpers.js';

const MEDIA_URL = 'https://v3-hgweb.qznovelvod.com/episode.mp4?token=abc';
const SPADE = makeSpadeA(KEY.toString('hex'));

function fetcherFor(file: Buffer) {
  let calls = 0;
  const fetcher = async (): Promise<MediaFetchResult> => {
    calls++;
    return {
      status: 200,
      headers: { 'content-length': String(file.length), 'content-type': 'video/mp4' },
      body: Buffer.from(file),
    };
  };
  return { fetcher, calls: () => calls };
}

test('media proxy decrypts a registered source and serves full and Range requests', async () => {
  const { file } = buildEncryptedMp4();
  const expected = decryptMp4Buffer(file, KEY);
  const { fetcher, calls } = fetcherFor(file);
  const proxy = createMediaProxy({ fetcher });

  const token = proxy.register({ url: MEDIA_URL, spadeA: SPADE });
  assert.ok(token);
  assert.deepEqual(proxy.resolve(token), { url: MEDIA_URL, spadeA: SPADE });

  const full = await proxy.serve(token);
  assert.equal(full.status, 200);
  assert.equal(full.headers['Content-Type'], 'video/mp4');
  assert.equal(full.headers['Accept-Ranges'], 'bytes');
  assert.ok(full.body.equals(expected));

  const head = await proxy.serve(token, 'bytes=0-9');
  assert.equal(head.status, 206);
  assert.ok(head.body.equals(expected.subarray(0, 10)));
  assert.equal(head.headers['Content-Range'], `bytes 0-9/${expected.length}`);

  const open = await proxy.serve(token, 'bytes=10-');
  assert.equal(open.status, 206);
  assert.ok(open.body.equals(expected.subarray(10)));

  const suffix = await proxy.serve(token, 'bytes=-7');
  assert.equal(suffix.status, 206);
  assert.ok(suffix.body.equals(expected.subarray(expected.length - 7)));

  const spanning = await proxy.serve(token, `bytes=0-${expected.length - 1}`);
  assert.equal(spanning.status, 206);
  assert.ok(spanning.body.equals(expected));

  assert.equal(calls(), 1, 'decrypted file is cached by token');
});

test('media proxy rejects invalid ranges, unknown tokens and blocked URLs', async () => {
  const { file } = buildEncryptedMp4();
  const { fetcher } = fetcherFor(file);
  const proxy = createMediaProxy({ fetcher });
  const token = proxy.register({ url: MEDIA_URL, spadeA: SPADE });

  const invalid = await proxy.serve(token, 'bytes=99999-');
  assert.equal(invalid.status, 416);
  assert.match(invalid.headers['Content-Range'] ?? '', /^bytes \*\/\d+$/);

  const missing = await proxy.serve('unknown-token');
  assert.equal(missing.status, 404);
  assert.throws(() => proxy.register({ url: 'http://127.0.0.1/secret.mp4', spadeA: SPADE }), /BLOCKED/);
  assert.throws(() => proxy.register({ url: 'https://example.test/a.mp4', spadeA: SPADE }), /BLOCKED/);
});

test('media proxy serves cleartext sources without a key', async () => {
  const { file } = buildEncryptedMp4();
  const { fetcher } = fetcherFor(file);
  const proxy = createMediaProxy({ fetcher });
  const token = proxy.register({ url: MEDIA_URL, spadeA: null });
  const response = await proxy.serve(token, 'bytes=0-3');
  assert.equal(response.status, 206);
  assert.ok(response.body.equals(file.subarray(0, 4)));
});

test('media proxy reports controlled 502 codes and logs only a token hash', async () => {
  const logs: string[] = [];
  const proxy = createMediaProxy({
    fetcher: async () => ({ status: 403, headers: {}, body: Buffer.alloc(0) }),
    logger: { warn: (message) => logs.push(message) },
  });
  const token = proxy.register({ url: MEDIA_URL, spadeA: null });
  const response = await proxy.serve(token);

  assert.equal(response.status, 502);
  assert.deepEqual(JSON.parse(response.body.toString()), {
    error: { message: 'HTTP_403', kind: 'upstream' },
  });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^media:error status=502 code=HTTP_403 token=[0-9a-f]{8} ms=\d+$/);
  assert.ok(!logs[0].includes(token));
  assert.ok(!logs[0].includes(MEDIA_URL));
});

test('media proxy never leaks raw fetch or decrypt error text', async () => {
  const logs: string[] = [];
  const logger = { warn: (message: string) => logs.push(message) };
  const failedFetch = createMediaProxy({
    fetcher: async () => {
      throw new Error(`fetch failed for ${MEDIA_URL}`);
    },
    logger,
  });
  const fetchToken = failedFetch.register({ url: MEDIA_URL, spadeA: null });
  const fetchResponse = await failedFetch.serve(fetchToken);
  assert.equal(fetchResponse.status, 502);
  assert.deepEqual(JSON.parse(fetchResponse.body.toString()), {
    error: { message: 'MEDIA_FETCH_FAILED', kind: 'upstream' },
  });

  const { fetcher: corruptFetcher } = fetcherFor(Buffer.from('not an mp4'));
  const corrupt = createMediaProxy({ fetcher: corruptFetcher, logger });
  const decryptToken = corrupt.register({ url: MEDIA_URL, spadeA: SPADE });
  const decryptResponse = await corrupt.serve(decryptToken);
  assert.equal(decryptResponse.status, 502);
  assert.deepEqual(JSON.parse(decryptResponse.body.toString()), {
    error: { message: 'DECRYPT_FAILED', kind: 'upstream' },
  });

  const rendered = JSON.stringify(logs);
  assert.ok(!rendered.includes(MEDIA_URL));
  assert.ok(!rendered.includes('fetch failed for'));
  assert.ok(!rendered.includes('no moov box'));
});

test('media proxy follows allow-listed CDN redirects with redirect: manual', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input: RequestInfo | URL) => {
    requested.push(String(input));
    if (requested.length === 1) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'https://1aaapdvq9v7ro58h153rpockgwjnbjoe4fioujrkxhq.bdcgslb.com/media.mp4',
        },
      });
    }
    return new Response(Buffer.from('plain'), { status: 200 });
  };
  try {
    const proxy = createMediaProxy();
    const token = proxy.register({ url: MEDIA_URL, spadeA: null });
    const response = await proxy.serve(token, 'bytes=0-3');
    assert.equal(response.status, 206);
    assert.ok(response.body.equals(Buffer.from('plai')));
    assert.equal(requested.length, 2);
    assert.match(requested[1] ?? '', /^https:\/\/[^/]+\.bdcgslb\.com\//);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('media proxy blocks redirects outside the media host allow-list and logs only the host', async () => {
  const originalFetch = globalThis.fetch;
  const logs: string[] = [];
  globalThis.fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { Location: 'https://evil.example.test/secret.mp4?key=abc123' },
    });
  try {
    const proxy = createMediaProxy({ logger: { warn: (message) => logs.push(message) } });
    const token = proxy.register({ url: MEDIA_URL, spadeA: null });
    const response = await proxy.serve(token);
    assert.equal(response.status, 502);
    assert.deepEqual(JSON.parse(response.body.toString()), {
      error: { message: 'REDIRECT_BLOCKED', kind: 'upstream' },
    });
    assert.equal(logs.length, 1);
    assert.match(logs[0], /code=REDIRECT_BLOCKED host=evil\.example\.test token=[0-9a-f]{8}/);
    assert.ok(!logs[0].includes('secret.mp4'));
    assert.ok(!logs[0].includes('key=abc123'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
