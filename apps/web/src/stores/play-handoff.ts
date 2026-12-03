import { defineStore } from 'pinia';
import type { DramaDetail, SourceId } from '@hongguo/core';

/** Static play-page data carried over from the detail page (no network re-fetch). */
export interface PlayHandoffPayload {
  detail: DramaDetail;
  episode: {
    index: number;
    title: string;
    total: number;
    webAvailable: boolean | null;
  };
  next: { vid: string; index: number } | null;
}

interface PlayHandoffEntry extends PlayHandoffPayload {
  savedAt: number;
}

/** Hand-offs are short-lived: a stale snapshot must never prefill the play page. */
const TTL_MS = 60_000;

function keyOf(source: SourceId | string, seriesId: string, vid: string): string {
  return `${source}:${seriesId}:${vid}`;
}

/**
 * In-memory, single-consumption bridge from the detail page to the play page.
 * Large objects (full episode list) are deliberately kept out of the URL.
 */
export const usePlayHandoffStore = defineStore('play-handoff', {
  state: () => ({
    entries: {} as Record<string, PlayHandoffEntry>,
  }),
  actions: {
    put(
      source: SourceId | string,
      seriesId: string,
      vid: string,
      payload: PlayHandoffPayload,
    ): void {
      const now = Date.now();
      for (const [key, entry] of Object.entries(this.entries)) {
        if (now - entry.savedAt > TTL_MS) delete this.entries[key];
      }
      this.entries[keyOf(source, seriesId, vid)] = { ...payload, savedAt: now };
    },
    /** Consume the snapshot. A mismatched key or expired entry yields nothing. */
    take(source: SourceId | string, seriesId: string, vid: string): PlayHandoffPayload | null {
      const key = keyOf(source, seriesId, vid);
      const entry = this.entries[key];
      delete this.entries[key];
      if (!entry || Date.now() - entry.savedAt > TTL_MS) return null;
      return {
        detail: entry.detail,
        episode: entry.episode,
        next: entry.next,
      };
    },
    clear(): void {
      this.entries = {};
    },
  },
});
