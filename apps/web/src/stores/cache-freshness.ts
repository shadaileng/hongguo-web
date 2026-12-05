/**
 * Front-end cache freshness shared by the data stores.
 *
 * KeepAlive pages are revalidated on every activation. A store entry is only
 * reused when it is younger than this TTL; the value matches the BFF's
 * `Cache-Control: max-age=30` so a refresh cannot serve a response older than
 * the HTTP cache window. Explicit refresh (`forceRefresh`) always bypasses it.
 */
export const DATA_TTL_MS = 30_000;

/**
 * Type guard so stores can keep old content on screen while a stale entry is
 * being replaced, but never reuse an entry after the TTL or on hard refresh.
 */
export function isFreshEntry<T extends { loadedAt?: number }>(
  entry: T | null | undefined,
  forceRefresh = false,
  now: number = Date.now(),
  ttlMs = DATA_TTL_MS,
): entry is T {
  if (!entry || forceRefresh) return false;
  const loadedAt = entry.loadedAt;
  if (typeof loadedAt !== 'number' || !Number.isFinite(loadedAt)) return false;
  const age = now - loadedAt;
  return age >= 0 && age < ttlMs;
}
