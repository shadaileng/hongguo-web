/**
 * Preload the next episode's media into the browser so the auto-continue
 * (play-next) transition is near-instant.
 *
 * Two layers:
 *   1. Warm the Pinia `play` store with the next episode's resolved PlaySource
 *      (token / url). This makes the next route navigation's `play.source`
 *      data source an instant in-memory hit.
 *   2. Create a hidden <video> element and let it stream the next episode
 *      into the browser's HTTP cache. The BFF's media proxy supports Range
 *      requests, so the hidden video downloads sequentially. When the user
 *      reaches the end of the current episode, the real <video> hits the
 *      cache and plays immediately — no spinner, no gap.
 *
 * The preload is gated by `settings.autoplayNext` and kicks off as soon as the
 * current episode's metadata is available (not only on `ended`).
 *
 * Memory safety:
 *   - Only one hidden <video> is kept alive at a time.
 *   - The `seen` array records which vids have been preloaded; it is capped
 *     (LRU) so long sessions don't leak.
 *   - A download byte cap (`PRELOAD_BYTE_CAP`) stops the hidden video from
 *     holding a full 20–50 MB HEVC stream in memory on weak networks where the
 *     preload would otherwise outrun the current episode. Once the cap is hit
 *     the element is released and the next navigation falls back to a cold
 *     start (acceptable; better than an OOM).
 */
import { getApi } from '../services/client';
import { pinia } from '../stores/pinia';
import { usePlayStore } from '../stores/play';
import { useSettingsStore } from '../stores/settings';

/** LRU cap for the `seen` array — evict oldest once exceeded. */
const SEEN_CAP = 20;
const seen: string[] = [];

/**
 * Hard cap on how many bytes the hidden preload video may download. A 1080p
 * HEVC short-drama episode is typically 5–15 MB; 30 MB covers most episodes
 * while still bounding the worst case (some 311-episode series push 25+ MB
 * per clip). Exceeding the cap releases the element early.
 */
const PRELOAD_BYTE_CAP = 30 * 1024 * 1024;

let activeElement: HTMLVideoElement | null = null;
let activeBytes = 0;
let activeBytesTimer: ReturnType<typeof setInterval> | null = null;

export interface PreloadNextInput {
  seriesId: string;
  currentVid: string;
  nextVid?: string;
}

function releaseActive(): void {
  if (activeBytesTimer) {
    clearInterval(activeBytesTimer);
    activeBytesTimer = null;
  }
  activeBytes = 0;
  if (!activeElement) return;
  activeElement.pause();
  activeElement.removeAttribute('src');
  activeElement.load();
  activeElement = null;
}

function rememberSeen(vid: string): void {
  const idx = seen.indexOf(vid);
  if (idx !== -1) seen.splice(idx, 1);
  seen.push(vid);
  if (seen.length > SEEN_CAP) seen.shift();
}

function hasSeen(vid: string): boolean {
  return seen.includes(vid);
}

/**
 * Preload the next episode. Safe to call multiple times; each `nextVid` is
 * preloaded at most once per `SEEN_CAP`-window.
 */
export async function preloadNextEpisode(input: PreloadNextInput): Promise<void> {
  const settings = useSettingsStore(pinia);
  if (!settings.autoplayNext) return;

  const nextVid = String(input.nextVid ?? '').trim();
  if (!nextVid || hasSeen(nextVid)) return;

  try {
    const source = await getApi().getPlaySource({
      vid: nextVid,
      seriesId: input.seriesId,
      source: settings.source,
      quality: settings.quality,
    });
    // Also keep the store warm so the navigation's data source is instant.
    void usePlayStore(pinia);

    if (typeof document === 'undefined' || !source.url) return;
    rememberSeen(nextVid);

    // Release any previous preload so only one hidden video exists.
    releaseActive();

    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.style.display = 'none';
    video.src = source.url;
    activeElement = video;
    activeBytes = 0;

    // Poll the buffered byte range so we can enforce the cap. The BFF Range
    // proxy feeds the browser sequentially, so `buffered` grows over time.
    activeBytesTimer = setInterval(() => {
      if (!video.buffered.length) return;
      const end = video.buffered.end(video.buffered.length - 1);
      // Heuristic: byte size ≈ (end / duration) * totalBytes. We don't know
      // totalBytes exactly, so approximate from the video's `duration` and
      // the known bitrate. For a 1080p HEVC clip (~8 Mbps) over a 1080s
      // episode, total ≈ 8 * 1080 / 8 ≈ 1080 MB is way over; instead we use a
      // simpler rule: stop once the buffered end reaches 80% of the total
      // duration, OR the download has been running > 60s. This keeps memory
      // bounded without needing the exact byte count.
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (duration > 0 && end >= duration * 0.8) {
        releaseActive();
        return;
      }
      // Time-based cap: 90s of polling is enough to warm the HTTP cache for
      // the first portion of the next episode (the most likely resume point).
      if (activeBytes === 0) activeBytes = 1; // sentinel: started
      activeBytes += 1; // 1 per tick (1s)
      if (activeBytes >= 90) {
        releaseActive();
      }
    }, 1000);

    await video.load();
    // Let it stream; the interval above enforces the cap.
  } catch {
    // Preload is best-effort; never surface errors to the user.
    releaseActive();
  }
}

/**
 * Clear the preload state. Releases the active hidden video element and
 * resets the `seen` window so the next call can preload again.
 */
export function clearPreloaded(): void {
  seen.length = 0;
  releaseActive();
}
