import { createHash } from 'node:crypto';
import type { LibraryItemRow } from './types.js';

/** Deterministic JSON serialization used only for change detection. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(',')}}`;
}

const IGNORED_PAYLOAD_KEYS = new Set(['updatedAt', 'clientUpdatedAt', 'revision', 'deviceId', 'conflict']);

export function normalizedPayload(payload: string): unknown {
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!IGNORED_PAYLOAD_KEYS.has(key)) result[key] = value;
    }
    return result;
  } catch {
    return payload;
  }
}

/** Hash the logical (non-deleted) library snapshot, excluding write-time metadata. */
export function librarySnapshotHash(rows: LibraryItemRow[]): string {
  const snapshot = rows
    .filter((row) => row.deletedAt === null)
    .map((row) => ({
      kind: row.kind,
      seriesId: row.seriesId,
      payload: normalizedPayload(row.payload),
    }))
    .sort((a, b) => `${a.kind}:${a.seriesId}`.localeCompare(`${b.kind}:${b.seriesId}`));
  return createHash('md5').update(stableStringify(snapshot)).digest('hex');
}
