import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AuthError } from './types.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function equalText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function hashPassword(password: string, saltHex = randomBytes(16).toString('hex')): {
  hash: string;
  salt: string;
} {
  return { hash: scryptSync(password, saltHex, 64).toString('hex'), salt: saltHex };
}

export function verifyPassword(password: string, saltHex: string, hashHex: string): boolean {
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== 64) return false;
  const actual = scryptSync(password, saltHex, 64);
  return timingSafeEqual(actual, expected);
}

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new AuthError('TOTP 密钥格式无效', 400, 'input');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** RFC 6238 TOTP code for a given 30-second step. */
export function totpAt(secret: string, step: number): string {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/** Returns the matched time step, or null when the code is invalid. */
export function verifyTotp(secret: string, code: string, now = Date.now(), window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const currentStep = Math.floor(now / 30_000);
  for (let delta = -window; delta <= window; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    if (equalText(totpAt(secret, step), code)) return step;
  }
  return null;
}

export function otpauthUri(username: string, secret: string, issuer = 'Hongguo Web'): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(username)}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export interface SecretCipher {
  readonly enabled: boolean;
  encrypt(plain: string): string;
  decrypt(value: string): string;
}

/** AES-256-GCM encryption for TOTP secrets; disabled when AUTH_SECRET is absent. */
export function createSecretCipher(authSecret?: string): SecretCipher {
  if (!authSecret) {
    return {
      enabled: false,
      encrypt: () => {
        throw new AuthError('未配置 AUTH_SECRET，无法使用 TOTP', 503, 'config');
      },
      decrypt: () => {
        throw new AuthError('未配置 AUTH_SECRET，无法使用 TOTP', 503, 'config');
      },
    };
  }
  const key = createHash('sha256').update(authSecret).digest();
  return {
    enabled: true,
    encrypt(plain: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
    },
    decrypt(value: string): string {
      const parts = value.split('.');
      if (parts.length !== 3) throw new AuthError('TOTP 密钥损坏', 500, 'internal');
      try {
        const iv = Buffer.from(parts[0], 'base64url');
        const tag = Buffer.from(parts[1], 'base64url');
        const encrypted = Buffer.from(parts[2], 'base64url');
        const decipher = createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
      } catch {
        throw new AuthError('TOTP 密钥损坏', 500, 'internal');
      }
    },
  };
}
