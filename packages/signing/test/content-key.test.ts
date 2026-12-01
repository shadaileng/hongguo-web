import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import { test } from 'node:test';
import { avBase64Decode, decryptSample, deriveContentKey } from '../src/content-key.js';
import { makeSpadeA } from './helpers.js';

function encryptSample(key: Buffer, nonce: Buffer, plain: Buffer): Buffer {
  const blocks = Math.ceil(plain.length / 16);
  const input = Buffer.alloc(blocks * 16);
  for (let block = 0; block < blocks; block++) {
    nonce.subarray(0, 8).copy(input, block * 16);
    input.writeBigUInt64BE(BigInt(block), block * 16 + 8);
  }
  const cipheriv = createCipheriv('aes-128-ecb', key, null);
  cipheriv.setAutoPadding(false);
  const stream = Buffer.concat([cipheriv.update(input), cipheriv.final()]);
  const out = Buffer.alloc(plain.length);
  for (let i = 0; i < plain.length; i++) out[i] = plain[i]! ^ stream[i]!;
  return out;
}

test('deriveContentKey recovers the 16-byte key from a synthetic spade_a', () => {
  for (const hex of [
    '00112233445566778899aabbccddeeff',
    'fedcba98765432100123456789abcdef',
    'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb',
  ]) {
    const token = makeSpadeA(hex);
    assert.equal(avBase64Decode(token).length, 40);
    const key = deriveContentKey(token);
    assert.ok(key, `key for ${hex}`);
    assert.equal(key.toString('hex'), hex);
    assert.equal(key.length, 16);
  }
});

test('deriveContentKey rejects malformed tokens without throwing', () => {
  for (const value of [undefined, '', 'AAAA', 'not-base64!!!', Buffer.from('x')]) {
    assert.equal(deriveContentKey(value), null);
  }
});

test('CENC sample decryption round-trips including multi-block samples', () => {
  const key = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const nonce = Buffer.from('0102030405060708', 'hex');
  for (const plain of [
    Buffer.from('short'),
    Buffer.from('exactly-sixteen!'),
    Buffer.from('a longer sample that spans several AES blocks'),
  ]) {
    const cipher = encryptSample(key, nonce, plain);
    assert.deepEqual(decryptSample(key, nonce, cipher), plain);
    assert.notDeepEqual(cipher, plain);
  }
  assert.equal(decryptSample(key, nonce, Buffer.alloc(0)).length, 0);
  assert.throws(() => decryptSample(Buffer.alloc(8), nonce, Buffer.from('x')), /INVALID_CENC_KEY/);
});
