export type CommunityDataset = 'library.favorite' | 'library.history';
export type CommunityScope = 'off' | 'all' | 'selected';

export interface CommunityRuntimeConfig {
  enabled: boolean;
  seeds: string[];
  trackers: string[];
  trackersUrl: string;
  publicBaseUrl: string;
  gossipIntervalMs: number;
  publishIntervalMs: number;
  recordTtlMs: number;
  maxPeers: number;
}

export interface CommunityAnnounce {
  type: 'community.announce.v1';
  swarm: 'hongguo-community-v1';
  instanceId: string;
  baseUrl: string;
  publicKey: string;
  version: string;
  schemaVersion: string;
  capabilities: string[];
  timestamp: number;
  nonce: string;
  ttl: number;
  signature: string;
}

export interface CommunityPeer {
  instanceId: string;
  baseUrl: string;
  publicKey: string;
  version: string;
  schemaVersion: string;
  capabilities: string[];
  lastSeen: number;
}

export interface CommunityIdentityRecord {
  instanceId: string;
  ownerRef: string;
  subjectId: string;
  alias: string;
  publicKey: string;
  privateKeyEnc: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommunityConsent {
  ownerRef: string;
  dataset: CommunityDataset;
  enabled: boolean;
  scope: CommunityScope;
  alias: string;
  subjectId: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommunityShareSettings {
  available: boolean;
  enabled: boolean;
  alias: string;
  items: CommunityConsent[];
}

export interface LibraryRecordPayload {
  title?: string;
  cover?: string;
  source?: string;
  bucketedAt?: string;
}

export interface CommunityLibraryRecord {
  type: 'community.library.v1';
  dataset: CommunityDataset;
  instanceId: string;
  subjectId: string;
  publicKey: string;
  kind: 'favorite' | 'history';
  seriesId: string;
  op: 'upsert' | 'delete';
  payload: LibraryRecordPayload;
  cursor: number;
  timestamp: number;
  nonce: string;
  ttl: number;
  signature: string;
}

export interface CommunityRevokeRecord {
  type: 'community.revoke.v1';
  dataset: CommunityDataset;
  instanceId: string;
  subjectId: string;
  publicKey: string;
  timestamp: number;
  nonce: string;
  signature: string;
}

export type CommunityRecord = CommunityLibraryRecord | CommunityRevokeRecord;

export interface CommunityFeedItem {
  instanceId: string;
  subjectId: string;
  dataset: CommunityDataset;
  kind: 'favorite' | 'history';
  seriesId: string;
  title: string;
  cover: string;
  source: string;
  bucketedAt: string;
  op: 'upsert' | 'delete';
  timestamp: number;
}

export interface CommunityNodeInfo {
  name: 'hongguo-drama-web';
  protocol: 'hongguo-community-v1';
  instanceId: string;
  publicKey: string;
  version: string;
  schemaVersion: string;
  capabilities: string[];
  publicBaseUrl: string;
  peers: number;
}

export class CommunityError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = 'input') {
    super(message);
    this.name = 'CommunityError';
    this.status = status;
    this.code = code;
  }
}
