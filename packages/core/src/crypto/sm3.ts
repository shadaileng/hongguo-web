import { toBytes } from './hex.js';

const rotate = (value: number, bits: number): number =>
  ((value << (bits & 31)) | (value >>> ((32 - bits) & 31))) >>> 0;

/**
 * SM3 (GB/T 32905) in pure JavaScript, ported from the desktop project.
 * Browsers do not expose SM3 through WebCrypto, so the core carries its own.
 */
export function sm3(input: string | Uint8Array): Uint8Array {
  const source = toBytes(input);
  const paddedLength = Math.ceil((source.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLength);
  data.set(source);
  data[source.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setBigUint64(paddedLength - 8, BigInt(source.length) * 8n, false);

  const state = new Uint32Array([
    0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600, 0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e,
  ]);
  const words = new Uint32Array(68);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 68; i++) {
      const x = (words[i - 16] as number) ^ (words[i - 9] as number) ^ rotate(words[i - 3] as number, 15);
      words[i] =
        x ^ rotate(x, 15) ^ rotate(x, 23) ^ rotate(words[i - 13] as number, 7) ^ (words[i - 6] as number);
    }

    let a = state[0] as number;
    let b = state[1] as number;
    let c = state[2] as number;
    let d = state[3] as number;
    let e = state[4] as number;
    let f = state[5] as number;
    let g = state[6] as number;
    let h = state[7] as number;

    for (let i = 0; i < 64; i++) {
      const a12 = rotate(a, 12);
      const s1 = rotate((a12 + e + rotate(i < 16 ? 0x79cc4519 : 0x7a879d8a, i)) >>> 0, 7);
      const s2 = s1 ^ a12;
      const ff = i < 16 ? a ^ b ^ c : (a & b) | (a & c) | (b & c);
      const gg = i < 16 ? e ^ f ^ g : (e & f) | (~e & g);
      const t1 = (ff + d + s2 + ((words[i] as number) ^ (words[i + 4] as number))) >>> 0;
      const t2 = (gg + h + s1 + (words[i] as number)) >>> 0;
      d = c;
      c = rotate(b, 9);
      b = a;
      a = t1;
      h = g;
      g = rotate(f, 19);
      f = e;
      e = (t2 ^ rotate(t2, 9) ^ rotate(t2, 17)) >>> 0;
    }

    state[0] = (state[0] as number) ^ a;
    state[1] = (state[1] as number) ^ b;
    state[2] = (state[2] as number) ^ c;
    state[3] = (state[3] as number) ^ d;
    state[4] = (state[4] as number) ^ e;
    state[5] = (state[5] as number) ^ f;
    state[6] = (state[6] as number) ^ g;
    state[7] = (state[7] as number) ^ h;
  }

  const digest = new Uint8Array(32);
  const out = new DataView(digest.buffer);
  for (let i = 0; i < 8; i++) out.setUint32(i * 4, state[i] as number, false);
  return digest;
}
