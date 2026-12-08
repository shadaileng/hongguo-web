import { DatabaseSync } from 'node:sqlite';
import { Umzug, type MigrationParams, type UmzugStorage } from 'umzug';

export interface Migration {
  /** Zero-padded sequential id, e.g. `001_create_user_tables`. */
  id: string;
  /** One or more SQL statements executed in a single transaction. */
  sql: string;
}

export interface MigrationStatus {
  /** Last applied migration id; empty when no migration has been applied. */
  current: string;
  applied: string[];
  pending: string[];
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

const MIGRATION_ID = /^\d{3,6}_[a-z0-9_-]+$/;
const TABLE = 'schema_migrations';

export class MigrationError extends Error {
  readonly migrationId: string;

  constructor(migrationId: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MigrationError';
    this.migrationId = migrationId;
  }
}

interface UmzugMigrationLike {
  name: string;
  up: (params: MigrationParams<DatabaseSync>) => Promise<void>;
  down: (params: MigrationParams<DatabaseSync>) => Promise<void>;
}

function ordered(migrations: Migration[]): Migration[] {
  const seen = new Set<string>();
  for (const migration of migrations) {
    if (!MIGRATION_ID.test(migration.id)) {
      throw new Error(`无效的迁移 ID：${migration.id}`);
    }
    if (seen.has(migration.id)) {
      throw new Error(`重复的迁移 ID：${migration.id}`);
    }
    seen.add(migration.id);
  }
  return [...migrations].sort((left, right) => left.id.localeCompare(right.id));
}

class SqliteMigrationStorage implements UmzugStorage<DatabaseSync> {
  private ensure(context: DatabaseSync): void {
    context.exec(
      `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`,
    );
  }

  async logMigration({ name, context }: MigrationParams<DatabaseSync>): Promise<void> {
    this.ensure(context);
    context
      .prepare(`INSERT INTO ${TABLE} (id, applied_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING`)
      .run(name, Date.now());
  }

  async unlogMigration({ name, context }: MigrationParams<DatabaseSync>): Promise<void> {
    this.ensure(context);
    context.prepare(`DELETE FROM ${TABLE} WHERE id = ?`).run(name);
  }

  async executed({ context }: Pick<MigrationParams<DatabaseSync>, 'context'>): Promise<string[]> {
    this.ensure(context);
    const rows = context.prepare(`SELECT id FROM ${TABLE} ORDER BY id ASC`).all() as Array<{ id: string }>;
    return rows.map((row) => String(row.id));
  }
}

function toUmzugMigration(migration: Migration): UmzugMigrationLike {
  return {
    name: migration.id,
    async up({ context }): Promise<void> {
      context.exec('BEGIN IMMEDIATE');
      try {
        context.exec(migration.sql);
        context
          .prepare(`INSERT INTO ${TABLE} (id, applied_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING`)
          .run(migration.id, Date.now());
        context.exec('COMMIT');
      } catch (error) {
        try {
          context.exec('ROLLBACK');
        } catch {
          /* rollback failure must not mask the original migration error */
        }
        throw new MigrationError(migration.id, `数据库迁移 ${migration.id} 执行失败`, { cause: error });
      }
    },
    async down(): Promise<void> {
      throw new Error(`迁移 ${migration.id} 不支持向下回滚`);
    },
  };
}

function createUmzug(db: DatabaseSync, migrations: Migration[]): Umzug<DatabaseSync> {
  return new Umzug<DatabaseSync>({
    migrations: migrations.map(toUmzugMigration),
    context: db,
    storage: new SqliteMigrationStorage(),
    logger: undefined,
  });
}

export async function readMigrationStatus(
  db: DatabaseSync,
  migrations: Migration[],
): Promise<MigrationStatus> {
  const sorted = ordered(migrations);
  const storage = new SqliteMigrationStorage();
  const applied = await storage.executed({ context: db });
  const appliedSet = new Set(applied);
  const knownApplied = sorted.map((migration) => migration.id).filter((id) => appliedSet.has(id));
  return {
    current: knownApplied[knownApplied.length - 1] ?? '',
    applied,
    pending: sorted.map((migration) => migration.id).filter((id) => !appliedSet.has(id)),
  };
}

function unwrapMigrationError(error: unknown): unknown {
  const seen = new Set<unknown>();
  let current = error as { cause?: unknown; jse_cause?: unknown } | null;
  while (current && !seen.has(current)) {
    if (current instanceof MigrationError) return current;
    seen.add(current);
    current = (current.cause ?? current.jse_cause ?? null) as { cause?: unknown; jse_cause?: unknown } | null;
  }
  return error;
}

export async function runMigrations(
  db: DatabaseSync,
  migrations: Migration[],
): Promise<MigrationResult> {
  const sorted = ordered(migrations);
  const umzug = createUmzug(db, sorted);
  let executed;
  try {
    executed = await umzug.up();
  } catch (error) {
    throw unwrapMigrationError(error);
  }
  const applied = executed.map((migration) => migration.name);
  const appliedSet = new Set(applied);
  return {
    applied,
    skipped: sorted.map((migration) => migration.id).filter((id) => !appliedSet.has(id)),
  };
}
