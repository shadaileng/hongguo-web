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
