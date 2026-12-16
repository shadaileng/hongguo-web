import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomFillSync,
  sign,
  verify,
} from 'node:crypto';
import { CommunityError } from './types.js';

function secretKey(authSecret: string | undefined): Buffer {
  if (!authSecret) {
    throw new CommunityError('社区共享需要配置 AUTH_SECRET', 503, 'config');
  }
  return createHash('sha256').update(authSecret).digest();
}

export function encryptCommunitySecret(plain: string, authSecret?: string): string {
  const iv = Buffer.alloc(12);
  randomFillSync(iv);
  const cipher = createCipheriv('aes-256-gcm', secretKey(authSecret), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decryptCommunitySecret(value: string, authSecret?: string): string {
  const parts = value.split('.');
  if (parts.length !== 3) throw new CommunityError('社区密钥格式损坏', 500, 'internal');
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', secretKey(authSecret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new CommunityError('社区密钥格式损坏', 500, 'internal');
  }
}

export interface CommunityKeyPair {
  publicKey: string;
  privateKeyEnc: string;
}

export function createCommunityKeyPair(authSecret?: string): CommunityKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const privateDer = privateKey.export({ type: 'pkcs8', format: 'der' }) as Buffer;
  const publicDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  return {
    publicKey: publicDer.toString('base64'),
    privateKeyEnc: encryptCommunitySecret(privateDer.toString('base64'), authSecret),
  };
}

export function signCommunityPayload(payload: string, privateKeyEnc: string, authSecret?: string): string {
  const privateDer = Buffer.from(decryptCommunitySecret(privateKeyEnc, authSecret), 'base64');
  const privateKey = createPrivateKey({ key: privateDer, format: 'der', type: 'pkcs8' });
  return sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
}

export function verifyCommunitySignature(payload: string, signature: string, publicKeyBase64: string): boolean {
  try {
    const publicDer = Buffer.from(publicKeyBase64, 'base64');
    const publicKey = createPublicKey({ key: publicDer, format: 'der', type: 'spki' });
    return verify(null, Buffer.from(payload, 'utf8'), publicKey, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}
