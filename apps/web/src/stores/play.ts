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

/** Cache key includes the source/quality so switching settings never shows an old rendition. */
export function playEntryKey(vid: string, source?: SourceId, quality?: string): string {
  return [vid, source ?? '', quality ?? ''].join('|');
}

function isFresh(source: PlaySource | null | undefined): source is PlaySource {
  return Boolean(source && (source.expiresAt === null || source.expiresAt > Date.now()));
}

export const usePlayStore = defineStore('play', {
  state: () => ({
    entries: {} as Record<string, PlayEntry>,
  }),
  actions: {
    async resolve(input: PlayResolveInput): Promise<PlaySource> {
      const vid = String(input.vid ?? '').trim();
      if (!vid) throw new Error('缺少分集视频 ID');
      const key = playEntryKey(vid, input.source, input.quality);
      const existing = this.entries[key];
      if (existing && isFresh(existing.source) && !input.forceRefresh) return existing.source;

      // Never keep the previous source visible while a new one is resolving.
      this.entries[key] = { source: null, loading: true, error: null };
      try {
        const source = await getApi().getPlaySource({
          vid,
          seriesId: input.seriesId,
          source: input.source,
          quality: input.quality,
          forceRefresh: input.forceRefresh,
        });
        this.entries[key] = { source, loading: false, error: null };
        return source;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.entries[key] = { source: null, loading: false, error: message };
        throw error;
      }
    },
    invalidate(vid?: string, source?: SourceId, quality?: string): void {
      if (vid) delete this.entries[playEntryKey(vid, source, quality)];
      else this.entries = {};
    },
  },
});
