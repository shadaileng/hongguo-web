import { defineStore } from 'pinia';
import type { PlaySource, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { isFreshEntry } from './cache-freshness';

export interface PlayEntry {
  source: PlaySource | null;
  loading: boolean;
  error: string | null;
  loadedAt: number;
  /** True when a failed refresh left the previous (still valid) source in place. */
  stale: boolean;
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

function isSourceAlive(source: PlaySource | null | undefined): source is PlaySource {
  return Boolean(source && (source.expiresAt === null || source.expiresAt > Date.now()));
}

/** Cache entry after a failed refresh. A still-valid proxy token is kept so
 *  an in-progress playback is not torn down; loadedAt stays old so the next
 *  activation retries. Exported for unit testing. */
export function failedRefreshEntry(existing: PlayEntry | undefined, error: unknown): PlayEntry {
  const message = error instanceof Error ? error.message : String(error);
  const previous = isSourceAlive(existing?.source) ? existing!.source! : null;
  return previous
    ? { source: previous, loading: false, error: message, loadedAt: existing?.loadedAt ?? 0, stale: true }
    : { source: null, loading: false, error: message, loadedAt: 0, stale: false };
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
      if (
        existing &&
        isSourceAlive(existing.source) &&
        isFreshEntry(existing, input.forceRefresh)
      ) {
        return existing.source;
      }

      // Same-key refresh: keep a still-valid source on screen so playback is
      // not torn down when every upstream channel fails. A different key
      // (quality/source switch) starts clean and never shows the old rendition.
      const previous = isSourceAlive(existing?.source) ? existing!.source! : null;
      this.entries[key] = {
        source: previous,
        loading: true,
        error: null,
        loadedAt: existing?.loadedAt ?? 0,
        stale: false,
      };
      try {
        const source = await getApi().getPlaySource({
          vid,
          seriesId: input.seriesId,
          source: input.source,
          quality: input.quality,
          forceRefresh: input.forceRefresh,
        });
        const stale = source.stale === true;
        this.entries[key] = {
          source,
          loading: false,
          error: null,
          loadedAt: stale ? (existing?.loadedAt ?? 0) : Date.now(),
          stale,
        };
        return source;
      } catch (error) {
        const entry = failedRefreshEntry(existing, error);
        this.entries[key] = entry;
        if (!entry.source) throw error;
        return entry.source;
      }
    },
    invalidate(vid?: string, source?: SourceId, quality?: string): void {
      if (vid) delete this.entries[playEntryKey(vid, source, quality)];
      else this.entries = {};
    },
  },
});
