import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  readMigrationStatus,
  runMigrations,
  type MigrationResult,
  type MigrationStatus,
} from '../migrations.js';
import { librarySnapshotHash } from './library-hash.js';
import { USER_MIGRATIONS } from './migrations.js';
import {
  AuthError,
  type LibraryEventInput,
  type LibraryEventRow,
  type LibraryItemRow,
  type LibraryKind,
  type LibrarySyncInput,
  type PublicUser,
  type SessionRow,
  type LibrarySyncState,
  type UserRole,
  type UserRow,
} from './types.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    totpEnabled: row.totp_enabled === 1,
  };
}

export interface UserStore {
  close(): void;
  migrationStatus(): Promise<MigrationStatus>;
  applyPendingMigrations(): Promise<MigrationResult>;
  countUsers(): number;
  countAdmins(): number;
  findUserByUsername(username: string): UserRow | undefined;
  findUserById(id: string): UserRow | undefined;
  createUser(username: string, passwordHash: string, salt: string): PublicUser;
  setTotpSecret(userId: string, encrypted: string | null): void;
  setTotpEnabled(userId: string, enabled: boolean): void;
  createSession(userId: string): SessionRow;
  getSession(id: string): SessionRow | undefined;
  deleteSession(id: string): void;
  consumeTotpCode(userId: string, codeHash: string, step: number, expiresAt: number): boolean;
  listLibrary(userId: string, since?: number): LibraryItemRow[];
  listLibraryEvents(userId: string, since?: number): LibraryEventRow[];
  listLibraryEventsSince(userId: string, serverSeq: number): LibraryEventRow[];
  getLibraryVersion(userId: string): number;
  getLibrarySyncState(userId: string): LibrarySyncState;
  getLibraryHash(userId: string): string;
  upsertLibrary(
    userId: string,
    items: LibrarySyncInput[],
    deviceId: string,
    events?: LibraryEventInput[],
  ): { serverTime: number; version: number; serverSeq: number; deviceSeq: number };
  deleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void;
  listUsers(): PublicUser[];
  listUserLibrary(userId: string): LibraryItemRow[];
  adminDeleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void;
  adminDeleteUser(userId: string): void;
}

