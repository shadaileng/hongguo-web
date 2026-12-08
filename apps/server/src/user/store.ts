import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  readMigrationStatus,
  runMigrations,
  type MigrationResult,
  type MigrationStatus,
} from '../migrations.js';
import { USER_MIGRATIONS } from './migrations.js';
import {
  AuthError,
  type LibraryItemRow,
  type LibraryKind,
  type LibrarySyncInput,
  type PublicUser,
  type SessionRow,
  type UserRole,
  type UserRow,
} from './types.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FAVORITE_LIMIT = 100;
const HISTORY_LIMIT = 30;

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
  upsertLibrary(userId: string, items: LibrarySyncInput[], deviceId: string): number;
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
    'SELECT kind, series_id, payload, updated_at, deleted_at FROM user_library_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at ASC',
  );
  const readLibrarySince = db.prepare(
    'SELECT kind, series_id, payload, updated_at, deleted_at FROM user_library_items WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC',
  );
  const writeLibrary = db.prepare(`
    INSERT INTO user_library_items (user_id, kind, series_id, payload, updated_at, deleted_at, device_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, kind, series_id) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at,
      device_id = excluded.device_id
  `);
  const writeCursor = db.prepare(`
    INSERT INTO user_sync_cursors (user_id, device_id, last_pulled_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id, device_id) DO UPDATE SET last_pulled_at = excluded.last_pulled_at
  `);
  const readOldLibrary = db.prepare(
    'SELECT series_id FROM user_library_items WHERE user_id = ? AND kind = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT -1 OFFSET ?',
  );
  const removeOldLibrary = db.prepare(
    'DELETE FROM user_library_items WHERE user_id = ? AND kind = ? AND series_id = ?',
  );
  const insertTotpCode = db.prepare(
    'INSERT INTO used_totp_codes (user_id, code_hash, step, expires_at) VALUES (?, ?, ?, ?)',
  );
  const cleanupTotpCodes = db.prepare('DELETE FROM used_totp_codes WHERE expires_at < ?');
  const listAllUsers = db.prepare('SELECT * FROM users ORDER BY created_at ASC');
  const listAllLibrary = db.prepare(
    'SELECT kind, series_id, payload, updated_at, deleted_at FROM user_library_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC',
  );
  const markDeleted = db.prepare(
    'UPDATE user_library_items SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND kind = ? AND series_id = ?',
  );
  const deleteSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const deleteLibrary = db.prepare('DELETE FROM user_library_items WHERE user_id = ?');
  const deleteCursors = db.prepare('DELETE FROM user_sync_cursors WHERE user_id = ?');
  const deleteTotpCodes = db.prepare('DELETE FROM used_totp_codes WHERE user_id = ?');
  const deleteUser = db.prepare('DELETE FROM users WHERE id = ?');

  function rowToItem(row: Record<string, unknown>): LibraryItemRow {
    return {
      kind: row.kind as LibraryKind,
      seriesId: String(row.series_id),
      payload: String(row.payload ?? '{}'),
      updatedAt: Number(row.updated_at) || 0,
      deletedAt: row.deleted_at === null || row.deleted_at === undefined ? null : Number(row.deleted_at),
    };
  }

  function capLibrary(userId: string, kind: LibraryKind, limit: number): void {
    const stale = readOldLibrary.all(userId, kind, limit) as Array<{ series_id: string }>;
    for (const row of stale) removeOldLibrary.run(userId, kind, row.series_id);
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
      const rows = (since > 0
        ? readLibrarySince.all(userId, since)
        : readLibrary.all(userId)) as Array<Record<string, unknown>>;
      return rows.map(rowToItem);
    },

    upsertLibrary(userId: string, items: LibrarySyncInput[], deviceId: string): number {
      const now = Date.now();
      transaction(() => {
        for (const item of items) {
          const updatedAt = Number.isFinite(item.updatedAt) ? Number(item.updatedAt) : now;
          const deletedAt = item.deletedAt === undefined || item.deletedAt === null
            ? null
            : Number(item.deletedAt) || now;
          writeLibrary.run(
            userId,
            item.kind,
            item.seriesId,
            item.payload ?? '{}',
            updatedAt,
            deletedAt,
            deviceId,
          );
        }
        capLibrary(userId, 'favorite', FAVORITE_LIMIT);
        capLibrary(userId, 'history', HISTORY_LIMIT);
        writeCursor.run(userId, deviceId, now);
      });
      return now;
    },

    deleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void {
      markDeleted.run(Date.now(), Date.now(), userId, kind, seriesId);
    },

    listUsers(): PublicUser[] {
      return (listAllUsers.all() as unknown as UserRow[]).map(publicUser);
    },

    listUserLibrary(userId: string): LibraryItemRow[] {
      return (listAllLibrary.all(userId) as Array<Record<string, unknown>>).map(rowToItem);
    },

    adminDeleteLibraryItem(userId: string, kind: LibraryKind, seriesId: string): void {
      removeOldLibrary.run(userId, kind, seriesId);
    },

    adminDeleteUser(userId: string): void {
      transaction(() => {
        deleteSessions.run(userId);
        deleteLibrary.run(userId);
        deleteCursors.run(userId);
        deleteTotpCodes.run(userId);
        deleteUser.run(userId);
      });
    },
  };
}
