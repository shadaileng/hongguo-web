import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  CommunityAnnounce,
  CommunityConsent,
  CommunityDataset,
  CommunityFeedItem,
  CommunityIdentityRecord,
  CommunityPeer,
  CommunityRuntimeConfig,
  CommunityScope,
} from './types.js';

const SCHEMA_VERSION = '1';

type Row = Record<string, unknown>;

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseJson(value: unknown, fallback: unknown): unknown {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return fallback;
  }
}

export interface CommunityStore {
  close(): void;
  schemaVersion(): string;
  getInstanceId(): string;
  getMeta(key: string): string;
  setMeta(key: string, value: string): void;
  getConfig(): CommunityRuntimeConfig | null;
  setConfig(value: CommunityRuntimeConfig): void;
  upsertPeer(peer: CommunityPeer, now: number): void;
  upsertAnnouncement(record: CommunityAnnounce, now: number): void;
  listAnnouncements(swarm: string, limit: number, now: number): CommunityAnnounce[];
  listPeers(limit: number): CommunityPeer[];
  prunePeers(now: number, ttlMs: number): void;
  getIdentity(ownerRef: string): CommunityIdentityRecord | undefined;
  createIdentity(ownerRef: string, alias: string, keyPair: { publicKey: string; privateKeyEnc: string }, instanceId: string, now: number): CommunityIdentityRecord;
  rotateIdentity(ownerRef: string, alias: string, keyPair: { publicKey: string; privateKeyEnc: string }, instanceId: string, now: number): CommunityIdentityRecord;
  setAlias(ownerRef: string, alias: string, now: number): void;
  getConsent(ownerRef: string, dataset: CommunityDataset): CommunityConsent | undefined;
  listEnabledConsents(): CommunityConsent[];
  setConsent(ownerRef: string, dataset: CommunityDataset, enabled: boolean, scope: CommunityScope, now: number): void;
  setSelection(ownerRef: string, dataset: CommunityDataset, seriesIds: string[]): void;
  listSelection(ownerRef: string, dataset: CommunityDataset): string[];
  getCursor(subjectId: string, dataset: CommunityDataset): number;
  setCursor(subjectId: string, dataset: CommunityDataset, cursor: number, now: number): void;
  addRecord(input: {
    instanceId: string;
    subjectId: string;
    publicKey: string;
    dataset: CommunityDataset;
    kind: 'favorite' | 'history';
    seriesId: string;
    op: 'upsert' | 'delete';
    payload: unknown;
    signature: string;
    timestamp: number;
    expiresAt: number;
  }): void;
  deleteRecord(instanceId: string, subjectId: string, dataset: CommunityDataset, seriesId: string): void;
  deleteSubjectRecords(instanceId: string, subjectId: string, dataset: CommunityDataset): void;
  recordPublicKeys(subjectId: string, dataset: CommunityDataset): string[];
  listFeed(dataset: CommunityDataset | undefined, limit: number, now: number): CommunityFeedItem[];
  addRevocation(instanceId: string, subjectId: string, dataset: CommunityDataset, publicKey: string, timestamp: number, expiresAt: number): void;
  isRevoked(instanceId: string, subjectId: string, dataset: CommunityDataset, timestamp: number, now: number): boolean;
  addSeen(nonceHash: string, instanceId: string, subjectId: string, expiresAt: number): boolean;
  prune(now: number): void;
}

