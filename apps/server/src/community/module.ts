import { createHash, randomBytes } from 'node:crypto';
import type { CommunityModule, CommunityOptions, CommunityService } from './ports.js';
import { COMMUNITY_SWARM, signAnnounce, verifyAnnounce } from './announce.js';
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
import { CommunityError, type CommunityAnnounce, type CommunityDataset, type CommunityNodeInfo, type CommunityPeer, type CommunityRuntimeConfig, type CommunityScope } from './types.js';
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
  let publicKey = store.getMeta('instance_public_key');
  let instancePrivateKeyEnc = store.getMeta('instance_private_key_enc');
  if (!instancePrivateKeyEnc && options.authSecret) {
    const keyPair = createCommunityKeyPair(options.authSecret);
    publicKey = keyPair.publicKey;
    instancePrivateKeyEnc = keyPair.privateKeyEnc;
    store.setMeta('instance_public_key', publicKey);
    store.setMeta('instance_private_key_enc', instancePrivateKeyEnc);
  } else if (!publicKey) {
    publicKey = randomBytes(32).toString('base64url');
    store.setMeta('instance_public_key', publicKey);
  }
  const appVersion = options.appVersion ?? '0.0.0';
  const schemaVersion = options.schemaVersion ?? '1.6.0';

  const defaults: CommunityRuntimeConfig = {
    enabled: options.enabled,
    seeds: Array.from(new Set(options.seeds.map(cleanBaseUrl).filter(Boolean))),
    trackers: Array.from(new Set(options.trackers.map(cleanBaseUrl).filter(Boolean))),
    trackersUrl: cleanBaseUrl(options.trackersUrl ?? ''),
    publicBaseUrl: cleanBaseUrl(options.publicBaseUrl ?? ''),
    gossipIntervalMs: options.gossipIntervalMs,
    publishIntervalMs: options.publishIntervalMs,
    recordTtlMs: options.recordTtlMs,
    maxPeers: options.maxPeers,
  };
  let config: CommunityRuntimeConfig = store.getConfig() ?? defaults;
  let closed = false;
  if (!store.getConfig()) store.setConfig(config);

  function configSnapshot(): CommunityRuntimeConfig {
    return { ...config, seeds: [...config.seeds] };
  }

  function info(): CommunityNodeInfo {
    return {
      name: 'hongguo-drama-web',
      protocol: 'hongguo-community-v1',
      instanceId,
      publicKey,
      version: appVersion,
      schemaVersion,
      capabilities: CAPABILITIES,
      publicBaseUrl: config.publicBaseUrl,
      peers: store.listPeers(config.maxPeers).length,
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
    if (!config.publicBaseUrl && path === '/api/community/peers') return;
    const peers = store.listPeers(Math.min(20, config.maxPeers));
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
    if (closed) return { accepted: 0, rejected: records.length };
    let accepted = 0;
    let rejected = 0;
    for (const value of records.slice(0, 50)) {
      const record = verifyCommunityRecord(value, now());
      if (!record) {
        rejected += 1;
        continue;
      }
      const nonceHash = createHash('sha256').update(record.nonce).digest('hex');
      if (!store.addSeen(nonceHash, record.instanceId, record.subjectId, now() + config.recordTtlMs)) {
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
          record.timestamp, now() + config.recordTtlMs,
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
        ttl: config.recordTtlMs,
      };
      const record = signCommunityRecord(base, identity.privateKeyEnc, options.authSecret);
      ingest([record]);
      void sendToPeers('/api/community/ingest', { records: [record] });
      if (change.cursor > nextCursor) nextCursor = change.cursor;
    }
    if (nextCursor > cursor) store.setCursor(identity.subjectId, dataset, nextCursor, now());
  }

  async function publishNow(): Promise<void> {
    if (closed || !config.enabled || !options.library) return;
    try {
      for (const consent of store.listEnabledConsents()) {
        await publishOne(consent.ownerRef, consent.dataset);
      }
    } catch (error) {
      logger.warn(`community: publish failed (${error instanceof Error ? error.message : 'unknown'})`);
    }
  }

  async function gossipNow(): Promise<void> {
    if (closed || !config.enabled) return;
    const trackerList = await trackerUrls();
    if (closed) return;
    const self = selfAnnounce();

    for (const tracker of trackerList) {
      if (closed) return;
      if (self) {
        try {
          await network.fetchJson(`${tracker}/api/community/tracker/announce`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ announce: self }),
          }, 8192);
        } catch {
          logger.debug(`community: tracker announce failed — ${tracker}`);
        }
      }
      try {
        const value = await network.fetchJson(
          `${tracker}/api/community/tracker/peers?swarm=${encodeURIComponent(COMMUNITY_SWARM)}`,
          {},
          65_536,
        );
        const records = Array.isArray(value)
          ? value
          : value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).records)
            ? (value as Record<string, unknown>).records as unknown[]
            : [];
        if (closed) return;
        for (const candidate of records.slice(0, 50)) {
          const announced = verifyAnnounce(candidate, now());
          if (!announced || announced.instanceId === instanceId) continue;
          try {
            const remote = await fetchNodeInfo(announced.baseUrl);
            if (closed) return;
            if (remote.instanceId === announced.instanceId && remote.publicKey === announced.publicKey) {
              store.upsertAnnouncement(announced, now());
            }
          } catch {
            /* ignore invalid tracker records */
          }
        }
      } catch {
        logger.debug(`community: tracker scrape failed — ${tracker}`);
      }
    }

    const targets = Array.from(new Set([
      ...trackerList,
      ...config.seeds,
      ...store.listPeers(Math.min(20, config.maxPeers)).map((peer) => peer.baseUrl),
    ]));
    for (const baseUrl of targets) {
      try {
        const peer = await fetchNodeInfo(baseUrl);
        if (closed) return;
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
        if (closed) return;
        for (const candidate of rawPeers.slice(0, 20)) {
          const url = candidate && typeof candidate === 'object'
            ? String((candidate as Record<string, unknown>).baseUrl ?? '')
            : '';
          if (!url || cleanBaseUrl(url) === config.publicBaseUrl) continue;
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
    if (closed) return;
    store.prunePeers(now(), config.recordTtlMs);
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

  function selfAnnounce(): CommunityAnnounce | null {
    if (closed || !config.enabled || !config.publicBaseUrl || !instancePrivateKeyEnc || !options.authSecret) {
      return null;
    }
    return signAnnounce({
      instanceId,
      baseUrl: config.publicBaseUrl,
      publicKey,
      version: appVersion,
      schemaVersion,
      capabilities: CAPABILITIES,
      timestamp: now(),
      nonce: newNonce(),
      ttl: config.recordTtlMs,
    }, instancePrivateKeyEnc, options.authSecret);
  }

  async function receiveAnnounce(value: unknown): Promise<{ accepted: number; rejected: number }> {
    if (closed) return { accepted: 0, rejected: 1 };
    const record = verifyAnnounce(value, now());
    if (!record || record.instanceId === instanceId || record.baseUrl === config.publicBaseUrl) {
      return { accepted: 0, rejected: 1 };
    }
    try {
      const remote = await fetchNodeInfo(record.baseUrl);
      if (closed || remote.instanceId !== record.instanceId || remote.publicKey !== record.publicKey) {
        return { accepted: 0, rejected: 1 };
      }
    } catch {
      return { accepted: 0, rejected: 1 };
    }
    const nonceHash = createHash('sha256').update(record.nonce).digest('hex');
    if (!store.addSeen(nonceHash, record.instanceId, record.instanceId, now() + config.recordTtlMs)) {
      return { accepted: 0, rejected: 1 };
    }
    store.upsertAnnouncement(record, now());
    return { accepted: 1, rejected: 0 };
  }

  async function trackerUrls(): Promise<string[]> {
    const urls = new Set(config.trackers);
    if (config.trackersUrl) {
      try {
        const value = await network.fetchJson(config.trackersUrl, {}, 65_536);
        const candidates = Array.isArray(value)
          ? value
          : value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).trackers)
            ? (value as Record<string, unknown>).trackers as unknown[]
            : [];
        for (const item of candidates.slice(0, 50)) {
          const url = typeof item === 'string'
            ? item
            : item && typeof item === 'object'
              ? String((item as Record<string, unknown>).baseUrl ?? (item as Record<string, unknown>).url ?? '')
              : '';
          const clean = cleanBaseUrl(url);
          if (clean && httpsUrl(clean)) urls.add(clean);
        }
        store.setMeta('tracker_list_cache', JSON.stringify(Array.from(urls)));
        store.setMeta('tracker_list_fetched_at', String(now()));
      } catch {
        try {
          const cached = JSON.parse(store.getMeta('tracker_list_cache') || '[]') as unknown;
          if (Array.isArray(cached)) {
            for (const item of cached) {
              const clean = cleanBaseUrl(String(item ?? ''));
              if (clean && httpsUrl(clean)) urls.add(clean);
            }
          }
        } catch {
          /* ignore malformed tracker cache */
        }
      }
    }
    return Array.from(urls).slice(0, 50);
  }

  function httpsUrl(value: string): boolean {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }

  function clampInt(value: unknown, fallback: number, min: number, max: number): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.min(Math.max(parsed, min), max) : fallback;
  }

  function sanitizeConfig(input: Partial<CommunityRuntimeConfig>): CommunityRuntimeConfig {
    const rawSeeds = Array.isArray(input.seeds) ? input.seeds : config.seeds;
    const seeds = Array.from(new Set(rawSeeds
      .map((value) => cleanBaseUrl(String(value ?? '')))
      .filter((value) => value && httpsUrl(value)))).slice(0, 20);
    const rawTrackers = Array.isArray(input.trackers) ? input.trackers : config.trackers;
    const trackers = Array.from(new Set(rawTrackers
      .map((value) => cleanBaseUrl(String(value ?? '')))
      .filter((value) => value && httpsUrl(value)))).slice(0, 50);
    const rawTrackersUrl = input.trackersUrl !== undefined
      ? cleanBaseUrl(String(input.trackersUrl ?? ''))
      : config.trackersUrl;
    if (rawTrackersUrl && !httpsUrl(rawTrackersUrl)) {
      throw new CommunityError('trackerlist 地址必须使用 HTTPS', 400, 'input');
    }
    const rawBase = input.publicBaseUrl !== undefined
      ? cleanBaseUrl(String(input.publicBaseUrl ?? ''))
      : config.publicBaseUrl;
    if (rawBase && !httpsUrl(rawBase)) throw new CommunityError('对外地址必须使用 HTTPS', 400, 'input');
    return {
      enabled: typeof input.enabled === 'boolean' ? input.enabled : config.enabled,
      seeds,
      trackers,
      trackersUrl: rawTrackersUrl,
      publicBaseUrl: rawBase,
      gossipIntervalMs: clampInt(
        input.gossipIntervalMs, config.gossipIntervalMs, 30_000, 3_600_000,
      ),
      publishIntervalMs: clampInt(
        input.publishIntervalMs, config.publishIntervalMs, 30_000, 3_600_000,
      ),
      recordTtlMs: clampInt(input.recordTtlMs, config.recordTtlMs, 3_600_000, 2_592_000_000),
      maxPeers: clampInt(input.maxPeers, config.maxPeers, 10, 200),
    };
  }

  const service: CommunityService = {
    info,
    listPeers: () => store.listPeers(config.maxPeers),
    async announcePeer(baseUrl) {
      const clean = cleanBaseUrl(baseUrl);
      if (!clean || clean === config.publicBaseUrl) return;
      store.upsertPeer(await fetchNodeInfo(clean), now());
    },
    selfAnnounce,
    receiveAnnounce,
    listAnnouncements: () => store.listAnnouncements(COMMUNITY_SWARM, Math.min(50, config.maxPeers), now()),
    trackerUrls,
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
          Number(record.timestamp), now() + config.recordTtlMs,
        );
        void sendToPeers('/api/community/ingest', { records: [record] });
      }
      store.setConsent(ownerRef, dataset, false, 'off', now());
    },
    ingest,
    feed(dataset, limit) {
      return store.listFeed(dataset, Math.min(Math.max(1, limit), 100), now());
    },
    config: configSnapshot,
    updateConfig(input) {
      if (closed) throw new CommunityError('社区模块已关闭', 503, 'internal');
      config = sanitizeConfig(input);
      store.setConfig(config);
      restartTimers();
      if (config.enabled) {
        void gossipNow();
        void publishNow();
      }
      return configSnapshot();
    },
    publishNow,
    gossipNow,
  };

  const routes = createCommunityRoutes(service, options.identity, options.writeGuard, options.adminGuard);

  let gossipTimer: NodeJS.Timeout | undefined;
  let publishTimer: NodeJS.Timeout | undefined;

  function restartTimers(): void {
    if (gossipTimer) clearInterval(gossipTimer);
    if (publishTimer) clearInterval(publishTimer);
    gossipTimer = undefined;
    publishTimer = undefined;
    if (!config.enabled) return;
    gossipTimer = setInterval(() => void gossipNow(), config.gossipIntervalMs);
    publishTimer = setInterval(() => void publishNow(), config.publishIntervalMs);
    gossipTimer.unref();
    publishTimer.unref();
  }

  restartTimers();
  if (config.enabled) {
    queueMicrotask(() => {
      void gossipNow();
      void publishNow();
    });
  }

  return {
    router: routes.router,
    meRouter: routes.meRouter,
    adminRouter: routes.adminRouter,
    wellKnownRouter: routes.wellKnownRouter,
    info,
    config: configSnapshot,
    updateConfig: service.updateConfig,
    gossipNow,
    publishNow,
    close() {
      closed = true;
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
