import { defineStore } from 'pinia';
import type { DramaSummary, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { authApi, type LibrarySyncItem } from '../services/auth-api';
import { pinia } from './pinia';
import { useAuthStore } from './auth';

export interface LibraryItem extends DramaSummary {
  addedAt: number;
  /** Last episode the user opened for this series (1-based, 0 = unknown). */
  lastEpisodeIndex?: number;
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
  /** Changes that could not be uploaded yet; survives reloads and retries. */
  pendingChanges: LibrarySyncItem[];
  syncError: string;
}

const STORAGE_KEY = 'hongguo.library.v1';
const DEVICE_ID = 'web-browser';
const HISTORY_LIMIT = 30;
const FAVORITE_LIMIT = 100;
const UPDATE_LIMIT = 100;
const PENDING_LIMIT = 400;
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

function emptyState(): LibraryState {
  return {
    favorites: [], history: [], updates: {}, lastCheckAt: 0, syncedAt: 0,
    pendingChanges: [], syncError: '',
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
  };
}

function itemOf(value: unknown): LibraryItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const seriesId = String(raw.seriesId ?? '').trim();
  const title = String(raw.title ?? '').trim();
  if (!seriesId || !title) return null;
  return {
    seriesId,
    title,
    cover: String(raw.cover ?? ''),
    episodeCount: Number(raw.episodeCount) || 0,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).slice(0, 6) : [],
    episodeLabel: String(raw.episodeLabel ?? ''),
    completionStatus: 'unknown',
    publishedAt: null,
    rank: null,
    heat: '',
    url: String(raw.url ?? ''),
    addedAt: Number(raw.addedAt) || 0,
    ...(Number.isSafeInteger(Number(raw.lastEpisodeIndex)) && Number(raw.lastEpisodeIndex) > 0
      ? { lastEpisodeIndex: Number(raw.lastEpisodeIndex) }
      : {}),
  };
}

function toCloudPayload(item: LibraryItem): string {
  return JSON.stringify({
    seriesId: item.seriesId,
    title: item.title,
    cover: item.cover,
    episodeCount: item.episodeCount,
    source: item.tags[0] ?? '',
    addedAt: item.addedAt,
    ...(item.lastEpisodeIndex && item.lastEpisodeIndex > 0 ? { lastEpisodeIndex: item.lastEpisodeIndex } : {}),
  });
}

function fromCloudPayload(payload: string, fallbackSeriesId: string): LibraryItem | null {
  try {
    const raw = JSON.parse(payload) as Record<string, unknown>;
    return itemOf({
      ...raw,
      seriesId: String(raw.seriesId ?? fallbackSeriesId),
      tags: Array.isArray(raw.tags) ? raw.tags : raw.source ? [raw.source] : [],
    });
  } catch {
    return null;
  }
}

function load(): LibraryState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      favorites: (Array.isArray(parsed.favorites) ? parsed.favorites : [])
        .map(itemOf)
        .filter((item): item is LibraryItem => item !== null)
        .slice(0, FAVORITE_LIMIT),
      history: (Array.isArray(parsed.history) ? parsed.history : [])
        .map(itemOf)
        .filter((item): item is LibraryItem => item !== null)
        .slice(0, HISTORY_LIMIT),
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
      pendingChanges: (Array.isArray(parsed.pendingChanges) ? parsed.pendingChanges : [])
        .map(syncItemOf)
        .filter((item): item is LibrarySyncItem => item !== null)
        .slice(-PENDING_LIMIT),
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
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.$state));
      } catch {
        /* storage may be unavailable */
      }
    },
    enqueueChange(change: LibrarySyncItem): void {
      const key = `${change.kind}:${change.seriesId}`;
      const rest = this.pendingChanges.filter((row) => `${row.kind}:${row.seriesId}` !== key);
      this.pendingChanges = [...rest, change].slice(-PENDING_LIMIT);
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
      try {
        const result = await authApi.pushLibrary(DEVICE_ID, items, auth.csrfToken);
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
      this.persist();
      return items;
    },
    async pushChange(kind: 'favorite' | 'history', item: LibraryItem, deleted = false): Promise<void> {
      const change: LibrarySyncItem = {
        kind,
        seriesId: item.seriesId,
        payload: toCloudPayload(item),
        deletedAt: deleted ? Date.now() : null,
        updatedAt: Date.now(),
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
      // Upload queued changes (including tombstones) before pulling, otherwise
      // a stale cloud row can resurrect an item the user just removed.
      const flushed = await this.flushPending();
      const flushedKeys = new Set(flushed.map((row) => `${row.kind}:${row.seriesId}`));
      const result = await authApi.pullLibrary(DEVICE_ID, force ? 0 : this.syncedAt);
      const cloudKeys = new Set(
        result.items.filter((row) => !row.deletedAt).map((row) => `${row.kind}:${row.seriesId}`),
      );
      const favorites = [...this.favorites];
      const history = [...this.history];
      for (const row of result.items) {
        const list = row.kind === 'favorite' ? favorites : history;
        const index = list.findIndex((item) => item.seriesId === row.seriesId);
        if (row.deletedAt) {
          if (index >= 0) list.splice(index, 1);
          continue;
        }
        const item = fromCloudPayload(row.payload, row.seriesId);
        if (!item) continue;
        if (index >= 0) list[index] = item;
        else list.unshift(item);
      }
      this.favorites = favorites.slice(0, FAVORITE_LIMIT);
      this.history = history.slice(0, HISTORY_LIMIT);
      this.syncedAt = result.serverTime;
      this.persist();
      if (force) {
        // Earlier logic uploaded only when the cloud was completely empty, so
        // local changes could never reach an account that already had items.
        const missing: LibrarySyncItem[] = [
          ...this.favorites
            .filter((item) => !cloudKeys.has(`favorite:${item.seriesId}`) && !flushedKeys.has(`favorite:${item.seriesId}`))
            .map((item) => ({ kind: 'favorite' as const, seriesId: item.seriesId, payload: toCloudPayload(item) })),
          ...this.history
            .filter((item) => !cloudKeys.has(`history:${item.seriesId}`) && !flushedKeys.has(`history:${item.seriesId}`))
            .map((item) => ({ kind: 'history' as const, seriesId: item.seriesId, payload: toCloudPayload(item) })),
        ];
        if (missing.length) {
          for (const item of missing) this.enqueueChange(item);
          const serverTime = await this.sendChanges(missing);
          if (serverTime !== null) {
            for (const item of missing) this.removePending(item);
            this.syncedAt = serverTime;
            this.persist();
          }
        }
      }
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
      this.favorites = this.favorites.slice(0, FAVORITE_LIMIT);
      this.persist();
      void this.pushChange('favorite', item);
      return true;
    },
    addHistory(input: LibraryInput): void {
      const existing = this.history.findIndex((item) => item.seriesId === input.seriesId);
      if (existing >= 0) this.history.splice(existing, 1);
      const item = { ...this.toItem(input), addedAt: Date.now() };
      this.history.unshift(item);
      this.history = this.history.slice(0, HISTORY_LIMIT);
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
