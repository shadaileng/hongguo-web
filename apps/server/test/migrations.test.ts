import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { MigrationError, readMigrationStatus, runMigrations } from '../src/migrations.js';
import { createUserStore } from '../src/user/store.js';

test('user store applies migrations once and remains idempotent', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hongguo-migrate-'));
  const file = path.join(dir, 'user.sqlite');
  try {
    const first = await createUserStore(file);
    assert.deepEqual((await first.migrationStatus()).applied, [
      '001_create_user_tables',
      '002_create_user_indexes',
      '003_library_events_and_versions',
      '004_library_versions',
      '005_library_sync_seq',
    ]);
    assert.equal((await first.migrationStatus()).current, '005_library_sync_seq');
    assert.deepEqual((await first.migrationStatus()).pending, []);

    const user = first.createUser('migrate-user', 'hash', 'salt');
    first.close();

    const second = await createUserStore(file);
    assert.deepEqual(await second.applyPendingMigrations(), {
      applied: [],
      skipped: ['001_create_user_tables', '002_create_user_indexes', '003_library_events_and_versions', '004_library_versions', '005_library_sync_seq'],
    });
    assert.equal(second.findUserByUsername('migrate-user')?.id, user.id);
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('umzug runner validates ids and rolls back a failed migration', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    await assert.rejects(
      runMigrations(db, [{ id: 'bad id', sql: 'SELECT 1;' }]),
      /无效的迁移 ID/,
    );

    let caught: unknown;
    try {
      await runMigrations(db, [
        { id: '001_create_ok', sql: 'CREATE TABLE demo (id TEXT PRIMARY KEY);' },
        { id: '002_fail', sql: 'INSERT INTO missing_table (id) VALUES (\'x\');' },
      ]);
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof MigrationError);
    assert.equal(caught.migrationId, '002_fail');

    const status = await readMigrationStatus(db, [
      { id: '001_create_ok', sql: '' },
      { id: '002_fail', sql: '' },
    ]);
    assert.deepEqual(status.applied, ['001_create_ok']);
    assert.deepEqual(status.pending, ['002_fail']);
    assert.equal(status.current, '001_create_ok');
  } finally {
    db.close();
  }
});
