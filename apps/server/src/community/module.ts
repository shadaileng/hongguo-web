import { createHash, randomBytes } from 'node:crypto';
import type { CommunityModule, CommunityOptions, CommunityService } from './ports.js';
import { createCommunityKeyPair, signCommunityPayload } from './crypto.js';
import { createCommunityNetwork } from './network.js';
import {
  canonicalRecordPayload,
  datasetKind,
  newNonce,
  normalizePayload,
  signCommunityRecord,
  verifyCommunityRecord,
} from './records.js';
import { createCommunityStore } from './store.js';
import { CommunityError, type CommunityDataset, type CommunityNodeInfo, type CommunityPeer, type CommunityScope } from './types.js';
import { createCommunityRoutes } from './routes.js';

const CAPABILITIES = ['discovery', 'publish', 'ingest', 'gossip'];
const DATASETS: CommunityDataset[] = ['library.favorite', 'library.history'];

function cleanBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function cleanAlias(value: string, subjectId: string): string {
  const alias = value.trim().slice(0, 40);
  return alias || `观众 #${subjectId.slice(-4)}`;
}

function isCommunityDataset(value: string): value is CommunityDataset {
  return DATASETS.includes(value as CommunityDataset);
}

export function createCommunityModule(options: CommunityOptions): CommunityModule {
  const now = options.now ?? Date.now;
  const logger = options.logger;
  const network = options.network ?? createCommunityNetwork();
  const store = createCommunityStore(options.dbFile);
  const instanceId = options.instanceId?.trim() || store.getInstanceId();
  store.setMeta('instance_id', instanceId);
  if (!store.getMeta('instance_public_key')) {
    store.setMeta('instance_public_key', randomBytes(32).toString('base64url'));
  }
  const publicKey = store.getMeta('instance_public_key');
  const appVersion = options.appVersion ?? '0.0.0';
  const schemaVersion = options.schemaVersion ?? '1.6.0';
  const publicBaseUrl = cleanBaseUrl(options.publicBaseUrl ?? '');
  const seeds = Array.from(new Set(options.seeds.map(cleanBaseUrl).filter(Boolean)));

  function info(): CommunityNodeInfo {
    return {
      name: 'hongguo-drama-web',
      protocol: 'hongguo-community-v1',
      instanceId,
      publicKey,
      version: appVersion,
      schemaVersion,
      capabilities: CAPABILITIES,
      publicBaseUrl,
      peers: store.listPeers(options.maxPeers).length,
    };
  }

  async function fetchNodeInfo(baseUrl: string): Promise<CommunityPeer> {
    const value = await network.fetchJson(`${baseUrl}/api/community/nodeinfo`, {}, 8192);
    if (!value || typeof value !== 'object') throw new CommunityError('节点元数据无效', 502, 'network');
    const node = value as Record<string, unknown>;
    if (
      node.name !== 'hongguo-drama-web' ||
      node.protocol !== 'hongguo-community-v1' ||
      typeof node.instanceId !== 'string' || !node.instanceId ||
      typeof node.publicKey !== 'string' || !node.publicKey ||
      typeof node.version !== 'string' ||
      typeof node.schemaVersion !== 'string'
    ) {
      throw new CommunityError('节点元数据无效', 502, 'network');
    }
    const capabilities = Array.isArray(node.capabilities) ? node.capabilities.map(String) : [];
    return {
      instanceId: node.instanceId,
      baseUrl,
      publicKey: node.publicKey,
      version: node.version,
      schemaVersion: node.schemaVersion,
      capabilities,
      lastSeen: now(),
    };
  }

  async function sendToPeers(path: string, body: unknown): Promise<void> {
    if (!publicBaseUrl && path === '/api/community/peers') return;
    const peers = store.listPeers(Math.min(20, options.maxPeers));
    await Promise.all(peers.map(async (peer) => {
      try {
        await network.fetchJson(`${peer.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }, 8192);
      } catch {
        logger.debug(`community: peer dispatch failed at ${path}`);
      }
    }));
  }

  function ingest(records: unknown[]): { accepted: number; rejected: number } {
    let accepted = 0;
    let rejected = 0;
    for (const value of records.slice(0, 50)) {
      const record = verifyCommunityRecord(value, now());
      if (!record) {
        rejected += 1;
        continue;
      }
      const nonceHash = createHash('sha256').update(record.nonce).digest('hex');
      if (!store.addSeen(nonceHash, record.instanceId, record.subjectId, now() + options.recordTtlMs)) {
        rejected += 1;
        continue;
      }
      if (record.type === 'community.revoke.v1') {
        const keys = store.recordPublicKeys(record.subjectId, record.dataset);
        if (!keys.includes(record.publicKey)) {
          rejected += 1;
          continue;
        }
        store.deleteSubjectRecords(record.instanceId, record.subjectId, record.dataset);
        store.addRevocation(
          record.instanceId, record.subjectId, record.dataset, record.publicKey,
          record.timestamp, now() + options.recordTtlMs,
        );
        accepted += 1;
        continue;
      }
      if (store.isRevoked(record.instanceId, record.subjectId, record.dataset, record.timestamp, now())) {
        rejected += 1;
        continue;
      }
      if (record.op === 'delete') {
        store.deleteRecord(record.instanceId, record.subjectId, record.dataset, record.seriesId);
      } else {
        store.addRecord({
          instanceId: record.instanceId,
          subjectId: record.subjectId,
          publicKey: record.publicKey,
          dataset: record.dataset,
          kind: record.kind,
          seriesId: record.seriesId,
          op: record.op,
          payload: normalizePayload(record.payload as unknown as Record<string, unknown>, record.timestamp),
          signature: record.signature,
          timestamp: record.timestamp,
          expiresAt: record.timestamp + record.ttl,
        });
      }
      accepted += 1;
    }
    return { accepted, rejected };
  }

  async function publishOne(ownerRef: string, dataset: CommunityDataset): Promise<void> {
    const consent = store.getConsent(ownerRef, dataset);
    const identity = store.getIdentity(ownerRef);
    if (!consent?.enabled || !identity || !options.library) return;
    const cursor = store.getCursor(identity.subjectId, dataset);
    const changes = await options.library.readChanges(
      { id: ownerRef },
      [datasetKind(dataset)],
      cursor,
      100,
    );
    const selected = consent.scope === 'selected' ? new Set(store.listSelection(ownerRef, dataset)) : null;
    let nextCursor = cursor;

    for (const change of changes) {
      if (selected && !selected.has(change.seriesId)) continue;
      const timestamp = now();
      const base = {
        type: 'community.library.v1',
        dataset,
        instanceId,
        subjectId: identity.subjectId,
        publicKey: identity.publicKey,
        kind: change.kind,
        seriesId: change.seriesId,
        op: change.op,
        payload: normalizePayload(change.payload, change.serverTime || timestamp),
        cursor: change.cursor,
        timestamp,
        nonce: newNonce(),
        ttl: options.recordTtlMs,
      };
      const record = signCommunityRecord(base, identity.privateKeyEnc, options.authSecret);
      ingest([record]);
      void sendToPeers('/api/community/ingest', { records: [record] });
      if (change.cursor > nextCursor) nextCursor = change.cursor;
    }
    if (nextCursor > cursor) store.setCursor(identity.subjectId, dataset, nextCursor, now());
  }

  async function publishNow(): Promise<void> {
    if (!options.enabled || !options.library) return;
    try {
      for (const consent of store.listEnabledConsents()) {
        await publishOne(consent.ownerRef, consent.dataset);
      }
    } catch (error) {
      logger.warn(`community: publish failed (${error instanceof Error ? error.message : 'unknown'})`);
    }
  }

  async function gossipNow(): Promise<void> {
    if (!options.enabled) return;
    const targets = Array.from(new Set([
      ...seeds,
      ...store.listPeers(Math.min(20, options.maxPeers)).map((peer) => peer.baseUrl),
    ]));
    for (const baseUrl of targets) {
      try {
        const peer = await fetchNodeInfo(baseUrl);
        store.upsertPeer(peer, now());
      } catch (error) {
        logger.debug(`community: nodeinfo failed (${error instanceof Error ? error.message : 'unknown'})`);
        continue;
      }
      try {
        const value = await network.fetchJson(`${baseUrl}/api/community/peers`, {}, 65_536);
        const rawPeers = Array.isArray(value)
          ? value
          : value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).peers)
            ? (value as Record<string, unknown>).peers as unknown[]
            : [];
        for (const candidate of rawPeers.slice(0, 20)) {
          const url = candidate && typeof candidate === 'object'
            ? String((candidate as Record<string, unknown>).baseUrl ?? '')
            : '';
          if (!url || cleanBaseUrl(url) === publicBaseUrl) continue;
          try {
            store.upsertPeer(await fetchNodeInfo(cleanBaseUrl(url)), now());
          } catch {
            /* ignore unreachable peers */
          }
        }
      } catch {
        /* peer list is optional */
      }
      await sendToPeers('/api/community/peers', { self: info() });
    }
    store.prunePeers(now(), options.recordTtlMs);
    store.prune(now());
  }

  function requirePrincipal(principal: { id: string } | undefined): string {
    if (!principal?.id) throw new CommunityError('请先登录', 401, 'unauthorized');
    return principal.id;
  }

  function makesRevoke(identity: {
    subjectId: string;
    publicKey: string;
    privateKeyEnc: string;
  }, dataset: CommunityDataset): Record<string, unknown> {
    const base = {
      type: 'community.revoke.v1',
      dataset,
      instanceId,
      subjectId: identity.subjectId,
      publicKey: identity.publicKey,
      timestamp: now(),
      nonce: newNonce(),
    };
    const signature = signCommunityPayload(canonicalRecordPayload(base), identity.privateKeyEnc, options.authSecret);
    return { ...base, signature };
  }

  const service: CommunityService = {
    info,
    listPeers: () => store.listPeers(options.maxPeers),
    async announcePeer(baseUrl) {
      const clean = cleanBaseUrl(baseUrl);
      if (!clean || clean === publicBaseUrl) return;
      store.upsertPeer(await fetchNodeInfo(clean), now());
    },
    getShareSettings(principal) {
      if (!principal) {
        return { available: false, enabled: false, alias: '', items: [] };
      }
      const ownerRef = requirePrincipal(principal);
      const identity = store.getIdentity(ownerRef);
      const items = DATASETS.map((dataset) => {
        const consent = store.getConsent(ownerRef, dataset);
        return {
          ownerRef,
          dataset,
          enabled: consent?.enabled ?? false,
          scope: consent?.scope ?? 'off',
          alias: consent?.alias ?? identity?.alias ?? '',
          subjectId: consent?.subjectId ?? '',
          createdAt: consent?.createdAt ?? 0,
          updatedAt: consent?.updatedAt ?? 0,
        };
      });
      return {
        available: Boolean(options.authSecret && options.library),
        enabled: items.some((item) => item.enabled),
        alias: identity?.alias ?? '',
        items,
      };
    },
    async updateConsent(principal, dataset, enabled, scope, alias) {
      const ownerRef = requirePrincipal(principal);
      if (!isCommunityDataset(dataset)) throw new CommunityError('数据集无效', 400, 'input');
      if (enabled && (!options.authSecret || !options.library)) {
        throw new CommunityError('当前实例未启用用户共享能力', 503, 'config');
      }
      const current = store.getConsent(ownerRef, dataset);
      if (!enabled) {
        if (current?.enabled) await service.revoke(principal, dataset);
        store.setConsent(ownerRef, dataset, false, 'off', now());
        return;
      }
      let identity = store.getIdentity(ownerRef);
      if (current?.enabled && identity) {
        await service.revoke(principal, dataset);
        identity = store.rotateIdentity(
          ownerRef, alias, createCommunityKeyPair(options.authSecret), instanceId, now(),
        );
      } else if (!identity) {
        identity = store.createIdentity(
          ownerRef, cleanAlias(alias, usrPlaceholder()), createCommunityKeyPair(options.authSecret), instanceId, now(),
        );
      }
      store.setAlias(ownerRef, cleanAlias(alias, identity.subjectId), now());
      store.setConsent(ownerRef, dataset, true, scope === 'selected' ? 'selected' : 'all', now());
    },
    setAlias(principal, alias) {
      const ownerRef = requirePrincipal(principal);
      const identity = store.getIdentity(ownerRef);
      store.setAlias(ownerRef, cleanAlias(alias, identity?.subjectId ?? 'usr_0000'), now());
    },
    setSelection(principal, dataset, seriesIds) {
      const ownerRef = requirePrincipal(principal);
      if (!isCommunityDataset(dataset)) throw new CommunityError('数据集无效', 400, 'input');
      const clean = Array.from(new Set(seriesIds
        .map((value) => String(value).trim())
        .filter((value) => /^[A-Za-z0-9_:-]{1,128}$/.test(value))));
      store.setSelection(ownerRef, dataset, clean);
    },
    async revoke(principal, dataset) {
      const ownerRef = requirePrincipal(principal);
      if (!isCommunityDataset(dataset)) throw new CommunityError('数据集无效', 400, 'input');
      const identity = store.getIdentity(ownerRef);
      if (identity) {
        const record = makesRevoke(identity, dataset);
        ingest([record]);
        store.deleteSubjectRecords(instanceId, identity.subjectId, dataset);
        store.addRevocation(
          instanceId, identity.subjectId, dataset, identity.publicKey,
          Number(record.timestamp), now() + options.recordTtlMs,
        );
        void sendToPeers('/api/community/ingest', { records: [record] });
      }
      store.setConsent(ownerRef, dataset, false, 'off', now());
    },
    ingest,
    feed(dataset, limit) {
      return store.listFeed(dataset, Math.min(Math.max(1, limit), 100), now());
    },
    publishNow,
    gossipNow,
  };

  const routes = createCommunityRoutes(service, options.identity, options.writeGuard);

  let gossipTimer: NodeJS.Timeout | undefined;
  let publishTimer: NodeJS.Timeout | undefined;
  if (options.enabled) {
    gossipTimer = setInterval(() => void gossipNow(), options.gossipIntervalMs);
    publishTimer = setInterval(() => void publishNow(), options.publishIntervalMs);
    gossipTimer.unref();
    publishTimer.unref();
    queueMicrotask(() => {
      void gossipNow();
      void publishNow();
    });
  }

  return {
    router: routes.router,
    meRouter: routes.meRouter,
    wellKnownRouter: routes.wellKnownRouter,
    info,
    gossipNow,
    publishNow,
    close() {
      if (gossipTimer) clearInterval(gossipTimer);
      if (publishTimer) clearInterval(publishTimer);
      store.close();
    },
  };
}

function usrPlaceholder(): string {
  return `usr_${randomBytes(2).toString('hex')}`;
}

export type { CommunityService };
