import { pinia } from '../stores/pinia';
import { useSettingsStore } from '../stores/settings';

export interface AuthUser {
  id: string;
  username: string;
  role: 'user' | 'admin';
  totpEnabled: boolean;
}

export interface MeResponse {
  user: AuthUser;
  csrfToken: string;
  totp: { enabled: boolean; available: boolean };
}

export interface LibrarySyncItem {
  kind: 'favorite' | 'history';
  seriesId: string;
  payload?: string;
  deletedAt?: number | null;
  updatedAt?: number;
  /** Per-device monotonically increasing outbox sequence for idempotent writes. */
  seq?: number;
}

export interface LibraryEventInput {
  seq: number;
  kind: 'favorite' | 'history';
  seriesId: string;
  payload?: string;
  deletedAt?: number | null;
  clientUpdatedAt?: number;
}

export interface LibraryEventRow extends LibraryEventInput {
  deviceId: string;
  serverSeq: number;
  op: 'upsert' | 'delete';
  serverTime: number;
}

export interface LibraryPullResponse {
  unchanged?: boolean;
  hash?: string;
  serverSeq?: number;
  version?: number;
  items: Array<{
    kind: 'favorite' | 'history';
    seriesId: string;
    payload: string;
    updatedAt: number;
    deletedAt: number | null;
    conflict?: boolean;
  }>;
  events?: LibraryEventRow[];
  serverTime: number;
}

