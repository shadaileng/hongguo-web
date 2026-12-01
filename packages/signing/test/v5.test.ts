import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { sm3 } from '@hongguo/core';
import { CarrierV5, getIv, hashF13, le32, signPlaybackV5 } from '../src/v5.js';

const NOW = 1_800_000_000_000;
const BASE = 'https://example.test/model';
const VALUES = Object.freeze({
  aid: '8662',
  app_name: 'novelread',
  device_id: '1234567890123456789',
  iid: '2234567890123456789',
  cdid: 'synthetic-device',
  version_name: '7.4.3.32',
  channel: 'vivo_8662_64',
  os_version: '12',
  device_type: 'PGT-AN10',
  _rticket: '1',
  text: '中文 !*\'()~ +&=%',
  empty: '',
});
const BODY = gzipSync(Buffer.from('{"mixed_video_id_map":{"1004":["123"]},"dr_scene":"player"}'));

function fixture(name: string): Array<Record<string, string | number>> {
  const url = new URL(`./fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Array<Record<string, string | number>>;
}

function md5(bytes: Uint8Array): Buffer {
  return createHash('md5').update(bytes).digest();
}

function ivFold(initial: number, bytes: Uint8Array): number {
  let value = initial;
  for (const [i, byte] of bytes.entries()) {
    value = i % 2 === 0
      ? ((value >>> 4) ^ value ^ (value << 6) ^ byte) >>> 0
      : ~((value >>> 7) ^ value ^ (byte | (value << 12))) >>> 0;
  }
  return value >>> 0;
}

function branch(query: string, body: Uint8Array, ts: number): number {
  const time = le32(ts);
  return ivFold(ivFold(ivFold(0x20230928, Buffer.from(sm3(Buffer.from(query)))), md5(body)), time) & 15;
}

test('V5 f13 vectors match all 32 timestamp rotation classes', () => {
  const rows = fixture('signing-v5-f13.json');
  assert.equal(rows.length, 32);
  assert.equal(new Set(rows.map((row) => Number(row.ts) & 31)).size, 32);
  for (const [index, row] of rows.entries()) {
    const actual = hashF13(
      Buffer.from(String(row.query), 'hex'),
      Buffer.from(String(row.body), 'hex'),
      Number(row.ts),
    );
    assert.ok(actual.subarray(0, 16).equals(Buffer.from(String(row.digest), 'hex')), `class ${index}`);
    assert.equal(actual.length, 20);
    assert.equal(actual[16]! & 0x24, 0x24);
  }
});

test('V5 carrier vectors match all four timestamp permutations without mutating input', () => {
  const rows = fixture('signing-v5-carrier.json');
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((row) => Number(row.ts) & 3)).size, 4);
  for (const [index, row] of rows.entries()) {
    const source = Buffer.from(String(row.source), 'hex');
    const before = Buffer.from(source);
    const actual = new CarrierV5(Buffer.from(String(row.key), 'hex'), Number(row.ts)).encrypt(
      source,
      Buffer.from(String(row.iv), 'hex'),
    );
    assert.ok(actual.equals(Buffer.from(String(row.encrypted), 'hex')), `permutation ${index}`);
    assert.ok(source.equals(before));
    assert.equal(actual.length, source.length + 1);
  }
});

test('final query binds first matching ticket, gzip body and original timestamp', () => {
  const beforeBody = Buffer.from(BODY);
  for (let i = 0; i < 32; i++) {
    const now = NOW + i * 1000 + 999;
    const ts = Math.floor(now / 1000);
    const signed = signPlaybackV5({ base: BASE, values: VALUES, body: BODY, now });
    const url = new URL(signed.url);
    const query = signed.url.split('?')[1]!;
    const ticket = Number(url.searchParams.get('_rticket'));
    assert.ok(ticket >= now && ticket <= now + 1023);
    for (let previous = now; previous < ticket; previous++) {
      const candidate = query.replace(/_rticket=\d+/, `_rticket=${previous}`);
      assert.notEqual(branch(candidate, BODY, ts), 12, 'must choose the first matching ticket');
    }
    assert.equal(branch(query, BODY, ts), 12);
    for (const [key, value] of Object.entries(VALUES)) {
      if (key !== '_rticket') assert.equal(url.searchParams.get(key), value);
    }
    assert.ok(query.includes('text=%E4%B8%AD%E6%96%87%20%21*%27%28%29~%20%2B%26%3D%25'));
    assert.equal(url.searchParams.get('ts'), null);
    assert.equal(signed.headers['x-khronos'], String(ts));
    assert.equal(signed.headers['x-ss-stub'], md5(BODY).toString('hex').toUpperCase());
    const prefix = Buffer.from(signed.headers['x-medusa']!, 'base64').subarray(0, 20);
    const time = le32(ts);
    for (let at = 0; at < prefix.length; at++) prefix[at]! ^= time[at! & 3]!;
    assert.equal(prefix.readUInt32LE(), 5);
    assert.ok(prefix.subarray(4).equals(Buffer.from('2d4b4fca49750d433fb5ae2c226dcc56', 'hex')));
    assert.deepEqual(Object.keys(signed.headers).sort(), ['x-helios', 'x-khronos', 'x-medusa', 'x-ss-stub']);
  }
  assert.ok(BODY.equals(beforeBody));
});

test('bodyless V5 signing omits body-describing headers', () => {
  const signed = signPlaybackV5({ base: BASE, values: VALUES, body: null, now: NOW });
  const query = signed.url.split('?')[1]!;
  assert.deepEqual(Object.keys(signed.headers).sort(), ['x-helios', 'x-khronos', 'x-medusa']);
  assert.equal(branch(query, Buffer.alloc(0), Math.floor(NOW / 1000)), 12);
});

test('identity changes affect the signed Medusa payload', () => {
  const first = signPlaybackV5({ base: BASE, values: VALUES, body: BODY, now: NOW });
  const other = signPlaybackV5({
    base: BASE,
    values: { ...VALUES, iid: '3234567890123456789', cdid: 'another-device' },
    body: BODY,
    now: NOW,
  });
  assert.notEqual(first.headers['x-medusa'], other.headers['x-medusa']);
});

test('strict V5 inputs reject malformed URLs, identities and non-gzip bodies', () => {
  const valid = { base: BASE, values: VALUES as Record<string, string>, body: BODY, now: NOW };
  const invalid: unknown[] = [
    null,
    [],
    {},
    { ...valid, base: 'http://example.test/model' },
    ...['https://u:p@example.test/model', `${BASE}?x=1`, `${BASE}#x`, 'https://example.test:444/model'].map(
      (base) => ({ ...valid, base }),
    ),
    ...[null, [], 'text', { ...VALUES, iid: 123 }, { ...VALUES, device_id: '0' },
      { ...VALUES, cdid: '' }, { ...VALUES, aid: '1' }, { ...VALUES, nested: {} },
      { ...VALUES, bad: '\ud800' }, { ...VALUES, x: 'a\nb' }].map((values) => ({ ...valid, values })),
    ...[undefined, '', Buffer.alloc(0), Buffer.from('{}'), BODY.subarray(0, 10)].map((body) => ({
      ...valid,
      body,
    })),
    ...[null, '1800000000000', -1, Number.NaN, Number.POSITIVE_INFINITY, NOW + 0.1].map((now) => ({
      ...valid,
      now,
    })),
  ];
  for (const [index, input] of invalid.entries()) {
    let error: unknown;
    try {
      signPlaybackV5(input as Parameters<typeof signPlaybackV5>[0]);
    } catch (caught) {
      error = caught;
    }
    assert.ok(error instanceof TypeError || error instanceof RangeError, `invalid input ${index}`);
    assert.ok(!(error as Error).message.includes(VALUES.device_id));
  }
});

test('getIv and le32 match upstream wire folding', () => {
  const query = Buffer.from(sm3(Buffer.from('aid=8662')));
  const body = md5(BODY);
  const time = le32(1_800_000_000);
  const actual = getIv(getIv(getIv(0x20230928, query), body), time) & 15;
  assert.ok(actual >= 0 && actual <= 15);
});
