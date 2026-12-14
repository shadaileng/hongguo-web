import type { Migration } from '../migrations.js';

export const USER_MIGRATIONS: Migration[] = [
  {
    id: '001_create_user_tables',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        totp_secret_enc TEXT,
        totp_enabled INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL DEFAULT 'user',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        csrf_secret TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_library_items (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        series_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL,
        PRIMARY KEY (user_id, kind, series_id)
      );
      CREATE TABLE IF NOT EXISTS user_sync_cursors (
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        last_pulled_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS used_totp_codes (
        user_id TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        step INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, code_hash, step)
      );
    `,
  },
  {
    id: '002_create_user_indexes',
    sql: `
      CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS library_sync_idx ON user_library_items(user_id, updated_at);
    `,
  },
  {
    id: '003_library_events_and_versions',
    sql: `
      CREATE TABLE IF NOT EXISTS user_library_events (
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        series_id TEXT NOT NULL,
        op TEXT NOT NULL,
        payload TEXT NOT NULL,
        client_time INTEGER,
        server_time INTEGER NOT NULL,
        PRIMARY KEY (user_id, device_id, seq)
      );
      CREATE TABLE IF NOT EXISTS library_item_versions (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        series_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        PRIMARY KEY (user_id, kind, series_id, device_id, seq)
      );
      CREATE INDEX IF NOT EXISTS library_events_sync_idx ON user_library_events(user_id, server_time);
      CREATE INDEX IF NOT EXISTS library_versions_item_idx ON library_item_versions(user_id, kind, series_id, updated_at);
    `,
  },
  {
    id: '004_library_versions',
    sql: `
      CREATE TABLE IF NOT EXISTS user_library_state (
        user_id TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 0
      );
      ALTER TABLE user_library_items ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    id: '005_library_sync_seq',
    sql: `
      ALTER TABLE user_library_state ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE user_library_events ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS library_events_server_seq_idx ON user_library_events(user_id, server_seq);
    `,
  },
];