export interface MigrationStatus {
  current: string;
  applied: string[];
  pending: string[];
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export interface CommunityShareItem {
  ownerRef: string;
  dataset: 'library.favorite' | 'library.history';
  enabled: boolean;
  scope: 'off' | 'all' | 'selected';
  alias: string;
  subjectId: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommunityShareSettings {
  available: boolean;
  enabled: boolean;
  alias: string;
  items: CommunityShareItem[];
}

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

export interface CommunityInstance {
  instanceId: string;
  baseUrl: string;
  version: string;
  schemaVersion: string;
  capabilities: string[];
  lastSeen: number;
}

export interface CommunityFeedItem {
  instanceId: string;
  subjectId: string;
  dataset: 'library.favorite' | 'library.history';
  kind: 'favorite' | 'history';
  seriesId: string;
  title: string;
  cover: string;
  source: string;
  bucketedAt: string;
  op: 'upsert' | 'delete';
  timestamp: number;
}

function baseUrl(): string {
  const settings = useSettingsStore(pinia);
  if (settings.mode !== 'bff') throw new Error('账号功能仅支持 BFF 模式');
  return settings.apiBase.replace(/\/$/, '');
}

async function request<T>(path: string, init: RequestInit = {}, csrfToken?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (csrfToken) headers['x-csrf-token'] = csrfToken;
  const response = await fetch(`${baseUrl()}/api${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
  const body = (await response.json().catch(() => null)) as
    | { error?: { message?: string }; [key: string]: unknown }
    | null;
  if (!response.ok) throw new Error(body?.error?.message ?? `请求失败（${response.status}）`);
  return body as T;
}

function post<T>(path: string, body: unknown, csrfToken?: string): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }, csrfToken);
}

export const authApi = {
  register(username: string, password: string): Promise<MeResponse> {
    return post('/auth/register', { username, password });
  },
  loginPassword(username: string, password: string): Promise<MeResponse> {
    return post('/auth/login/password', { username, password });
  },
  loginTotp(username: string, code: string): Promise<MeResponse> {
    return post('/auth/login/totp', { username, code });
  },
  me(csrfToken?: string): Promise<MeResponse> {
    return request('/auth/me', {}, csrfToken);
  },
  logout(csrfToken?: string): Promise<{ ok: boolean }> {
    return post('/auth/logout', {}, csrfToken);
  },
  totpSetup(csrfToken: string): Promise<{ secret: string; uri: string }> {
    return post('/auth/totp/setup', {}, csrfToken);
  },
  totpEnable(code: string, csrfToken: string): Promise<{ ok: boolean }> {
    return post('/auth/totp/enable', { code }, csrfToken);
  },
  totpDisable(csrfToken: string): Promise<{ ok: boolean }> {
    return post('/auth/totp/disable', {}, csrfToken);
  },
  pullLibrary(
    deviceId: string,
    since = 0,
    version?: number,
    hash?: string,
    serverSeq?: number,
    localHash?: string,
  ): Promise<LibraryPullResponse> {
    const parts = [`deviceId=${encodeURIComponent(deviceId)}`];
    if (hash) {
      parts.push(`hash=${encodeURIComponent(hash)}`);
      if (serverSeq !== undefined) parts.push(`serverSeq=${serverSeq}`);
    } else if (version !== undefined) {
      parts.push(`version=${encodeURIComponent(String(version))}`);
    } else {
      parts.push(`since=${since}`, 'events=1');
    }
    if (localHash) parts.push(`localHash=${encodeURIComponent(localHash)}`);
    return request(`/me/library?${parts.join('&')}`);
  },
  pushLibrary(
    deviceId: string,
    items: LibrarySyncItem[],
    csrfToken: string,
    events: LibraryEventInput[] = [],
    baseVersion?: number,
    baseHash?: string,
  ): Promise<{
    ok: boolean;
    count: number;
    events: number;
    version: number;
    deviceSeq?: number;
    serverSeq?: number;
    hash?: string;
    serverTime: number;
  }> {
    return post('/me/library', { deviceId, items, events, baseVersion, baseHash }, csrfToken);
  },
  communityShare(csrfToken?: string): Promise<CommunityShareSettings> {
    return request('/me/community-share', {}, csrfToken);
  },
  communityConsent(
    dataset: 'library.favorite' | 'library.history',
    enabled: boolean,
    scope: 'off' | 'all' | 'selected',
    alias: string,
    csrfToken: string,
  ): Promise<CommunityShareSettings> {
    return post('/me/community-share/consent', { dataset, enabled, scope, alias }, csrfToken);
  },
  communityAlias(alias: string, csrfToken: string): Promise<{ ok: boolean }> {
    return post('/me/community-share/alias', { alias }, csrfToken);
  },
  communityRevoke(
    dataset: 'library.favorite' | 'library.history',
    csrfToken: string,
  ): Promise<CommunityShareSettings> {
    return post('/me/community-share/revoke', { dataset }, csrfToken);
  },
  adminCommunityConfig(): Promise<CommunityRuntimeConfig> {
    return request('/admin/community-config');
  },
  saveCommunityConfig(
    input: Partial<CommunityRuntimeConfig>,
    csrfToken: string,
  ): Promise<CommunityRuntimeConfig> {
    return post('/admin/community-config', input, csrfToken);
  },
  communityInstances(): Promise<{ self: CommunityInstance; items: CommunityInstance[] }> {
    return request('/community/instances');
  },
  communityFeed(dataset?: string, limit = 50): Promise<{ items: CommunityFeedItem[] }> {
    const query = new URLSearchParams({ limit: String(limit) });
    if (dataset) query.set('dataset', dataset);
    return request(`/community/feed?${query.toString()}`);
  },
  adminUsers(): Promise<{ items: AuthUser[] }> {
    return request('/admin/users');
  },
  adminDeleteUser(userId: string, csrfToken: string): Promise<{ ok: boolean }> {
    return request(`/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }, csrfToken);
  },
  adminMigrations(): Promise<MigrationStatus> {
    return request('/admin/migrations');
  },
  runMigrations(csrfToken: string): Promise<MigrationResult> {
    return post('/admin/migrations/run', {}, csrfToken);
  },
  adminUserLibrary(userId: string): Promise<{ items: LibrarySyncItem[] }> {
    return request(`/admin/users/${encodeURIComponent(userId)}/library`);
  },
  adminDelete(userId: string, kind: string, seriesId: string, csrfToken: string): Promise<{ ok: boolean }> {
    return request(
      `/admin/users/${encodeURIComponent(userId)}/library/${encodeURIComponent(kind)}/${encodeURIComponent(seriesId)}`,
      { method: 'DELETE' },
      csrfToken,
    );
  },
};
