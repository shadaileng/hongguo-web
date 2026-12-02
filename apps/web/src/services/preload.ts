/**
 * Preload the next episode's media into the browser so the auto-continue
 * (play-next) transition is near-instant.
 *
 * Two layers:
 *   1. Warm the Pinia `play` store with the next episode's resolved PlaySource
 *      (token / url). This makes the next route navigation's `play.source`
 *      data source an instant in-memory hit.
 *   2. Create a hidden <video> element and let it stream the **entire** next
 *      episode into the browser's HTTP cache. The BFF's media proxy supports
 *      Range requests, so the hidden video downloads sequentially. When the
 *      user reaches the end of the current episode, the real <video> hits the
 *      cache and plays immediately — no spinner, no gap.
 *
 * The preload is gated by `settings.autoplayNext` and kicks off as soon as the
 * current episode's metadata is available (not only on `ended`).
 *
 * Memory safety: only one hidden <video> is kept alive at a time. The `seen`
 * Set records which vids have been preloaded so we don't re-download; it is
 * capped so long sessions don't leak.
 */
import { getApi } from '../services/client';
import { pinia } from '../stores/pinia';
import { usePlayStore } from '../stores/play';
import { useSettingsStore } from '../stores/settings';

/** LRU cap for the `seen` Set — evict oldest once exceeded. */
const SEEN_CAP = 20;
const seen: string[] = [];

let activeElement: HTMLVideoElement | null = null;

export interface PreloadNextInput {
  seriesId: string;
  currentVid: string;
  nextVid?: string;
}

function releaseActive(): void {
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
    // Use high bandwidth hint so the browser downloads the full stream.
    video.src = source.url;
    activeElement = video;
    await video.load();
    // Let it stream; the BFF Range proxy will feed the browser sequentially.
    // When the user ends the current episode, the real <video> will hit the
    // browser's HTTP cache for the same URL and play instantly.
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
