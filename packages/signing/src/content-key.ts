import { createCipheriv } from 'node:crypto';

/** FFmpeg-style Base64 decoder: non-alphabet bytes are skipped, not fatal. */
export function avBase64Decode(value: unknown): Buffer {
  const text = String(value ?? '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const table = new Map([...chars].map((ch, index) => [ch, index]));
  const output: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of text) {
    if (ch === '=') break;
    const digit = table.get(ch);
    if (digit === undefined) continue;
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(output);
}

/**
 * Derives the 16-byte CENC key from the upstream `spade_a` token.
 * Returns null for malformed tokens; no secret values are logged.
 */
export function deriveContentKey(spadeA: unknown): Buffer | null {
  if (typeof spadeA !== 'string' || !spadeA) return null;
  const buf = avBase64Decode(spadeA);
  const length = buf.length;
  if (length < 3) return null;
  const key0 = buf[0]! ^ buf[1]! ^ buf[2]!;
  const x27 = key0 - 0x30;
  const w22 = length - key0 + 0x2f;
  if (x27 < 2 || w22 < 2 || w22 > length - 1) return null;

  const x21 = Buffer.from(buf.subarray(1, 1 + w22));
  let w11 = 0x55;
  let w12 = 0xfa;
  const w10 = 0xeb;
  for (let i = 0; i < x21.length; i++) {
    const w13 = x21[i]!;
    const pc = i.toString(2).split('1').length - 1;
    const w14 = (i & 1) === 0 ? w12 : w11;
    if ((i & 1) === 1) w11 = w13;
    else w12 = w13;
    x21[i] = ((w10 - pc) + (w14 ^ w13)) & 0xff;
  }

  const c0 = x21[0]!;
  let hval = 0;
  if (c0 >= 0x30 && c0 <= 0x39) hval = c0 - 0x30;
  else if (c0 >= 0x61 && c0 <= 0x7a) hval = c0 - 0x57;
  else return null;
  const w9 = w22 - hval;
  if (w9 < 2) return null;
  const hex = x21.subarray(1, 1 + w9 - 1).toString('ascii');
  if (hex.length !== 32) return null;
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) return null;
  return Buffer.from(hex, 'hex');
}

/** CENC AES-128-CTR sample decryption with an 8-byte IV prefix. */
export function decryptSample(key: Buffer, nonce: Buffer, cipher: Buffer): Buffer {
  if (cipher.length === 0) return Buffer.alloc(0);
  if (key.length !== 16 || nonce.length < 8) throw new Error('INVALID_CENC_KEY');
  const blocks = Math.ceil(cipher.length / 16);
  const input = Buffer.alloc(blocks * 16);
  for (let block = 0; block < blocks; block++) {
    nonce.subarray(0, 8).copy(input, block * 16);
    input.writeBigUInt64BE(BigInt(block), block * 16 + 8);
  }
  const cipheriv = createCipheriv('aes-128-ecb', key, null);
  cipheriv.setAutoPadding(false);
  const stream = Buffer.concat([cipheriv.update(input), cipheriv.final()]);
  const plain = Buffer.alloc(cipher.length);
  for (let i = 0; i < cipher.length; i++) plain[i] = cipher[i]! ^ stream[i]!;
  return plain;
}
