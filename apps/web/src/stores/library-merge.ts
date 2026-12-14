import type { LibrarySyncItem } from '../services/auth-api';
import type { LibraryItem } from './library';

export interface CloudLibraryRow {
  kind: 'favorite' | 'history';
  seriesId: string;
  payload: string;
  updatedAt: number;
  deletedAt: number | null;
  conflict?: boolean;
}

export interface LibrarySnapshot {
  favorites: LibraryItem[];
  history: LibraryItem[];
}

export interface MergedLibrary {
  favorites: LibraryItem[];
  history: LibraryItem[];
  missing: LibrarySyncItem[];
}

function safeNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nonEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function libraryItemOf(value: unknown): LibraryItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const seriesId = String(raw.seriesId ?? '').trim();
  const title = String(raw.title ?? '').trim();
  if (!seriesId || !title) return null;
  const lastEpisodeIndex = safeNumber(raw.lastEpisodeIndex);
  return {
    seriesId,
    title,
    cover: String(raw.cover ?? ''),
    episodeCount: Math.max(0, safeNumber(raw.episodeCount)),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).slice(0, 6) : [],
    episodeLabel: String(raw.episodeLabel ?? ''),
    completionStatus: 'unknown',
    publishedAt: null,
    rank: null,
    heat: '',
    url: String(raw.url ?? ''),
    addedAt: Math.max(0, safeNumber(raw.addedAt)),
    ...(Number.isSafeInteger(lastEpisodeIndex) && lastEpisodeIndex > 0 ? { lastEpisodeIndex } : {}),
    ...(safeNumber(raw.updatedAt) > 0 ? { updatedAt: safeNumber(raw.updatedAt) } : {}),
    ...(raw.conflict === true ? { conflict: true } : {}),
  };
}

export function parseLibraryPayload(payload: string, fallbackSeriesId: string): LibraryItem | null {
  try {
    const raw = JSON.parse(payload) as Record<string, unknown>;
    return libraryItemOf({
      ...raw,
      seriesId: String(raw.seriesId ?? fallbackSeriesId),
      tags: Array.isArray(raw.tags) ? raw.tags : raw.source ? [raw.source] : [],
    });
  } catch {
    return null;
  }
}

export function toCloudPayload(item: LibraryItem, clientUpdatedAt = item.updatedAt ?? Date.now()): string {
  return JSON.stringify({
    seriesId: item.seriesId,
    title: item.title,
    cover: item.cover,
    episodeCount: item.episodeCount,
    source: item.tags[0] ?? '',
    addedAt: item.addedAt,
    updatedAt: item.updatedAt ?? clientUpdatedAt,
    clientUpdatedAt,
    ...(item.lastEpisodeIndex && item.lastEpisodeIndex > 0 ? { lastEpisodeIndex: item.lastEpisodeIndex } : {}),
  });
}

function preferValue(local: string, cloud: string, localUpdated: number, cloudUpdated: number): string {
  const a = nonEmpty(local);
  const b = nonEmpty(cloud);
  if (!a) return b;
  if (!b) return a;
  return cloudUpdated > localUpdated ? b : a;
}

/**
 * Merge two versions of the same `kind + seriesId` record without regressing progress.
 * History uses `addedAt` as the last-watched time, so it must never move backwards.
 */
export function mergeLibraryItem(
  local: LibraryItem,
  cloud: LibraryItem,
  cloudUpdatedAt = 0,
  preferLatestAddedAt = false,
): LibraryItem {
  const localUpdated = local.updatedAt ?? 0;
  const updatedAt = Math.max(localUpdated, cloudUpdatedAt, cloud.updatedAt ?? 0);
  const localAdded = local.addedAt > 0 ? local.addedAt : Number.MAX_SAFE_INTEGER;
  const cloudAdded = cloud.addedAt > 0 ? cloud.addedAt : Number.MAX_SAFE_INTEGER;
  const addedAt = preferLatestAddedAt
    ? Math.max(local.addedAt ?? 0, cloud.addedAt ?? 0)
    : Math.min(localAdded, cloudAdded) === Number.MAX_SAFE_INTEGER ? 0 : Math.min(localAdded, cloudAdded);
  const lastEpisodeIndex = Math.max(local.lastEpisodeIndex ?? 0, cloud.lastEpisodeIndex ?? 0);
  const episodeCount = Math.max(local.episodeCount ?? 0, cloud.episodeCount ?? 0);
  const source = preferValue(local.tags[0] ?? '', cloud.tags[0] ?? '', localUpdated, cloudUpdatedAt);
  return {
    ...local,
    title: preferValue(local.title, cloud.title, localUpdated, cloudUpdatedAt) || local.title,
    cover: preferValue(local.cover, cloud.cover, localUpdated, cloudUpdatedAt),
    episodeCount,
    tags: source ? [source] : [],
    addedAt,
    ...(lastEpisodeIndex > 0 ? { lastEpisodeIndex } : {}),
    updatedAt,
    ...(local.conflict || cloud.conflict ? { conflict: true } : {}),
  };
}

/**
 * Merge local state with a cloud snapshot as a union keyed by `kind + seriesId`.
 * Cloud tombstones remove local rows unless this sync just flushed a local
 * change for the same key. The result is never capped; display code decides
 * how many rows to render.
 */
export function mergeLibrarySnapshots(
  local: LibrarySnapshot,
  cloud: CloudLibraryRow[],
  flushedKeys: Set<string>,
): MergedLibrary {
  const favorites = [...local.favorites];
  const history = [...local.history];
  const cloudKeys = new Set<string>();

  for (const row of cloud) {
    const list = row.kind === 'favorite' ? favorites : history;
    const key = `${row.kind}:${row.seriesId}`;
    const index = list.findIndex((item) => item.seriesId === row.seriesId);
    if (row.deletedAt) {
      if (!flushedKeys.has(key) && index >= 0) list.splice(index, 1);
      continue;
    }
    const parsed = parseLibraryPayload(row.payload, row.seriesId);
    if (!parsed) continue;
    const cloudItem = { ...parsed, ...(row.conflict ? { conflict: true } : {}) };
    cloudKeys.add(key);
    if (index >= 0) {
      list[index] = mergeLibraryItem(list[index], cloudItem, row.updatedAt, row.kind === 'history');
    }
    else list.unshift(cloudItem);
  }

  const missing: LibrarySyncItem[] = [];
  const collect = (kind: 'favorite' | 'history', items: LibraryItem[]) => {
    for (const item of items) {
      const key = `${kind}:${item.seriesId}`;
      if (cloudKeys.has(key) || flushedKeys.has(key)) continue;
      const updatedAt = item.updatedAt ?? Date.now();
      missing.push({
        kind,
        seriesId: item.seriesId,
        payload: toCloudPayload(item, updatedAt),
        deletedAt: null,
        updatedAt,
      });
    }
  };
  collect('favorite', favorites);
  collect('history', history);
  return { favorites, history, missing };
}

/** Newest-first ordering used by both tabs; state itself keeps the full set. */
export function sortForDisplay(items: LibraryItem[]): LibraryItem[] {
  return [...items].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || a.seriesId.localeCompare(b.seriesId));
}
