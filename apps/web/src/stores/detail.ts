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

/** Never let a degraded guest list replace a cached fuller one. Exported for
 *  unit testing the 5-episode fallback path. */
export function reconcileDetail(
  fetched: DramaDetail,
  previous: DramaDetail | null | undefined,
): { detail: DramaDetail; keptFullList: boolean } {
  if (
    previous &&
    previous.seriesId === fetched.seriesId &&
    previous.episodes.length > fetched.episodes.length
  ) {
    return {
      detail: {
        ...previous,
        episodeListFallback:
          fetched.episodeListFallback ?? '官方全集列表暂不可用，当前仅显示公开可见集数',
      },
      keptFullList: true,
    };
  }
  return { detail: fetched, keptFullList: false };
}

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
          const fetched = await getApi().getDetail(sid, { source, forceRefresh });
          const { detail, keptFullList } = reconcileDetail(fetched, existing?.detail);
          this.entries[cacheKey] = {
            detail,
            loading: false,
            error: null,
            // Keep the old timestamp so a later activation retries the full list.
            loadedAt: keptFullList ? (existing?.loadedAt ?? 0) : Date.now(),
          };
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
    /** Cached detail for this session, even when its TTL has expired. */
    peek(seriesId: string, source: SourceId = 'hongguo'): DramaDetail | null {
      const key = `${source}:${String(seriesId ?? '').trim()}`;
      return this.entries[key]?.detail ?? null;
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
