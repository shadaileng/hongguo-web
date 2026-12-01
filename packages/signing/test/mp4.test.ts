import assert from 'node:assert/strict';
import { test } from 'node:test';
import { box, buildEncryptedMp4, KEY, PLAIN1, PLAIN2 } from './helpers.js';
import { decryptMp4Buffer } from '../src/mp4.js';

test('decryptMp4Buffer decrypts samples, drops senc and fixes stco offsets', () => {
  const { file, stcoAt, payloadOffset } = buildEncryptedMp4();
  const original = Buffer.from(file);
  const result = decryptMp4Buffer(file, KEY);

  assert.ok(result.includes(PLAIN1), 'first sample is plaintext');
  assert.ok(result.includes(PLAIN2), 'second sample is plaintext');
  assert.ok(!result.includes(Buffer.from('senc', 'latin1')), 'encryption descriptor removed');
  assert.ok(file.equals(original), 'input buffer is not mutated');

  const mdatAt = result.indexOf(Buffer.from('mdat', 'latin1')) - 4;
  assert.ok(mdatAt > 0);
  assert.equal(result.readUInt32BE(stcoAt), mdatAt + 8);
  assert.notEqual(result.readUInt32BE(stcoAt), payloadOffset);
});

test('decryptMp4Buffer requires a moov box', () => {
  assert.throws(() => decryptMp4Buffer(box('mdat', Buffer.alloc(16)), KEY), /no moov box/);
});
