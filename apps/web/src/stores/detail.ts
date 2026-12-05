import { defineStore } from 'pinia';
import type { DramaDetail, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { isFreshEntry } from './cache-freshness';

export interface DetailEntry {
  detail: DramaDetail | null;
  loading: boolean;
  error: string | null;
  loadedAt: number;
}

const inflight = new Map<string, Promise<DramaDetail>>();

export const useDetailStore = defineStore('detail', {
  state: () => ({
    entries: {} as Record<string, DetailEntry>,
  }),
  actions: {
    async load(seriesId: string, source: SourceId = 'hongguo', forceRefresh = false): Promise<DramaDetail> {
      const sid = String(seriesId ?? '').trim();
      if (!sid) throw new Error('缺少剧集 ID');
      const cacheKey = `${source}:${sid}`;
      const existing = this.entries[cacheKey];
      if (existing?.detail && isFreshEntry(existing, forceRefresh)) return existing.detail;

      // A pending task was already started after a miss or a hard refresh;
      // sharing it prevents the parallel detail/episode sources from refetching.
      const pending = inflight.get(cacheKey);
      if (pending) return pending;

      const task = (async (): Promise<DramaDetail> => {
        this.entries[cacheKey] = {
          detail: existing?.detail ?? null,
          loading: true,
          error: null,
          loadedAt: existing?.loadedAt ?? 0,
        };
        try {
          const detail = await getApi().getDetail(sid, { source, forceRefresh });
          this.entries[cacheKey] = { detail, loading: false, error: null, loadedAt: Date.now() };
          return detail;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.entries[cacheKey] = {
            detail: existing?.detail ?? null,
            loading: false,
            error: message,
            loadedAt: existing?.loadedAt ?? 0,
          };
          throw error;
        }
      })();

      inflight.set(cacheKey, task);
      try {
        return await task;
      } finally {
        inflight.delete(cacheKey);
      }
    },
    invalidate(seriesId?: string): void {
      if (!seriesId) {
        this.entries = {};
        return;
      }
      // Cache keys are `${source}:${seriesId}`; delete across every source.
      const sid = String(seriesId);
      for (const key of Object.keys(this.entries)) {
        if (key === sid || key.endsWith(`:${sid}`)) delete this.entries[key];
      }
    },
  },
});