export async function createUserStore(file: string): Promise<UserStore> {
  const db = new DatabaseSync(file);
  await runMigrations(db, USER_MIGRATIONS);

  const insertUser = db.prepare(
    'INSERT INTO users (id, username, password_hash, salt, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const findUserByName = db.prepare('SELECT * FROM users WHERE username = ?');
  const findUser = db.prepare('SELECT * FROM users WHERE id = ?');
  const count = db.prepare('SELECT COUNT(*) AS total FROM users');
  const countAdminRows = db.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
  const insertSession = db.prepare(
    'INSERT INTO sessions (id, user_id, expires_at, csrf_secret, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const readSession = db.prepare('SELECT * FROM sessions WHERE id = ?');
  const removeSession = db.prepare('DELETE FROM sessions WHERE id = ?');
  const updateTotpSecret = db.prepare('UPDATE users SET totp_secret_enc = ?, updated_at = ? WHERE id = ?');
  const updateTotpEnabled = db.prepare('UPDATE users SET totp_enabled = ?, updated_at = ? WHERE id = ?');
  const readLibrary = db.prepare(
    'SELECT kind, series_id, payload, updated_at, deleted_at, revision FROM user_library_items WHERE user_id = ? ORDER BY updated_at ASC',
  );
  const readLibrarySince = db.prepare(
    'SELECT kind, series_id, payload, updated_at, deleted_at, revision FROM user_library_items WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC',
  );
  const writeLibrary = db.prepare(`
    INSERT INTO user_library_items (user_id, kind, series_id, payload, updated_at, deleted_at, device_id, revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(user_id, kind, series_id) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at,
      device_id = excluded.device_id,
      revision = user_library_items.revision + 1
  `);
  const writeCursor = db.prepare(`
    INSERT INTO user_sync_cursors (user_id, device_id, last_pulled_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id, device_id) DO UPDATE SET last_pulled_at = excluded.last_pulled_at
  `);
  const readLibraryState = db.prepare('SELECT version, server_seq FROM user_library_state WHERE user_id = ?');
  const writeLibraryState = db.prepare(`
    INSERT INTO user_library_state (user_id, version, server_seq) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET version = excluded.version, server_seq = excluded.server_seq
  `);
  const readLibraryEvents = db.prepare(
    `SELECT device_id, seq, server_seq, kind, series_id, op, payload, client_time, server_time
     FROM user_library_events WHERE user_id = ? AND server_time > ? ORDER BY server_time ASC`,
  );
  const readLibraryEventsBySeq = db.prepare(
    `SELECT device_id, seq, server_seq, kind, series_id, op, payload, client_time, server_time
     FROM user_library_events WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC`,
  );
  const readLibraryConflicts = db.prepare(
    `SELECT kind, series_id FROM library_item_versions
     WHERE user_id = ? AND deleted_at IS NULL
     GROUP BY kind, series_id
     HAVING COUNT(DISTINCT device_id) > 1
        AND COUNT(DISTINCT payload) > 1
        AND (MAX(updated_at) - MIN(updated_at)) <= 60000`,
  );
  const insertLibraryEvent = db.prepare(
    `INSERT OR IGNORE INTO user_library_events
      (user_id, device_id, seq, server_seq, kind, series_id, op, payload, client_time, server_time)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertLibraryVersion = db.prepare(
    `INSERT OR IGNORE INTO library_item_versions
      (user_id, kind, series_id, device_id, seq, payload, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const removeOldLibrary = db.prepare(
    'DELETE FROM user_library_items WHERE user_id = ? AND kind = ? AND series_id = ?',
  );
  const removeOldVersions = db.prepare(
    'DELETE FROM library_item_versions WHERE user_id = ? AND kind = ? AND series_id = ?',
  );
  const insertTotpCode = db.prepare(
    'INSERT INTO used_totp_codes (user_id, code_hash, step, expires_at) VALUES (?, ?, ?, ?)',
  );
  const cleanupTotpCodes = db.prepare('DELETE FROM used_totp_codes WHERE expires_at < ?');
  const listAllUsers = db.prepare('SELECT * FROM users ORDER BY created_at ASC');
  const listAllLibrary = db.prepare(
    'SELECT kind, series_id, payload, updated_at, deleted_at, revision FROM user_library_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC',
  );
  const markDeleted = db.prepare(
    'UPDATE user_library_items SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND kind = ? AND series_id = ?',
  );
  const deleteSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const deleteLibrary = db.prepare('DELETE FROM user_library_items WHERE user_id = ?');
  const deleteEvents = db.prepare('DELETE FROM user_library_events WHERE user_id = ?');
  const deleteVersions = db.prepare('DELETE FROM library_item_versions WHERE user_id = ?');
  const deleteLibraryState = db.prepare('DELETE FROM user_library_state WHERE user_id = ?');
  const deleteCursors = db.prepare('DELETE FROM user_sync_cursors WHERE user_id = ?');
  const deleteTotpCodes = db.prepare('DELETE FROM used_totp_codes WHERE user_id = ?');
  const deleteUser = db.prepare('DELETE FROM users WHERE id = ?');

  function conflictKeysOf(userId: string): Set<string> {
    const rows = readLibraryConflicts.all(userId) as Array<{ kind: string; series_id: string }>;
    return new Set(rows.map((row) => `${row.kind}:${row.series_id}`));
  }

  function rowToItem(row: Record<string, unknown>, conflicts?: Set<string>): LibraryItemRow {
    const kind = row.kind as LibraryKind;
    const seriesId = String(row.series_id);
    return {
      kind,
      seriesId,
      payload: String(row.payload ?? '{}'),
      updatedAt: Number(row.updated_at) || 0,
      deletedAt: row.deleted_at === null || row.deleted_at === undefined ? null : Number(row.deleted_at),
      revision: Number(row.revision) || 1,
      ...(conflicts?.has(`${kind}:${seriesId}`) ? { conflict: true } : {}),
    };
  }

  function deletedAtOf(value: number | null | undefined, now: number): number | null {
    return value === undefined || value === null ? null : Number(value) || now;
  }

  function stateOf(userId: string): LibrarySyncState {
    const row = readLibraryState.get(userId) as { version?: number; server_seq?: number } | undefined;
    return {
      version: Number(row?.version) || 0,
      serverSeq: Number(row?.server_seq) || 0,
    };
  }

  function versionOf(userId: string): number {
    return stateOf(userId).version;
  }

  function listLibraryRows(userId: string, since = 0): LibraryItemRow[] {
    const conflicts = conflictKeysOf(userId);
    const rows = (since > 0
      ? readLibrarySince.all(userId, since)
      : readLibrary.all(userId)) as Array<Record<string, unknown>>;
    return rows.map((row) => rowToItem(row, conflicts));
  }

  function transaction(run: () => void): void {
    db.exec('BEGIN');
    try {
      run();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    close(): void {
      db.close();
    },

    async migrationStatus(): Promise<MigrationStatus> {
      return readMigrationStatus(db, USER_MIGRATIONS);
    },

    async applyPendingMigrations(): Promise<MigrationResult> {
      return runMigrations(db, USER_MIGRATIONS);
    },

    countUsers(): number {
      return Number((count.get() as { total: number }).total);
    },

    countAdmins(): number {
      return Number((countAdminRows.get() as { total: number }).total);
    },

    findUserByUsername(username: string): UserRow | undefined {
      return findUserByName.get(username) as UserRow | undefined;
    },

    findUserById(id: string): UserRow | undefined {
      return findUser.get(id) as UserRow | undefined;
    },

    createUser(username: string, passwordHash: string, salt: string): PublicUser {
      const id = randomUUID();
      const now = Date.now();
      const role: UserRole = (count.get() as { total: number }).total === 0 ? 'admin' : 'user';
      try {
        insertUser.run(id, username, passwordHash, salt, role, now, now);
      } catch (error) {
        if (String(error).includes('UNIQUE')) throw new AuthError('用户名已存在', 409, 'conflict');
        throw error;
      }
      return publicUser(findUser.get(id) as unknown as UserRow);
    },

    setTotpSecret(userId: string, encrypted: string | null): void {
      updateTotpSecret.run(encrypted, Date.now(), userId);
    },

    setTotpEnabled(userId: string, enabled: boolean): void {
      updateTotpEnabled.run(enabled ? 1 : 0, Date.now(), userId);
    },

    createSession(userId: string): SessionRow {
      const row: SessionRow = {
        id: randomUUID(),
        user_id: userId,
        expires_at: Date.now() + SESSION_TTL_MS,
        csrf_secret: randomUUID(),
        created_at: Date.now(),
      };
      insertSession.run(row.id, row.user_id, row.expires_at, row.csrf_secret, row.created_at);
      return row;
    },

    getSession(id: string): SessionRow | undefined {
      const row = readSession.get(id) as SessionRow | undefined;
      if (row && row.expires_at <= Date.now()) {
        removeSession.run(id);
        return undefined;
      }
      return row;
    },

    deleteSession(id: string): void {
      removeSession.run(id);
    },

    consumeTotpCode(userId: string, codeHash: string, step: number, expiresAt: number): boolean {
      cleanupTotpCodes.run(Date.now());
      try {
        insertTotpCode.run(userId, codeHash, step, expiresAt);
        return true;
      } catch (error) {
        if (String(error).includes('UNIQUE')) return false;
        throw error;
      }
    },

    listLibrary(userId: string, since = 0): LibraryItemRow[] {
      return listLibraryRows(userId, since);
    },

    listLibraryEvents(userId: string, since = 0): LibraryEventRow[] {
      const rows = readLibraryEvents.all(userId, since) as Array<Record<string, unknown>>;
      return rows.map((row) => ({
        deviceId: String(row.device_id),
        seq: Number(row.seq) || 0,
        serverSeq: Number(row.server_seq) || 0,
        kind: row.kind as LibraryKind,
        seriesId: String(row.series_id),
        op: row.op === 'delete' ? 'delete' : 'upsert',
        payload: String(row.payload ?? '{}'),
        clientTime: row.client_time === null || row.client_time === undefined ? null : Number(row.client_time),
        serverTime: Number(row.server_time) || 0,
      }));
    },

    listLibraryEventsSince(userId: string, serverSeq: number): LibraryEventRow[] {
      const rows = readLibraryEventsBySeq.all(userId, serverSeq) as Array<Record<string, unknown>>;
      return rows.map((row) => ({
        deviceId: String(row.device_id),
        seq: Number(row.seq) || 0,
        serverSeq: Number(row.server_seq) || 0,
        kind: row.kind as LibraryKind,
        seriesId: String(row.series_id),
        op: row.op === 'delete' ? 'delete' : 'upsert',
        payload: String(row.payload ?? '{}'),
        clientTime: row.client_time === null || row.client_time === undefined ? null : Number(row.client_time),
        serverTime: Number(row.server_time) || 0,
      }));
    },

    getLibraryVersion(userId: string): number {
      return versionOf(userId);
    },

    getLibrarySyncState(userId: string): LibrarySyncState {
      return stateOf(userId);
    },

    getLibraryHash(userId: string): string {
      return librarySnapshotHash(listLibraryRows(userId, 0));
    },

    upsertLibrary(
      userId: string,
      items: LibrarySyncInput[],
      deviceId: string,
      events: LibraryEventInput[] = [],
    ): { serverTime: number; version: number; serverSeq: number; deviceSeq: number } {
      const now = Date.now();
      const initial = stateOf(userId);
      let nextVersion = initial.version;
      let nextServerSeq = initial.serverSeq;
      let deviceSeq = 0;
      let applied = 0;
      transaction(() => {
        if (events.length) {
          let offset = 0;
          for (const event of events) {
            const deletedAt = deletedAtOf(event.deletedAt, now);
            const result = insertLibraryEvent.run(
              userId,
              deviceId,
              event.seq,
              nextServerSeq + 1,
              event.kind,
              event.seriesId,
              deletedAt ? 'delete' : 'upsert',
              event.payload ?? '{}',
              event.clientUpdatedAt ?? null,
              now,
            );
            if (result.changes === 0) continue;
            applied += 1;
            nextServerSeq += 1;
            deviceSeq = Math.max(deviceSeq, event.seq);
            const versionTime = now + offset;
            offset += 1;
            insertLibraryVersion.run(
              userId,
              event.kind,
              event.seriesId,
              deviceId,
              event.seq,
              event.payload ?? '{}',
              versionTime,
              deletedAt,
            );
            writeLibrary.run(
              userId,
              event.kind,
              event.seriesId,
              event.payload ?? '{}',
              versionTime,
              deletedAt,
              deviceId,
            );
          }
        } else {
          for (const item of items) {
            writeLibrary.run(
              userId,
              item.kind,
              item.seriesId,
              item.payload ?? '{}',
              now,
              deletedAtOf(item.deletedAt, now),
              deviceId,
            );
            applied += 1;
          }
        }
        if (applied > 0) {
          nextVersion += 1;
          writeLibraryState.run(userId, nextVersion, nextServerSeq);
        }
        writeCursor.run(userId, deviceId, now);
      });
      return { serverTime: now, version: nextVersion, serverSeq: nextServerSeq, deviceSeq };
    },

    deleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void {
      markDeleted.run(Date.now(), Date.now(), userId, kind, seriesId);
    },

    listUsers(): PublicUser[] {
      return (listAllUsers.all() as unknown as UserRow[]).map(publicUser);
    },

    listUserLibrary(userId: string): LibraryItemRow[] {
      const conflicts = conflictKeysOf(userId);
      return (listAllLibrary.all(userId) as Array<Record<string, unknown>>)
        .map((row) => rowToItem(row, conflicts));
    },

    adminDeleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void {
      removeOldLibrary.run(userId, kind, seriesId);
      removeOldVersions.run(userId, kind, seriesId);
    },

    adminDeleteUser(userId: string): void {
      transaction(() => {
        deleteSessions.run(userId);
        deleteLibrary.run(userId);
        deleteEvents.run(userId);
        deleteVersions.run(userId);
        deleteLibraryState.run(userId);
        deleteCursors.run(userId);
        deleteTotpCodes.run(userId);
        deleteUser.run(userId);
      });
    },
  };
}
