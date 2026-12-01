import { DatabaseSync } from 'node:sqlite';
import type { CachePort } from './ports.js';

export interface SqliteCachePort extends CachePort {
  /** Close the underlying database handle (e.g. on graceful shutdown). */
  close(): void;
}

/**
 * Process-external TTL cache backed by Node's built-in SQLite driver.
 * Uses the same CachePort contract as the in-memory cache, so the BFF can
 * switch without touching the service layer.
 */
export function createSqliteCache(file: string, now: () => number = Date.now): SqliteCachePort {
  const db = new DatabaseSync(file);
  db.exec(
    'CREATE TABLE IF NOT EXISTS hongguo_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  );
  const read = db.prepare('SELECT value, expires_at FROM hongguo_cache WHERE key = ?');
  const write = db.prepare(
    'INSERT INTO hongguo_cache (key, value, expires_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at',
  );
  const remove = db.prepare('DELETE FROM hongguo_cache WHERE key = ?');
  const clearAll = db.prepare('DELETE FROM hongguo_cache');

  return {
    get<T = unknown>(key: string): T | undefined {
      const row = read.get(key) as { value: string; expires_at: number } | undefined;
      if (!row) return undefined;
      if (row.expires_at <= now()) {
        remove.run(key);
        return undefined;
      }
      try {
        return JSON.parse(row.value) as T;
      } catch {
        remove.run(key);
        return undefined;
      }
    },
    set<T = unknown>(key: string, value: T, ttlMs: number): void {
      write.run(key, JSON.stringify(value), now() + Math.max(0, ttlMs));
    },
    delete(key: string): void {
      remove.run(key);
    },
    clear(): void {
      clearAll.run();
    },
    close(): void {
      db.close();
    },
  };
}
