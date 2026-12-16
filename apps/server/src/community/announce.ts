import { signCommunityPayload, verifyCommunitySignature } from './crypto.js';
import { canonicalRecordPayload } from './records.js';
import type { CommunityAnnounce } from './types.js';

export const COMMUNITY_SWARM = 'hongguo-community-v1';

export type AnnounceInput = Omit<CommunityAnnounce, 'type' | 'swarm' | 'signature'>;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validHttps(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function signAnnounce(
  input: AnnounceInput,
  privateKeyEnc: string,
  authSecret: string | undefined,
): CommunityAnnounce {
  const base: Omit<CommunityAnnounce, 'signature'> = {
    type: 'community.announce.v1',
    swarm: COMMUNITY_SWARM,
    ...input,
    capabilities: input.capabilities.map(String).slice(0, 20),
  };
  const signature = signCommunityPayload(canonicalRecordPayload(base), privateKeyEnc, authSecret);
  return { ...base, signature };
}

export function verifyAnnounce(
  value: unknown,
  now = Date.now(),
  clockSkewMs = 300_000,
): CommunityAnnounce | null {
  if (!isObject(value)) return null;
  if (
    value.type !== 'community.announce.v1' ||
    value.swarm !== COMMUNITY_SWARM ||
    typeof value.instanceId !== 'string' || !value.instanceId ||
    typeof value.baseUrl !== 'string' || !validHttps(value.baseUrl) ||
    typeof value.publicKey !== 'string' || !value.publicKey ||
    typeof value.version !== 'string' ||
    typeof value.schemaVersion !== 'string' ||
    !Array.isArray(value.capabilities) ||
    typeof value.timestamp !== 'number' || !Number.isSafeInteger(value.timestamp) ||
    typeof value.nonce !== 'string' || !value.nonce ||
    typeof value.ttl !== 'number' || value.ttl <= 0 ||
    typeof value.signature !== 'string'
  ) {
    return null;
  }
  if (Math.abs(now - value.timestamp) > clockSkewMs) return null;
  if (!verifyCommunitySignature(canonicalRecordPayload(value), value.signature, value.publicKey)) return null;
  return value as unknown as CommunityAnnounce;
}
