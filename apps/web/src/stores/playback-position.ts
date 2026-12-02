import { defineStore } from 'pinia';

/**
 * Per-episode playback position, keyed by `vid`.
 * A `vid` is the upstream token ID for an episode (19-digit string), so it is
 * globally unique across series — the same vid always points to the same
 * episode content, which is what we want to remember.
 *
 * The map is capped at 50 entries; the oldest entry is evicted first when
 * the cap is exceeded. Each entry records the last position the user was at
 * when they left the episode, so re-entering the same episode resumes from
 * that point.
 */
export interface PlaybackPosition {
  vid: string;
  /** Position in seconds the user last left the episode at. */
  time: number;
  /** Duration of the episode in seconds (0 if unknown). */
  duration: number;
  /** Timestamp (ms since epoch) when the position was last saved. */
  savedAt: number;
}

const STORAGE_KEY = 'hongguo.playback-position.v1';
const MAX_ENTRIES = 50;

type Entry = PlaybackPosition;

function load(): Entry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    // Keep only well-formed entries.
    return parsed.filter(
      (item): item is Entry =>
        item !== null &&
        typeof item === 'object' &&
        typeof (item as Entry).vid === 'string' &&
        typeof (item as Entry).time === 'number' &&
        typeof (item as Entry).savedAt === 'number',
    );
  } catch {
    return [];
  }
}

function persist(entries: Entry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* storage may be unavailable */
  }
}

export const usePlaybackPositionStore = defineStore('playbackPosition', {
  state: (): { entries: Record<string, Entry> } => {
    const map: Record<string, Entry> = {};
    for (const entry of load()) map[entry.vid] = entry;
    return { entries: map };
  },
  getters: {
    /** All entries sorted by savedAt ascending (oldest first) for eviction. */
    byRecency(state): Entry[] {
      return Object.values(state.entries).sort((a, b) => a.savedAt - b.savedAt);
    },
  },
  actions: {
    /**
     * Save a playback position. If the entry would push the store over the
     * cap, the oldest entry is evicted first.
     */
    save(vid: string, time: number, duration: number): void {
      const trimmedVid = String(vid ?? '').trim();
      if (!trimmedVid || !Number.isFinite(time) || time < 0) return;
      // Don't bother saving if we're at the very end (within 5s of duration).
      if (Number.isFinite(duration) && duration > 0 && time >= duration - 5) return;
      const entry: Entry = { vid: trimmedVid, time, duration, savedAt: Date.now() };
      this.entries[trimmedVid] = entry;
      // Evict oldest entries if we exceed the cap.
      const all = this.byRecency;
      if (all.length > MAX_ENTRIES) {
        for (const old of all.slice(0, all.length - MAX_ENTRIES)) {
          delete this.entries[old.vid];
        }
      }
      persist(Object.values(this.entries));
    },
    /**
     * Get a saved position for a vid, or null if none.
     * The position is only useful if it's within the first ~90% of the
     * episode (otherwise the user was near the end and should start over).
     */
    get(vid: string): Entry | null {
      const trimmed = String(vid ?? '').trim();
      if (!trimmed) return null;
      const entry = this.entries[trimmed];
      if (!entry) return null;
      // If the entry's duration is known and the saved time is past 90%,
      // treat it as "finished" and don't resume.
      if (Number.isFinite(entry.duration) && entry.duration > 0 && entry.time >= entry.duration * 0.9) {
        return null;
      }
      // Ignore entries older than 30 days.
      if (Date.now() - entry.savedAt > 30 * 24 * 3600 * 1000) return null;
      return entry;
    },
    /** Remove a single entry (e.g. when a new upload replaces the old). */
    clear(vid: string): void {
      const trimmed = String(vid ?? '').trim();
      if (!trimmed) return;
      delete this.entries[trimmed];
      persist(Object.values(this.entries));
    },
    /** Remove all entries. */
    clearAll(): void {
      this.entries = {};
      persist([]);
    },
  },
});
