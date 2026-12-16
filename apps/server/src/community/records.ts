import { randomBytes } from 'node:crypto';
import { signCommunityPayload, verifyCommunitySignature } from './crypto.js';
import {
  CommunityError,
  type CommunityDataset,
  type CommunityLibraryRecord,
  type CommunityRecord,
  type CommunityRevokeRecord,
  type LibraryRecordPayload,
} from './types.js';

const DATASETS = new Set<CommunityDataset>(['library.favorite', 'library.history']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (isPlainObject(value)) {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) output[key] = stable(value[key]);
    }
    return output;
  }
  return value;
}

export function canonicalRecordPayload(record: Record<string, unknown>): string {
  const { signature: _signature, ...rest } = record;
  return JSON.stringify(stable(rest));
}

export function signCommunityRecord<T extends Record<string, unknown>>(
  record: T,
  privateKeyEnc: string,
  authSecret: string | undefined,
): T & { signature: string } {
  const signature = signCommunityPayload(canonicalRecordPayload(record), privateKeyEnc, authSecret);
  return { ...record, signature };
}

function isDataset(value: unknown): value is CommunityDataset {
  return typeof value === 'string' && DATASETS.has(value as CommunityDataset);
}

function isValidBase(value: Record<string, unknown>): boolean {
  return (
    typeof value.instanceId === 'string' && value.instanceId.length > 0 &&
    typeof value.subjectId === 'string' && value.subjectId.length > 0 &&
    isDataset(value.dataset) &&
    typeof value.publicKey === 'string' && value.publicKey.length > 0 &&
    typeof value.timestamp === 'number' && Number.isSafeInteger(value.timestamp) &&
    typeof value.nonce === 'string' && value.nonce.length > 0
  );
}

export function verifyCommunityRecord(value: unknown, now = Date.now(), clockSkewMs = 300_000): CommunityRecord | null {
  if (!isPlainObject(value)) return null;
  if (!isValidBase(value)) return null;
  if (Math.abs(now - Number(value.timestamp)) > clockSkewMs) return null;

  if (value.type === 'community.revoke.v1') {
    if (typeof value.signature !== 'string') return null;
    if (!verifyCommunitySignature(canonicalRecordPayload(value), value.signature, String(value.publicKey))) return null;
    return value as unknown as CommunityRevokeRecord;
  }

  if (value.type !== 'community.library.v1') return null;
  if (
    (value.kind !== 'favorite' && value.kind !== 'history') ||
    (value.op !== 'upsert' && value.op !== 'delete') ||
    typeof value.seriesId !== 'string' || !/^[A-Za-z0-9_:-]{1,128}$/.test(value.seriesId) ||
    typeof value.cursor !== 'number' || !Number.isSafeInteger(value.cursor) ||
    typeof value.ttl !== 'number' || value.ttl <= 0 ||
    !isPlainObject(value.payload) ||
    typeof value.signature !== 'string'
  ) {
    return null;
  }
  if (!verifyCommunitySignature(canonicalRecordPayload(value), value.signature, String(value.publicKey))) return null;
  return value as unknown as CommunityLibraryRecord;
}

export function newNonce(): string {
  return randomBytes(16).toString('base64url');
}

export function normalizePayload(payload: Record<string, unknown>, serverTime: number): LibraryRecordPayload {
  const output: LibraryRecordPayload = {};
  const title = payload.title;
  const cover = payload.cover;
  const source = payload.source;
  if (typeof title === 'string' && title.length <= 200) output.title = title;
  if (typeof cover === 'string' && /^https?:\/\//.test(cover) && cover.length <= 1024) output.cover = cover;
  if (typeof source === 'string' && source.length <= 64) output.source = source;
  output.bucketedAt = new Date(serverTime).toISOString().slice(0, 10);
  return output;
}

export function datasetKind(dataset: CommunityDataset): 'favorite' | 'history' {
  return dataset === 'library.favorite' ? 'favorite' : 'history';
}

export function datasetForKind(kind: 'favorite' | 'history'): CommunityDataset {
  return kind === 'favorite' ? 'library.favorite' : 'library.history';
}

export function requireDataset(value: unknown): CommunityDataset {
  if (!isDataset(value)) throw new CommunityError('数据集无效', 400, 'input');
  return value;
}
