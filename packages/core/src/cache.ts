import type { CachePort } from './ports.js';

interface Entry {
  value: unknown;
  expiresAt: number;
}

/** Small TTL cache with FIFO eviction. Safe for a single process/worker. */
export function createMemoryCache(now: () => number = Date.now, limit = 256): CachePort {
  const entries = new Map<string, Entry>();
  return {
    get<T = unknown>(key: string): T | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return undefined;
      }
      return entry.value as T;
    },
    set<T = unknown>(key: string, value: T, ttlMs: number): void {
      entries.delete(key);
      entries.set(key, { value, expiresAt: now() + Math.max(0, ttlMs) });
      while (entries.size > limit) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    delete(key: string): void {
      entries.delete(key);
    },
    clear(): void {
      entries.clear();
    },
  };
}
