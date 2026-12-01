import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';

export const KEY = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
export const IV1 = Buffer.from('0102030405060708', 'hex');
export const IV2 = Buffer.from('1112131415161718', 'hex');
export const PLAIN1 = Buffer.from('first encrypted sample');
export const PLAIN2 = Buffer.from('second encrypted sample, spanning blocks');

export function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

export function fullBox(type: string, versionFlags: number, payload: Buffer): Buffer {
  const flags = Buffer.alloc(4);
  flags.writeUInt32BE(versionFlags, 0);
  return box(type, Buffer.concat([flags, payload]));
}

export function u32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value, 0);
  return out;
}

export function encryptSample(plain: Buffer, nonce: Buffer): Buffer {
  const blocks = Math.ceil(plain.length / 16);
  const input = Buffer.alloc(blocks * 16);
  for (let block = 0; block < blocks; block++) {
    nonce.copy(input, block * 16);
    input.writeBigUInt64BE(BigInt(block), block * 16 + 8);
  }
  const cipheriv = createCipheriv('aes-128-ecb', KEY, null);
  cipheriv.setAutoPadding(false);
  const stream = Buffer.concat([cipheriv.update(input), cipheriv.final()]);
  const out = Buffer.alloc(plain.length);
  for (let i = 0; i < plain.length; i++) out[i] = plain[i]! ^ stream[i]!;
  return out;
}

export function makeSpadeA(hexKey: string): string {
  const hval = 3;
  const w22 = 33 + hval;
  const target = [0x30 + hval, ...Buffer.from(hexKey, 'ascii')];
  while (target.length < w22) target.push(0);

  let w11 = 0x55;
  let w12 = 0xfa;
  const w10 = 0xeb;
  const pre: number[] = [];
  for (let i = 0; i < w22; i++) {
    const w14 = (i & 1) === 0 ? w12 : w11;
    const pc = i.toString(2).split('1').length - 1;
    const diff = (target[i]! - (w10 - pc)) & 0xff;
    const byte = w14 ^ diff;
    pre.push(byte);
    if ((i & 1) === 1) w11 = byte;
    else w12 = byte;
  }
  const key0 = 0x30 + hval;
  const buf = Buffer.alloc(w22 + key0 - 0x2f);
  buf[0] = key0 ^ pre[0]! ^ pre[1]!;
  for (let i = 0; i < pre.length; i++) buf[i + 1] = pre[i]!;
  return buf.toString('base64');
}

export function buildEncryptedMp4(): { file: Buffer; stcoAt: number; payloadOffset: number } {
  const marker = Buffer.from('deadbeef', 'hex');
  const stsz = fullBox('stsz', 0, Buffer.concat([u32(0), u32(2), u32(PLAIN1.length), u32(PLAIN2.length)]));
  const stco = fullBox('stco', 0, Buffer.concat([u32(1), marker]));
  const stsc = fullBox('stsc', 0, Buffer.concat([u32(1), u32(1), u32(2), u32(1)]));
  const senc = fullBox('senc', 0, Buffer.concat([u32(2), IV1, IV2]));
  const stbl = box('stbl', Buffer.concat([stsz, stco, stsc, senc]));
  let moov = box('moov', box('trak', box('mdia', box('minf', stbl))));

  const stcoAt = moov.indexOf(marker);
  assert.ok(stcoAt > 0, 'stco offset marker present');
  const payloadOffset = moov.length + 8;
  moov.writeUInt32BE(payloadOffset, stcoAt);

  const mdat = box('mdat', Buffer.concat([encryptSample(PLAIN1, IV1), encryptSample(PLAIN2, IV2)]));
  return { file: Buffer.concat([moov, mdat]), stcoAt, payloadOffset };
}
