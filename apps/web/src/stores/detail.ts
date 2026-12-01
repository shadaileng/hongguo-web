import { defineStore } from 'pinia';
import type { DramaDetail, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export interface DetailEntry {
  detail: DramaDetail | null;
  loading: boolean;
  error: string | null;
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
      if (existing?.detail && !forceRefresh) return existing.detail;

      const pending = inflight.get(cacheKey);
      if (pending && !forceRefresh) return pending;

      const task = (async (): Promise<DramaDetail> => {
        this.entries[cacheKey] = { detail: existing?.detail ?? null, loading: true, error: null };
        try {
          const detail = await getApi().getDetail(sid, { source, forceRefresh });
          this.entries[cacheKey] = { detail, loading: false, error: null };
          return detail;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.entries[cacheKey] = { detail: null, loading: false, error: message };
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
      if (seriesId) delete this.entries[seriesId];
      else this.entries = {};
    },
  },
});
