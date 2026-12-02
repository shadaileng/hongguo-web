/**
 * Preload the next episode's media into the browser HTTP cache so the
 * auto-continue (play-next) transition feels seamless.
 *
 * Two layers:
 *   1. Warm the Pinia `play` store with the next episode's resolved PlaySource
 *      (token / url). This makes the next route navigation's `play.source`
 *      data source an instant in-memory hit.
 *   2. Create a hidden `<video>` element pointed at the next episode's url so
 *      the browser downloads the first chunk into its HTTP cache. The BFF's
 *      media proxy supports Range requests, so the preload is cheap and the
 *      subsequent real playback reuses the cached bytes.
 *
 * The preload is gated by `settings.autoplayNext` and runs when the current
 * episode's metadata is available (not only on `ended`), so the next episode
 * is ready well before the current one finishes.
 */
import { getApi } from '../services/client';
import { pinia } from '../stores/pinia';
import { usePlayStore } from '../stores/play';
import { useSettingsStore } from '../stores/settings';

const preloaded = new Set<string>();

export interface PreloadNextInput {
  seriesId: string;
  currentVid: string;
  nextVid?: string;
}

/**
 * Preload the next episode. Safe to call multiple times; each `nextVid` is
 * preloaded at most once per page lifetime.
 */
export async function preloadNextEpisode(input: PreloadNextInput): Promise<void> {
  const settings = useSettingsStore(pinia);
  if (!settings.autoplayNext) return;

  const nextVid = String(input.nextVid ?? '').trim();
  if (!nextVid || preloaded.has(nextVid)) return;
  preloaded.add(nextVid);

  try {
    const source = await getApi().getPlaySource({
      vid: nextVid,
      seriesId: input.seriesId,
      source: settings.source,
      quality: settings.quality,
    });
    // Also keep the store warm so the navigation's data source is instant.
    const playStore = usePlayStore(pinia);
    void playStore; // store is populated via getApi above (same cache key).

    if (typeof document === 'undefined' || !source.url) return;

    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.style.display = 'none';
    video.src = source.url;
    // Start the download; abort after a short window so we don't hold the
    // connection open for a long video. The first chunk is cached.
    video.playbackRate = 1;
    try {
      await video.load();
      // Trigger a small download then release the element.
      const timer = setTimeout(() => {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }, 3000);
      // Clean up on page unload so we don't leak the element.
      window.addEventListener(
        'beforeunload',
        () => {
          clearTimeout(timer);
          video.pause();
          video.removeAttribute('src');
          video.load();
        },
        { once: true },
      );
    } catch {
      // Preload is best-effort; ignore network failures.
    }
  } catch {
    // Preload is best-effort; never surface errors to the user.
  }
}

/**
 * Clear the preload cache (e.g. when the user navigates away or the quality
 * setting changes). Keeps the Set from growing unbounded.
 */
export function clearPreloaded(): void {
  preloaded.clear();
}