export function createCommunityStore(file: string): CommunityStore {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_peers (
      instance_id TEXT NOT NULL,
      base_url TEXT NOT NULL,
      public_key TEXT NOT NULL,
      version TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      capabilities TEXT NOT NULL,
      last_seen INTEGER NOT NULL,
      PRIMARY KEY (instance_id, base_url)
    );
    CREATE TABLE IF NOT EXISTS community_announcements (
      instance_id TEXT NOT NULL,
      base_url TEXT NOT NULL,
      swarm TEXT NOT NULL,
      public_key TEXT NOT NULL,
      version TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      capabilities TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      nonce TEXT NOT NULL,
      ttl INTEGER NOT NULL,
      signature TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, base_url)
    );
    CREATE TABLE IF NOT EXISTS community_identity (
      instance_id TEXT NOT NULL,
      owner_ref TEXT NOT NULL,
      subject_id TEXT NOT NULL UNIQUE,
      alias TEXT NOT NULL DEFAULT '',
      public_key TEXT NOT NULL,
      private_key_enc TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, owner_ref)
    );
    CREATE TABLE IF NOT EXISTS community_consent (
      instance_id TEXT NOT NULL,
      owner_ref TEXT NOT NULL,
      dataset TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      scope TEXT NOT NULL DEFAULT 'off',
      consent_version TEXT NOT NULL DEFAULT 'v1',
      enabled_at INTEGER,
      revoked_at INTEGER,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, owner_ref, dataset)
    );
    CREATE TABLE IF NOT EXISTS community_selection (
      instance_id TEXT NOT NULL,
      owner_ref TEXT NOT NULL,
      dataset TEXT NOT NULL,
      series_id TEXT NOT NULL,
      PRIMARY KEY (instance_id, owner_ref, dataset, series_id)
    );
    CREATE TABLE IF NOT EXISTS community_cursor (
      instance_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      dataset TEXT NOT NULL,
      last_cursor INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, subject_id, dataset)
    );
    CREATE TABLE IF NOT EXISTS community_records (
      instance_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      public_key TEXT NOT NULL,
      dataset TEXT NOT NULL,
      kind TEXT NOT NULL,
      series_id TEXT NOT NULL,
      op TEXT NOT NULL,
      payload TEXT NOT NULL,
      signature TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, subject_id, dataset, series_id)
    );
    CREATE TABLE IF NOT EXISTS community_revocations (
      instance_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      dataset TEXT NOT NULL,
      public_key TEXT NOT NULL,
      revoked_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (instance_id, subject_id, dataset)
    );
    CREATE TABLE IF NOT EXISTS community_seen (
      nonce_hash TEXT PRIMARY KEY,
      instance_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS community_feed_idx ON community_records(dataset, expires_at);
  `);

  const getMetaStmt = db.prepare('SELECT value FROM community_meta WHERE key = ?');
  const setMetaStmt = db.prepare(
    'INSERT INTO community_meta (key, value) VALUES (?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  setMetaStmt.run('schema_version', SCHEMA_VERSION);

  function setMeta(key: string, value: string): void {
    setMetaStmt.run(key, value);
  }
  const upsertPeerStmt = db.prepare(`
    INSERT INTO community_peers
      (instance_id, base_url, public_key, version, schema_version, capabilities, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, base_url) DO UPDATE SET
      public_key = excluded.public_key,
      version = excluded.version,
      schema_version = excluded.schema_version,
      capabilities = excluded.capabilities,
      last_seen = excluded.last_seen
  `);
  const upsertAnnouncementStmt = db.prepare(`
    INSERT INTO community_announcements
      (instance_id, base_url, swarm, public_key, version, schema_version, capabilities,
       timestamp, nonce, ttl, signature, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, base_url) DO UPDATE SET
      swarm = excluded.swarm,
      public_key = excluded.public_key,
      version = excluded.version,
      schema_version = excluded.schema_version,
      capabilities = excluded.capabilities,
      timestamp = excluded.timestamp,
      nonce = excluded.nonce,
      ttl = excluded.ttl,
      signature = excluded.signature,
      expires_at = excluded.expires_at
  `);
  const upsertIdentityStmt = db.prepare(`
    INSERT INTO community_identity
      (instance_id, owner_ref, subject_id, alias, public_key, private_key_enc, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, owner_ref) DO UPDATE SET
      subject_id = excluded.subject_id,
      alias = excluded.alias,
      public_key = excluded.public_key,
      private_key_enc = excluded.private_key_enc,
      updated_at = excluded.updated_at
  `);
  const aliasStmt = db.prepare(
    'UPDATE community_identity SET alias = ?, updated_at = ? WHERE instance_id = ? AND owner_ref = ?',
  );
  const upsertConsentStmt = db.prepare(`
    INSERT INTO community_consent
      (instance_id, owner_ref, dataset, enabled, scope, consent_version, enabled_at, revoked_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'v1', ?, ?, ?)
    ON CONFLICT(instance_id, owner_ref, dataset) DO UPDATE SET
      enabled = excluded.enabled,
      scope = excluded.scope,
      enabled_at = excluded.enabled_at,
      revoked_at = excluded.revoked_at,
      updated_at = excluded.updated_at
  `);
  const deleteSelectionStmt = db.prepare(
    'DELETE FROM community_selection WHERE instance_id = ? AND owner_ref = ? AND dataset = ?',
  );
  const insertSelectionStmt = db.prepare(
    'INSERT OR IGNORE INTO community_selection (instance_id, owner_ref, dataset, series_id) VALUES (?, ?, ?, ?)',
  );
  const getCursorStmt = db.prepare(
    'SELECT last_cursor FROM community_cursor WHERE instance_id = ? AND subject_id = ? AND dataset = ?',
  );
  const setCursorStmt = db.prepare(`
    INSERT INTO community_cursor (instance_id, subject_id, dataset, last_cursor, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, subject_id, dataset) DO UPDATE SET
      last_cursor = excluded.last_cursor,
      updated_at = excluded.updated_at
  `);
  const upsertRecordStmt = db.prepare(`
    INSERT INTO community_records
      (instance_id, subject_id, public_key, dataset, kind, series_id, op, payload, signature, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, subject_id, dataset, series_id) DO UPDATE SET
      public_key = excluded.public_key,
      kind = excluded.kind,
      op = excluded.op,
      payload = excluded.payload,
      signature = excluded.signature,
      expires_at = excluded.expires_at,
      created_at = excluded.created_at
  `);
  const deleteRecordStmt = db.prepare(
    'DELETE FROM community_records WHERE instance_id = ? AND subject_id = ? AND dataset = ? AND series_id = ?',
  );
  const deleteSubjectStmt = db.prepare(
    'DELETE FROM community_records WHERE instance_id = ? AND subject_id = ? AND dataset = ?',
  );
  const addRevocationStmt = db.prepare(`
    INSERT INTO community_revocations
      (instance_id, subject_id, dataset, public_key, revoked_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(instance_id, subject_id, dataset) DO UPDATE SET
      public_key = excluded.public_key,
      revoked_at = excluded.revoked_at,
      expires_at = excluded.expires_at
  `);
  const addSeenStmt = db.prepare(
    'INSERT OR IGNORE INTO community_seen (nonce_hash, instance_id, subject_id, expires_at) VALUES (?, ?, ?, ?)',
  );

  function meta(key: string, fallback = ''): string {
    const row = getMetaStmt.get(key) as Row | undefined;
    return row ? text(row.value, fallback) : fallback;
  }

  function identityFromRow(row: Row | undefined): CommunityIdentityRecord | undefined {
    if (!row) return undefined;
    return {
      instanceId: text(row.instance_id),
      ownerRef: text(row.owner_ref),
      subjectId: text(row.subject_id),
      alias: text(row.alias),
      publicKey: text(row.public_key),
      privateKeyEnc: text(row.private_key_enc),
      createdAt: num(row.created_at),
      updatedAt: num(row.updated_at),
    };
  }

  function consentFromRow(row: Row | undefined): CommunityConsent | undefined {
    if (!row) return undefined;
    return {
      ownerRef: text(row.owner_ref),
      dataset: text(row.dataset) as CommunityDataset,
      enabled: num(row.enabled) === 1,
      scope: text(row.scope, 'off') as CommunityScope,
      alias: text(row.alias),
      subjectId: text(row.subject_id),
      createdAt: num(row.created_at),
      updatedAt: num(row.updated_at),
    };
  }

  const consentQuery = `
    SELECT c.owner_ref, c.dataset, c.enabled, c.scope, c.revoked_at, c.enabled_at, c.updated_at,
           i.alias, i.subject_id, i.created_at
    FROM community_consent c
    JOIN community_identity i
      ON i.instance_id = c.instance_id AND i.owner_ref = c.owner_ref
  `;

  return {
    close() { db.close(); },
    schemaVersion() { return meta('schema_version', SCHEMA_VERSION); },
    getInstanceId() {
      const existing = meta('instance_id');
      if (existing) return existing;
      const id = randomUUID();
      setMeta('instance_id', id);
      return id;
    },
    getMeta(key) { return meta(key); },
    setMeta(key, value) { setMeta(key, value); },
    getConfig() {
      const parsed = parseJson(meta('runtime_config'), null);
      return parsed && typeof parsed === 'object' ? parsed as CommunityRuntimeConfig : null;
    },
    setConfig(value) { setMeta('runtime_config', JSON.stringify(value)); },
    upsertPeer(peer, seenAt) {
      upsertPeerStmt.run(
        peer.instanceId, peer.baseUrl, peer.publicKey, peer.version,
        peer.schemaVersion, JSON.stringify(peer.capabilities), seenAt,
      );
    },
    upsertAnnouncement(record, seenAt) {
      upsertAnnouncementStmt.run(
        record.instanceId, record.baseUrl, record.swarm, record.publicKey,
        record.version, record.schemaVersion, JSON.stringify(record.capabilities),
        record.timestamp, record.nonce, record.ttl, record.signature, record.timestamp + record.ttl,
      );
      upsertPeerStmt.run(
        record.instanceId, record.baseUrl, record.publicKey, record.version,
        record.schemaVersion, JSON.stringify(record.capabilities), seenAt,
      );
    },
    listAnnouncements(swarm, limit, at) {
      const rows = db.prepare(
        'SELECT * FROM community_announcements WHERE swarm = ? AND expires_at > ? ORDER BY timestamp DESC LIMIT ?',
      ).all(swarm, at, limit) as Row[];
      return rows.flatMap((row) => {
        const capabilities = parseJson(row.capabilities, []);
        return [{
          type: 'community.announce.v1' as const,
          swarm: text(row.swarm) as CommunityAnnounce['swarm'],
          instanceId: text(row.instance_id),
          baseUrl: text(row.base_url),
          publicKey: text(row.public_key),
          version: text(row.version),
          schemaVersion: text(row.schema_version),
          capabilities: Array.isArray(capabilities) ? capabilities.map(String) : [],
          timestamp: num(row.timestamp),
          nonce: text(row.nonce),
          ttl: num(row.ttl),
          signature: text(row.signature),
        }];
      });
    },
    listPeers(limit) {
      const rows = db.prepare(
        'SELECT * FROM community_peers ORDER BY last_seen DESC LIMIT ?',
      ).all(limit) as Row[];
      return rows.map((row) => {
        const capabilities = parseJson(row.capabilities, []);
        return {
          instanceId: text(row.instance_id),
          baseUrl: text(row.base_url),
          publicKey: text(row.public_key),
          version: text(row.version),
          schemaVersion: text(row.schema_version),
          capabilities: Array.isArray(capabilities) ? capabilities.map(String) : [],
          lastSeen: num(row.last_seen),
        };
      });
    },
    prunePeers(seenAt, ttlMs) {
      db.prepare('DELETE FROM community_peers WHERE last_seen < ?').run(seenAt - ttlMs);
    },
    getIdentity(ownerRef) {
      return identityFromRow(
        db.prepare('SELECT * FROM community_identity WHERE instance_id = ? AND owner_ref = ?')
          .get(meta('instance_id'), ownerRef) as Row | undefined,
      );
    },
    createIdentity(ownerRef, alias, keyPair, instanceId, createdAt) {
      const identity: CommunityIdentityRecord = {
        instanceId,
        ownerRef,
        subjectId: `usr_${randomBytes(16).toString('hex')}`,
        alias,
        publicKey: keyPair.publicKey,
        privateKeyEnc: keyPair.privateKeyEnc,
        createdAt,
        updatedAt: createdAt,
      };
      upsertIdentityStmt.run(
        identity.instanceId, identity.ownerRef, identity.subjectId, identity.alias,
        identity.publicKey, identity.privateKeyEnc, createdAt, createdAt,
      );
      return identity;
    },
    rotateIdentity(ownerRef, alias, keyPair, instanceId, updatedAt) {
      const previous = this.getIdentity(ownerRef);
      const identity: CommunityIdentityRecord = {
        instanceId,
        ownerRef,
        subjectId: `usr_${randomBytes(16).toString('hex')}`,
        alias: alias || previous?.alias || '',
        publicKey: keyPair.publicKey,
        privateKeyEnc: keyPair.privateKeyEnc,
        createdAt: previous?.createdAt ?? updatedAt,
        updatedAt,
      };
      upsertIdentityStmt.run(
        identity.instanceId, identity.ownerRef, identity.subjectId, identity.alias,
        identity.publicKey, identity.privateKeyEnc, identity.createdAt, updatedAt,
      );
      return identity;
    },
    setAlias(ownerRef, alias, updatedAt) {
      aliasStmt.run(alias, updatedAt, meta('instance_id'), ownerRef);
    },
    getConsent(ownerRef, dataset) {
      return consentFromRow(
        db.prepare(`${consentQuery} WHERE c.instance_id = ? AND c.owner_ref = ? AND c.dataset = ?`)
          .get(meta('instance_id'), ownerRef, dataset) as Row | undefined,
      );
    },
    listEnabledConsents() {
      const rows = db.prepare(`${consentQuery} WHERE c.enabled = 1 AND c.revoked_at IS NULL`).all() as Row[];
      return rows.flatMap((row) => {
        const consent = consentFromRow(row);
        return consent ? [consent] : [];
      });
    },
    setConsent(ownerRef, dataset, enabled, scope, updatedAt) {
      upsertConsentStmt.run(
        meta('instance_id'), ownerRef, dataset, enabled ? 1 : 0, scope,
        enabled ? updatedAt : null,
        enabled ? null : updatedAt,
        updatedAt,
      );
    },
    setSelection(ownerRef, dataset, seriesIds) {
      const instanceId = meta('instance_id');
      deleteSelectionStmt.run(instanceId, ownerRef, dataset);
      for (const seriesId of seriesIds.slice(0, 500)) {
        insertSelectionStmt.run(instanceId, ownerRef, dataset, seriesId);
      }
    },
    listSelection(ownerRef, dataset) {
      const rows = db.prepare(
        'SELECT series_id FROM community_selection WHERE instance_id = ? AND owner_ref = ? AND dataset = ?',
      ).all(meta('instance_id'), ownerRef, dataset) as Row[];
      return rows.map((row) => text(row.series_id));
    },
    getCursor(subjectId, dataset) {
      const row = getCursorStmt.get(meta('instance_id'), subjectId, dataset) as Row | undefined;
      return row ? num(row.last_cursor) : 0;
    },
    setCursor(subjectId, dataset, cursor, updatedAt) {
      setCursorStmt.run(meta('instance_id'), subjectId, dataset, cursor, updatedAt);
    },
    addRecord(input) {
      upsertRecordStmt.run(
        input.instanceId, input.subjectId, input.publicKey, input.dataset, input.kind,
        input.seriesId, input.op, JSON.stringify(input.payload), input.signature, input.expiresAt, input.timestamp,
      );
    },
    deleteRecord(instanceId, subjectId, dataset, seriesId) {
      deleteRecordStmt.run(instanceId, subjectId, dataset, seriesId);
    },
    deleteSubjectRecords(instanceId, subjectId, dataset) {
      deleteSubjectStmt.run(instanceId, subjectId, dataset);
    },
    recordPublicKeys(subjectId, dataset) {
      const rows = db.prepare(
        'SELECT DISTINCT public_key FROM community_records WHERE subject_id = ? AND dataset = ?',
      ).all(subjectId, dataset) as Row[];
      return rows.map((row) => text(row.public_key));
    },
    listFeed(dataset, limit, at) {
      const sql = dataset
        ? 'SELECT * FROM community_records WHERE dataset = ? AND expires_at > ? ORDER BY created_at DESC LIMIT ?'
        : 'SELECT * FROM community_records WHERE expires_at > ? ORDER BY created_at DESC LIMIT ?';
      const rows = (dataset
        ? db.prepare(sql).all(dataset, at, limit)
        : db.prepare(sql).all(at, limit)) as Row[];
      return rows.flatMap((row) => {
        const payload = parseJson(row.payload, {}) as Record<string, unknown>;
        return [{
          instanceId: text(row.instance_id),
          subjectId: text(row.subject_id),
          dataset: text(row.dataset) as CommunityDataset,
          kind: text(row.kind) === 'history' ? 'history' as const : 'favorite' as const,
          seriesId: text(row.series_id),
          title: typeof payload.title === 'string' ? payload.title : text(row.series_id),
          cover: typeof payload.cover === 'string' ? payload.cover : '',
          source: typeof payload.source === 'string' ? payload.source : '',
          bucketedAt: typeof payload.bucketedAt === 'string' ? payload.bucketedAt : '',
          op: text(row.op) === 'delete' ? 'delete' as const : 'upsert' as const,
          timestamp: num(row.created_at),
        }];
      });
    },
    addRevocation(instanceId, subjectId, dataset, publicKey, timestamp, expiresAt) {
      addRevocationStmt.run(instanceId, subjectId, dataset, publicKey, timestamp, expiresAt);
    },
    isRevoked(instanceId, subjectId, dataset, timestamp, at) {
      const row = db.prepare(
        'SELECT revoked_at, expires_at FROM community_revocations WHERE instance_id = ? AND subject_id = ? AND dataset = ?',
      ).get(instanceId, subjectId, dataset) as Row | undefined;
      if (!row || num(row.expires_at) <= at) return false;
      return timestamp <= num(row.revoked_at);
    },
    addSeen(nonceHash, instanceId, subjectId, expiresAt) {
      const result = addSeenStmt.run(nonceHash, instanceId, subjectId, expiresAt);
      return result.changes > 0;
    },
    prune(at) {
      db.prepare('DELETE FROM community_announcements WHERE expires_at <= ?').run(at);
      db.prepare('DELETE FROM community_records WHERE expires_at <= ?').run(at);
      db.prepare('DELETE FROM community_revocations WHERE expires_at <= ?').run(at);
      db.prepare('DELETE FROM community_seen WHERE expires_at <= ?').run(at);
    },
  };
}
