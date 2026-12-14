import { defineStore } from 'pinia';
import type { DramaSummary, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { authApi, type LibraryEventInput, type LibrarySyncItem } from '../services/auth-api';
import { libraryLocalHash } from './library-hash';
import { libraryItemOf, mergeLibrarySnapshots, toCloudPayload } from './library-merge';
import { pinia } from './pinia';
import { useAuthStore } from './auth';

export interface LibraryItem extends DramaSummary {
  addedAt: number;
  /** Last episode the user opened for this series (1-based, 0 = unknown). */
  lastEpisodeIndex?: number;
  /** Server/client write time used for deterministic field-level merges. */
  updatedAt?: number;
  /** True when another device has a divergent version of this record. */
  conflict?: boolean;
}

export interface UpdateInfo {
  lastTotal: number;
  lastCheckAt: number;
  newEpisodes: number;
  sequels: Array<{ seriesId: string; title: string }>;
}

export interface LibraryState {
  favorites: LibraryItem[];
  history: LibraryItem[];
  updates: Record<string, UpdateInfo>;
  lastCheckAt: number;
  syncedAt: number;
  /** Server-side global library version used for cheap change detection. */
  libraryVersion: number;
  /** MD5 of the logical cloud snapshot; primary change detector. */
  libraryHash: string;
  /** Last server event sequence applied to the local snapshot. */
  lastServerSeq: number;
  /** Changes that could not be uploaded yet; survives reloads and retries. */
  pendingChanges: LibrarySyncItem[];
  syncError: string;
}

export const LIBRARY_SYNC_EVENT = 'hongguo:library-synced';

const STORAGE_KEY = 'hongguo.library.v1';
const DEVICE_STORAGE_KEY = 'hongguo.library.device-id';
const SEQ_STORAGE_KEY = 'hongguo.library.device-seq';
const VERSION_EPOCH_STORAGE_KEY = 'hongguo.library.version-epoch';
/** Bump when sync cursor semantics change, to reset stale local cursors. */
const VERSION_EPOCH = 2;
const UPDATE_LIMIT = 100;
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

let cachedDeviceId: string | null = null;
let cachedSeq: number | null = null;

/** Drop cached browser identity; used when simulating a fresh browser or reload. */
export function resetLibrarySyncRuntime(): void {
  cachedDeviceId = null;
  cachedSeq = null;
}

/** Stable per-browser identity; the legacy shared value is replaced on first use. */
function deviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = localStorage.getItem(DEVICE_STORAGE_KEY) ?? '';
    if (existing && existing !== 'web-browser' && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
      cachedDeviceId = existing;
      return existing;
    }
    const created = globalThis.crypto?.randomUUID?.() ?? `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_STORAGE_KEY, created);
    cachedDeviceId = created;
    return created;
  } catch {
    cachedDeviceId = 'web-browser';
    return cachedDeviceId;
  }
}

function notifyLibrarySynced(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LIBRARY_SYNC_EVENT));
}

/** Monotonic per-device outbox sequence; retrying a change reuses its seq. */
function nextSeq(): number {
  if (cachedSeq === null) {
    try {
      cachedSeq = Math.max(0, Math.trunc(Number(localStorage.getItem(SEQ_STORAGE_KEY)) || 0));
    } catch {
      cachedSeq = 0;
    }
  }
  cachedSeq += 1;
  try {
    localStorage.setItem(SEQ_STORAGE_KEY, String(cachedSeq));
  } catch {
    /* storage may be unavailable */
  }
  return cachedSeq;
}

function emptyState(): LibraryState {
  return {
    favorites: [], history: [], updates: {}, lastCheckAt: 0, syncedAt: 0, libraryVersion: 0,
    libraryHash: '', lastServerSeq: 0, pendingChanges: [], syncError: '',
  };
}

function syncItemOf(value: unknown): LibrarySyncItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const kind = raw.kind === 'favorite' || raw.kind === 'history' ? raw.kind : null;
  const seriesId = String(raw.seriesId ?? '').trim();
  if (!kind || !seriesId || seriesId.length > 128) return null;
  return {
    kind,
    seriesId,
    payload: typeof raw.payload === 'string' ? raw.payload.slice(0, 4096) : '{}',
    deletedAt: typeof raw.deletedAt === 'number' ? raw.deletedAt : null,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    ...(typeof raw.seq === 'number' && Number.isSafeInteger(raw.seq) && raw.seq > 0 ? { seq: raw.seq } : {}),
  };
}

function storedVersionEpoch(): number {
  try {
    return Math.trunc(Number(localStorage.getItem(VERSION_EPOCH_STORAGE_KEY)) || 0);
  } catch {
    return 0;
  }
}

function load(): LibraryState {
  try {
    const versionEpoch = storedVersionEpoch();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      favorites: (Array.isArray(parsed.favorites) ? parsed.favorites : [])
        .map(libraryItemOf)
        .filter((item): item is LibraryItem => item !== null),
      history: (Array.isArray(parsed.history) ? parsed.history : [])
        .map(libraryItemOf)
        .filter((item): item is LibraryItem => item !== null),
      updates: (() => {
        const raw = parsed.updates;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        return Object.fromEntries(
          Object.entries(raw as Record<string, unknown>)
            .slice(0, UPDATE_LIMIT)
            .map(([key, value]) => {
              const row = value as Record<string, unknown>;
              return [key, {
                lastTotal: Number(row.lastTotal) || 0,
                lastCheckAt: Number(row.lastCheckAt) || 0,
                newEpisodes: Number(row.newEpisodes) || 0,
                sequels: Array.isArray(row.sequels)
                  ? row.sequels.slice(0, 3).map((item: any) => ({
                      seriesId: String(item?.seriesId ?? ''),
                      title: String(item?.title ?? ''),
                    })).filter((item: any) => item.seriesId && item.title)
                  : [],
              }];
            }),
        );
      })(),
      lastCheckAt: Number(parsed.lastCheckAt) || 0,
      syncedAt: Number(parsed.syncedAt) || 0,
      libraryVersion: versionEpoch === VERSION_EPOCH
        ? Math.max(0, Math.trunc(Number(parsed.libraryVersion) || 0))
        : 0,
      libraryHash: versionEpoch === VERSION_EPOCH && typeof parsed.libraryHash === 'string'
        ? parsed.libraryHash.slice(0, 32)
        : '',
      lastServerSeq: versionEpoch === VERSION_EPOCH
        ? Math.max(0, Math.trunc(Number(parsed.lastServerSeq) || 0))
        : 0,
      pendingChanges: (Array.isArray(parsed.pendingChanges) ? parsed.pendingChanges : [])
        .map(syncItemOf)
        .filter((item): item is LibrarySyncItem => item !== null),
      syncError: typeof parsed.syncError === 'string' ? parsed.syncError.slice(0, 160) : '',
    };
  } catch {
    return emptyState();
  }
}

export interface LibraryInput {
  seriesId: string;
  title: string;
  cover?: string;
  source?: SourceId;
  /** Total episode count advertised by the detail page (0 = unknown). */
  episodeCount?: number;
  /** 1-based index of the episode the user just opened. */
  lastEpisodeIndex?: number;
}

export const useLibraryStore = defineStore('library', {
  state: (): LibraryState => load(),
  getters: {
    isFavorite: (state) => (seriesId: string): boolean =>
      state.favorites.some((item) => item.seriesId === seriesId),
  },
  actions: {
    persist(): void {
      try {
        localStorage.setItem(VERSION_EPOCH_STORAGE_KEY, String(VERSION_EPOCH));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.$state));
      } catch {
        /* storage may be unavailable */
      }
    },
    enqueueChange(change: LibrarySyncItem): void {
      const key = `${change.kind}:${change.seriesId}`;
      const existing = this.pendingChanges.find((row) => `${row.kind}:${row.seriesId}` === key);
      const withSeq: LibrarySyncItem = { ...change, seq: change.seq ?? existing?.seq ?? nextSeq() };
      const rest = this.pendingChanges.filter((row) => `${row.kind}:${row.seriesId}` !== key);
      this.pendingChanges = [...rest, withSeq];
      if (this.pendingChanges.length > 400) {
        this.syncError = `待同步条目 ${this.pendingChanges.length} 条，将继续保留并重试`;
      }
      this.persist();
    },
    removePending(change: LibrarySyncItem): void {
      const key = `${change.kind}:${change.seriesId}`;
      this.pendingChanges = this.pendingChanges.filter((row) => {
        if (`${row.kind}:${row.seriesId}` !== key) return true;
        return typeof row.updatedAt === 'number' &&
          typeof change.updatedAt === 'number' &&
          row.updatedAt > change.updatedAt;
      });
      this.persist();
    },
    async sendChanges(items: LibrarySyncItem[]): Promise<number | null> {
      const auth = useAuthStore(pinia);
      if (!auth.isAuthenticated || !items.length) return null;
      const events: LibraryEventInput[] = items
        .filter((item): item is LibrarySyncItem & { seq: number } => typeof item.seq === 'number' && item.seq > 0)
        .map((item) => ({
          seq: item.seq,
          kind: item.kind,
          seriesId: item.seriesId,
          payload: item.payload,
          deletedAt: item.deletedAt,
          clientUpdatedAt: item.updatedAt,
        }));
      try {
        const result = await authApi.pushLibrary(
          deviceId(),
          items,
          auth.csrfToken,
          events,
          this.libraryVersion,
          this.libraryHash || undefined,
        );
        this.syncError = '';
        return result.serverTime;
      } catch (error) {
        this.syncError = error instanceof Error ? error.message.slice(0, 160) : '同步失败';
        return null;
      }
    },
    async flushPending(): Promise<LibrarySyncItem[]> {
      const items = [...this.pendingChanges];
      if (!items.length) return [];
      const serverTime = await this.sendChanges(items);
      if (serverTime === null) return [];
      for (const item of items) this.removePending(item);
      this.syncedAt = serverTime;
      // The write response advances the server version, but this client has
      // not applied other devices' changes in that version yet. Keep the old
      // libraryVersion so the following pull fetches the full snapshot.
      this.persist();
      return items;
    },
    async pushChange(kind: 'favorite' | 'history', item: LibraryItem, deleted = false): Promise<void> {
      const updatedAt = Date.now();
      item.updatedAt = updatedAt;
      const change: LibrarySyncItem = {
        kind,
        seriesId: item.seriesId,
        payload: toCloudPayload(item, updatedAt),
        deletedAt: deleted ? updatedAt : null,
        updatedAt,
      };
      // Queue before sending: a user who has not finished logging in, or a
      // failed request, must not lose the change.
      this.enqueueChange(change);
      const serverTime = await this.sendChanges([change]);
      if (serverTime !== null) {
        this.removePending(change);
        this.syncedAt = serverTime;
      }
      this.persist();
    },
    async pushAll(): Promise<void> {
      const auth = useAuthStore(pinia);
      if (!auth.isAuthenticated) return;
      const items: LibrarySyncItem[] = [
        ...this.favorites.map((item) => ({ kind: 'favorite' as const, seriesId: item.seriesId, payload: toCloudPayload(item) })),
        ...this.history.map((item) => ({ kind: 'history' as const, seriesId: item.seriesId, payload: toCloudPayload(item) })),
      ];
      if (!items.length) return;
      for (const item of items) this.enqueueChange(item);
      const serverTime = await this.sendChanges(items);
      if (serverTime !== null) {
        for (const item of items) this.removePending(item);
        this.syncedAt = serverTime;
      }
      this.persist();
    },
    async syncFromCloud(force = false): Promise<void> {
      const auth = useAuthStore(pinia);
      if (!auth.isAuthenticated) return;
      // Upload queued changes first: a tombstone or offline edit that just
      // reached the server must not be undone by the snapshot we pull below.
      // The local version deliberately stays unchanged until the snapshot is
      // merged, otherwise this client would skip changes made by other devices.
      const flushed = await this.flushPending();
      const flushedKeys = new Set(flushed.map((row) => `${row.kind}:${row.seriesId}`));
      // The server only returns `unchanged` when both the stored cloud hash
      // and the locally computed snapshot hash match. That catches local-only
      // records without special-casing force sync.
      const localHash = libraryLocalHash(this.favorites, this.history);
      let result = await authApi.pullLibrary(
        deviceId(),
        force ? 0 : this.syncedAt,
        this.libraryVersion,
        this.libraryHash || undefined,
        this.lastServerSeq,
        localHash,
      );
      // A failed upload leaves pending changes; never trust `unchanged` then.
      if (result.unchanged && this.pendingChanges.length > 0) {
        result = await authApi.pullLibrary(deviceId(), 0, undefined, undefined, undefined, localHash);
      }
      if (result.unchanged) {
        // Bootstrap the hash cursor even when data is unchanged; otherwise a
        // fresh client keeps falling back to `version=0` forever.
        let cursorChanged = false;
        if (typeof result.hash === 'string' && this.libraryHash !== result.hash) {
          this.libraryHash = result.hash;
          cursorChanged = true;
        }
        if (typeof result.serverSeq === 'number' && this.lastServerSeq !== result.serverSeq) {
          this.lastServerSeq = result.serverSeq;
          cursorChanged = true;
        }
        if (typeof result.version === 'number' && this.libraryVersion !== result.version) {
          this.libraryVersion = result.version;
          cursorChanged = true;
        }
        if (cursorChanged) this.persist();
        return;
      }
      const merged = mergeLibrarySnapshots(
        { favorites: this.favorites, history: this.history },
        result.items,
        flushedKeys,
      );
      this.favorites = merged.favorites;
      this.history = merged.history;
      this.syncedAt = result.serverTime;
      if (typeof result.hash === 'string') this.libraryHash = result.hash;
      if (typeof result.serverSeq === 'number') this.lastServerSeq = result.serverSeq;
      if (typeof result.version === 'number') this.libraryVersion = result.version;
      this.persist();
      if (merged.missing.length) {
        for (const item of merged.missing) this.enqueueChange(item);
        const serverTime = await this.sendChanges(merged.missing);
        if (serverTime !== null) {
          for (const item of merged.missing) this.removePending(item);
          this.syncedAt = serverTime;
          this.persist();
        }
      }
      notifyLibrarySynced();
    },
    toggleFavorite(input: LibraryInput): boolean {
      const index = this.favorites.findIndex((item) => item.seriesId === input.seriesId);
      if (index >= 0) {
        const removed = this.favorites[index];
        this.favorites.splice(index, 1);
        this.persist();
        void this.pushChange('favorite', removed, true);
        return false;
      }
      const item = { ...this.toItem(input), addedAt: Date.now() };
      this.favorites.unshift(item);
      this.persist();
      void this.pushChange('favorite', item);
      return true;
    },
    addHistory(input: LibraryInput): void {
      const existing = this.history.findIndex((item) => item.seriesId === input.seriesId);
      if (existing >= 0) this.history.splice(existing, 1);
      const item = { ...this.toItem(input), addedAt: Date.now() };
      this.history.unshift(item);
      this.persist();
      void this.pushChange('history', item);
    },
    async checkUpdates(force = false): Promise<{ checked: number; updated: number; sequels: number }> {
      if (!force && Date.now() - this.lastCheckAt < UPDATE_INTERVAL_MS) {
        const existing = Object.values(this.updates);
        return {
          checked: existing.length,
          updated: existing.filter((item) => item.newEpisodes > 0).length,
          sequels: existing.reduce((sum, item) => sum + item.sequels.length, 0),
        };
      }

      const seen = new Set<string>();
      const targets = [...this.favorites, ...this.history].filter((item) => {
        const key = `${item.tags[0] ?? 'hongguo'}:${item.seriesId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, UPDATE_LIMIT);

      const api = getApi();
      const results: Array<{ key: string; info: UpdateInfo }> = [];
      let index = 0;
      const worker = async (): Promise<void> => {
        while (index < targets.length) {
          const item = targets[index++];
          if (!item) break;
          const source = (item.tags[0] as SourceId) || 'hongguo';
          const key = `${source}:${item.seriesId}`;
          try {
            const detail = await api.getDetail(item.seriesId, { source });
            const total = detail.announcedTotal ?? detail.total;
            const previous = this.updates[key];
            const sequels = api.findSequels
              ? await api.findSequels(
                  { seriesId: item.seriesId, title: detail.title || item.title },
                  { query: { source } },
                ).catch(() => null)
              : null;
            results.push({
              key,
              info: {
                lastTotal: total,
                lastCheckAt: Date.now(),
                newEpisodes: previous ? Math.max(0, total - previous.lastTotal) : 0,
                sequels: (sequels?.results ?? []).slice(0, 3).map((candidate) => ({
                  seriesId: candidate.seriesId,
                  title: candidate.title,
                })),
              },
            });
          } catch {
            // One failed series must not discard the others.
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);

      const next: Record<string, UpdateInfo> = {};
      for (const { key, info } of results) next[key] = info;
      if (Object.keys(next).length) this.updates = next;
      this.lastCheckAt = Date.now();
      this.persist();
      const values = Object.values(this.updates);
      return {
        checked: results.length,
        updated: values.filter((item) => item.newEpisodes > 0).length,
        sequels: values.reduce((sum, item) => sum + item.sequels.length, 0),
      };
    },
    removeHistory(seriesId: string): void {
      const removed = this.history.find((item) => item.seriesId === seriesId);
      this.history = this.history.filter((item) => item.seriesId !== seriesId);
      this.persist();
      if (removed) void this.pushChange('history', removed, true);
    },
    removeFavorite(seriesId: string): void {
      const removed = this.favorites.find((item) => item.seriesId === seriesId);
      this.favorites = this.favorites.filter((item) => item.seriesId !== seriesId);
      this.persist();
      if (removed) void this.pushChange('favorite', removed, true);
    },
    clear(): void {
      const favorites = [...this.favorites];
      const history = [...this.history];
      const tombstones = this.pendingChanges.filter((row) => Boolean(row.deletedAt));
      this.$state = emptyState();
      this.pendingChanges = tombstones;
      this.persist();
      for (const item of favorites) void this.pushChange('favorite', item, true);
      for (const item of history) void this.pushChange('history', item, true);
    },
    toItem(input: LibraryInput): LibraryItem {
      return {
        seriesId: input.seriesId,
        title: input.title,
        cover: input.cover ?? '',
        episodeCount: input.episodeCount ?? 0,
        tags: input.source ? [String(input.source)] : [],
        episodeLabel: '',
        completionStatus: 'unknown',
        publishedAt: null,
        rank: null,
        heat: '',
        url: '',
        addedAt: 0,
        ...(input.lastEpisodeIndex && input.lastEpisodeIndex > 0
          ? { lastEpisodeIndex: input.lastEpisodeIndex }
          : {}),
      };
    },
  },
});
