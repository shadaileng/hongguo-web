import { defineStore } from 'pinia';
import type { PlaySource, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export interface PlayEntry {
  source: PlaySource | null;
  loading: boolean;
  error: string | null;
}

export interface PlayResolveInput {
  seriesId?: string;
  vid: string;
  source?: SourceId;
  quality?: string;
  forceRefresh?: boolean;
}

export const usePlayStore = defineStore('play', {
  state: () => ({
    entries: {} as Record<string, PlayEntry>,
  }),
  actions: {
    async resolve(input: PlayResolveInput): Promise<PlaySource> {
      const vid = String(input.vid ?? '').trim();
      if (!vid) throw new Error('缺少分集视频 ID');
      const existing = this.entries[vid];
      if (existing?.source && !input.forceRefresh) return existing.source;

      this.entries[vid] = { source: existing?.source ?? null, loading: true, error: null };
      try {
        const source = await getApi().getPlaySource({
          vid,
          seriesId: input.seriesId,
          source: input.source,
          quality: input.quality,
          forceRefresh: input.forceRefresh,
        });
        this.entries[vid] = { source, loading: false, error: null };
        return source;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.entries[vid] = { source: null, loading: false, error: message };
        throw error;
      }
    },
    invalidate(vid?: string): void {
      if (vid) delete this.entries[vid];
      else this.entries = {};
    },
  },
});
