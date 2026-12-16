import type {
  CommunityAnnounce,
  CommunityDataset,
  CommunityFeedItem,
  CommunityNodeInfo,
  CommunityPeer,
  CommunityRuntimeConfig,
  CommunityScope,
  CommunityShareSettings,
} from './types.js';

export interface CommunityPrincipal {
  /** Opaque local user reference; community module never interprets it. */
  id: string;
}

export interface LibraryChange {
  kind: 'favorite' | 'history';
  seriesId: string;
  op: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  cursor: number;
  serverTime: number;
}

export interface CommunityIdentityPort {
  fromRequest(req: unknown): CommunityPrincipal | undefined;
}

export interface CommunityLibraryPort {
  readChanges(
    principal: CommunityPrincipal,
    kinds: Array<'favorite' | 'history'>,
    afterCursor: number,
    limit: number,
  ): Promise<LibraryChange[]>;
}

export interface CommunityWriteGuardPort {
  verify(req: unknown): Promise<void>;
}

export interface CommunityLoggerPort {
  info(message: string): void;
  warn(message: string): void;
  debug(message: string): void;
}

export interface CommunityNetworkPort {
  fetchJson(url: string, init?: RequestInit, maxBytes?: number): Promise<unknown>;
}

export interface CommunityOptions {
  enabled: boolean;
  dbFile: string;
  authSecret?: string;
  appVersion?: string;
  schemaVersion?: string;
  instanceId?: string;
  publicBaseUrl?: string;
  seeds: string[];
  trackers: string[];
  trackersUrl?: string;
  gossipIntervalMs: number;
  publishIntervalMs: number;
  maxPeers: number;
  recordTtlMs: number;
  identity: CommunityIdentityPort;
  library?: CommunityLibraryPort;
  writeGuard: CommunityWriteGuardPort;
  adminGuard: import('express').RequestHandler;
  logger: CommunityLoggerPort;
  network?: CommunityNetworkPort;
  now?: () => number;
}

export interface CommunityService {
  info(): CommunityNodeInfo;
  listPeers(): CommunityPeer[];
  announcePeer(baseUrl: string): Promise<void>;
  selfAnnounce(): CommunityAnnounce | null;
  receiveAnnounce(value: unknown): Promise<{ accepted: number; rejected: number }>;
  listAnnouncements(): CommunityAnnounce[];
  trackerUrls(): Promise<string[]>;
  getShareSettings(principal: CommunityPrincipal): CommunityShareSettings;
  updateConsent(
    principal: CommunityPrincipal,
    dataset: CommunityDataset,
    enabled: boolean,
    scope: CommunityScope,
    alias: string,
  ): Promise<void>;
  setAlias(principal: CommunityPrincipal, alias: string): void;
  setSelection(principal: CommunityPrincipal, dataset: CommunityDataset, seriesIds: string[]): void;
  revoke(principal: CommunityPrincipal, dataset: CommunityDataset): Promise<void>;
  ingest(records: unknown[]): { accepted: number; rejected: number };
  feed(dataset: CommunityDataset | undefined, limit: number): CommunityFeedItem[];
  config(): CommunityRuntimeConfig;
  updateConfig(input: Partial<CommunityRuntimeConfig>): CommunityRuntimeConfig;
  publishNow(): Promise<void>;
  gossipNow(): Promise<void>;
}

export interface CommunityModule {
  router: import('express').Router;
  meRouter: import('express').Router;
  adminRouter: import('express').Router;
  wellKnownRouter: import('express').Router;
  info(): CommunityNodeInfo;
  config(): CommunityRuntimeConfig;
  updateConfig(input: Partial<CommunityRuntimeConfig>): CommunityRuntimeConfig;
  gossipNow(): Promise<void>;
  publishNow(): Promise<void>;
  close(): void;
}

export type { CommunityDataset, CommunityPeer };
