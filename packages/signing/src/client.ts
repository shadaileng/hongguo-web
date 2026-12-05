import { gzipSync } from 'node:zlib';
import { isPublicMediaUrl, normalizeVid } from '@hongguo/core';
import type { PlaybackIdentity, PlaybackDevice } from './device.js';
import { signPlayer } from './signature.js';
import { signPlaybackV5 } from './v5.js';

const VIDEO_API = 'https://api5-normal-sinfonlineb.fqnovel.com/novel/player/multi_video_model/v1/';
const VIDEO_TAB_API =
  'https://api5-normal-sinfonlineb.fqnovel.com/reading/bookapi/video_tab/multi_video_model/v1/';
const PLAYER_API = 'https://api5-normal-sinfonlineb.fqnovel.com/novel/player/multi_video_model/player/v1';
const PLAYER_API_A = PLAYER_API.replace('sinfonlineb.', 'sinfonlinea.');
const PRELOAD_API = 'https://reading.snssdk.com/novel/player/multi_video_model/preload/v1';
const API_PRELOAD_PATH = '/novel/player/multi_video_model/preload/v1';
const LEGACY_VIDEO_UA =
  'com.phoenix.read/71532 (Linux; U; Android 9; SM-N9860; Build/PQ3A.190705.10241111;tt-ok/3.12.13.20)';
const MODEL_APIS = [
  'https://api5-normal-sinfonlinea.fqnovel.com/novel/player/video_model/v1/',
  'https://api5-normal-sinfonlinec.fqnovel.com/novel/player/video_model/v1/',
];
const ALLOWED_API_HOSTS = new Set([
  'api5-normal.fqnovel.com',
  'api5-normal-sinfonlineb.fqnovel.com',
  'api5-normal-sinfonlinea.fqnovel.com',
  'api5-normal-sinfonlinec.fqnovel.com',
  'reading.snssdk.com',
]);
const PLAYER_UA =
  'com.phoenix.read/73932 (Linux; U; Android 12; zh_CN_#Hans; PGT-AN10; Build/V417IR;tt-ok/3.12.13.20)';
const LEGACY_UA =
  'com.phoenix.read/74332 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3; Cronet/TTNetVersion:04657795 2026-01-23 QuicVersion:c67e9834 2025-09-08)';
const PRELOAD_UA = 'okhttp/4.12.0';
const CONTENT_TYPE = '1004';
const MEDIA_HOST = /(?:^|\.)(?:qznovelvod|fqnovelvod|douyinvod)\.com$/i;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 7000;

const LEGACY_DEVICE: Record<string, string> = {
  ac: 'wifi',
  channel: 'update_64',
  aid: '8662',
  app_name: 'novelread',
  version_code: '74332',
  version_name: '7.4.3.32',
  device_platform: 'android',
  os: 'android',
  ssmix: 'a',
  device_type: '25053RT47C',
  device_brand: 'Redmi',
  language: 'zh',
  os_api: '36',
  os_version: '16',
  manifest_version_code: '74332',
  resolution: '1280*2772',
  dpi: '520',
  update_version_code: '74332',
  host_abi: 'arm64-v8a',
  dragon_device_type: 'phone',
  pv_player: '74332',
  compliance_status: '0',
  need_personal_recommend: '1',
  player_so_load: '1',
  is_android_pad_screen: '0',
};

const API_COMMON_QUERY: Record<string, string> = {
  ac: 'wifi',
  channel: 'oppo_8662_64',
  aid: '8662',
  app_name: 'novelread',
  version_code: '71532',
  version_name: '7.1.5.32',
  device_platform: 'android',
  os: 'android',
  ssmix: 'a',
  device_type: 'SM-N9860',
  device_brand: 'Samsung',
  language: 'zh',
  os_api: '28',
  os_version: '9',
  manifest_version_code: '71532',
  resolution: '900*1600',
  dpi: '320',
  update_version_code: '71532',
  host_abi: 'arm64-v8a',
  dragon_device_type: 'pad',
  pv_player: '71532',
  compliance_status: '0',
  need_personal_recommend: '1',
  player_so_load: '1',
  is_android_pad_screen: '0',
  rom_version: 'PQ3A.190705.10241111+release-keys',
};

export interface SignedHttpInit {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: Buffer;
}

export type SignedRequester = (
  url: string,
  init: SignedHttpInit,
  timeoutMs: number,
  signal?: AbortSignal,
) => Promise<unknown>;

export interface SignedPlayOption {
  url: string;
  vid: string;
  quality: string;
  codec: string;
  width: number | null;
  height: number | null;
  /** Raw `spade_a` token; key derivation and CENC decryption belong to Phase 2 M2. */
  spadeA: string | null;
  source: 'api';
}

export interface SignedPlaybackClient {
  fetchPlayOptions(vid: string, options?: { signal?: AbortSignal }): Promise<SignedPlayOption[]>;
}

export interface SignedPlaybackOptions {
  device: PlaybackDevice;
  requester: SignedRequester;
  now?: () => number;
  timeoutMs?: number;
  /** Minimum gap between signed playback attempts; mirrors upstream 1s pacing. */
  minIntervalMs?: number;
  /** Minimum age before the identity may be rotated; mirrors upstream 30s. */
  identityResetAfterMs?: number;
  /** Failed attempts before rotating the identity for the next call. */
  emptyRoundsToRotate?: number;
  /** Injectable for offline tests. */
  sleep?: (ms: number) => Promise<void>;
}

function pythonUrlEncode(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([key, value]) => {
      const encode = (item: string): string =>
        encodeURIComponent(item).replace(/[!'()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
      return `${encode(key)}=${encode(value)}`;
    })
    .join('&');
}

export function signedValues(
  identity: PlaybackIdentity,
  profile: 'player' | 'preload' | 'video-tab',
  vid?: string,
): Record<string, string> {
  const common = {
    aid: '8662',
    app_name: 'novelread',
    iid: identity.iid,
    cdid: identity.cdid,
    device_id: identity.device_id,
    channel: profile === 'preload' ? 'update_64' : 'vivo_8662_64',
    version_code: profile === 'preload' ? '74532' : '74332',
    version_name: profile === 'preload' ? '7.4.5.32' : '7.4.3.32',
    update_version_code: profile === 'preload' ? '74532' : '74332',
    device_platform: 'android',
    device_type: profile === 'preload' ? '25053RT47C' : 'PGT-AN10',
    os_version: profile === 'preload' ? '16' : '12',
  };
  if (profile === 'video-tab') {
    return {
      ...common,
      video_id: String(vid ?? ''),
      video_id_type: '0',
      device_level: '1',
      need_all_video_definition: '1',
      need_mp4_align: '0',
      use_os_player: '0',
      video_platform: '1024',
      source: '0',
      from_video_id: '',
    };
  }
  if (profile === 'player') return common;
  return {
    ...common,
    manifest_version_code: '74532',
    os: 'android',
    ssmix: 'a',
    device_brand: 'Redmi',
    os_api: '36',
    ac: 'wifi',
    language: 'zh',
    host_abi: 'arm64-v8a',
  };
}

function playerBody(vid: string, profile: 'player' | 'preload' | 'legacy'): Buffer {
  const bizParam =
    profile === 'preload'
      ? {
          detail_page_version: 0,
          device_level: 2,
          disable_digg_stat: false,
          disable_video_relate_book: false,
          need_all_video_definition: true,
          need_mp4_align: false,
          use_os_player: false,
          use_server_dns: false,
          video_platform: 1024,
        }
      : profile === 'legacy'
        ? {
            detail_page_version: 0,
            device_level: 1,
            disable_digg_stat: false,
            disable_video_relate_book: false,
            need_all_video_definition: true,
            need_mp4_align: false,
            use_os_player: false,
            use_server_dns: false,
            video_platform: 1024,
          }
        : {
            detail_page_version: 0,
            device_level: 3,
            disable_digg_stat: false,
            from_video_id: '',
            need_all_video_definition: true,
            need_mp4_align: false,
            source: 9,
            use_os_player: false,
            use_server_dns: false,
            video_platform: 3,
          };
  const payload =
    profile === 'preload' || profile === 'legacy'
      ? { biz_param: bizParam, mixed_video_id_map: { [CONTENT_TYPE]: [vid] }, dr_scene: profile }
      : { biz_param: bizParam, content_type: Number(CONTENT_TYPE), video_id: vid };
  return gzipSync(Buffer.from(JSON.stringify(payload)));
}

interface SignedRoute {
  id: string;
  url: string;
  init: SignedHttpInit;
}

function v5PostRoute(
  id: string,
  base: string,
  identity: PlaybackIdentity,
  vid: string,
  now: number,
  profile: 'player' | 'preload',
  userAgent: string,
): SignedRoute {
  const body = playerBody(vid, profile);
  const signed = signPlaybackV5({
    base,
    values: signedValues(identity, profile),
    body,
    now,
    ...(profile === 'preload' ? { field21: 312 } : {}),
  });
  return {
    id,
    url: signed.url,
    init: {
      method: 'POST',
      headers: {
        ...signed.headers,
        'User-Agent': userAgent,
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
      },
      body,
    },
  };
}

function videoTabRoute(identity: PlaybackIdentity, vid: string, now: number): SignedRoute {
  const signed = signPlaybackV5({
    base: VIDEO_TAB_API,
    values: signedValues(identity, 'video-tab', vid),
    body: null,
    now,
  });
  return {
    id: 'video_tab',
    url: signed.url,
    init: {
      method: 'GET',
      headers: { ...signed.headers, 'User-Agent': LEGACY_UA, Accept: 'application/json' },
    },
  };
}

function legacyRoute(identity: PlaybackIdentity, vid: string, now: number): SignedRoute {
  const ts = Math.floor(now / 1000);
  const query = pythonUrlEncode({
    ...LEGACY_DEVICE,
    device_id: identity.device_id,
    iid: identity.iid,
    cdid: identity.cdid,
    ts: String(ts),
    _rticket: String(now),
  });
  const body = playerBody(vid, 'legacy');
  const headers = signPlayer({ query, body, ts });
  return {
    id: 'legacy',
    url: `${VIDEO_API}?${query}`,
    init: {
      method: 'POST',
      headers: {
        ...headers,
        'User-Agent': LEGACY_UA,
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=UTF-8',
        'Content-Encoding': 'gzip',
        Connection: 'close',
      },
      body,
    },
  };
}

/** Upstream `apiCall` fallback: unsigned JSON POST with the old common query. */
function apiPreloadRoute(identity: PlaybackIdentity, vid: string, now: number): SignedRoute {
  const query = pythonUrlEncode({
    ...API_COMMON_QUERY,
    device_id: identity.device_id,
    iid: identity.iid,
    cdid: identity.cdid,
    _rticket: String(now),
  });
  const body = Buffer.from(
    JSON.stringify({
      biz_param: {
        detail_page_version: 0,
        device_level: 3,
        disable_digg_stat: false,
        need_all_video_definition: true,
        need_mp4_align: false,
        source: 9,
        use_os_player: false,
        use_server_dns: false,
        video_platform: 1024,
      },
      dr_scene: 'preload',
      mixed_video_id_map: { [CONTENT_TYPE]: [vid] },
    }),
  );
  return {
    id: 'api_preload',
    url: `https://api5-normal-sinfonlineb.fqnovel.com${API_PRELOAD_PATH}?${query}`,
    init: {
      method: 'POST',
      headers: {
        'User-Agent': LEGACY_VIDEO_UA,
        'Accept-Encoding': 'gzip',
        Accept: 'application/json; charset=utf-8,application/x-protobuf',
        'Content-Type': 'application/json; charset=utf-8',
        Host: 'api5-normal-sinfonlineb.fqnovel.com',
      },
      body,
    },
  };
}

/** Mirrors the upstream candidate route order: cheap GETs first, legacy fallbacks last. */
export function buildSignedRoutes(
  identity: PlaybackIdentity,
  vid: string,
  now: number,
): SignedRoute[] {
  return [
    v5PostRoute('preload_current', PRELOAD_API, identity, vid, now, 'preload', PRELOAD_UA),
    videoTabRoute(identity, vid, now),
    v5PostRoute('player_b', PLAYER_API, identity, vid, now, 'player', PLAYER_UA),
    v5PostRoute('player_a', PLAYER_API_A, identity, vid, now, 'player', PLAYER_UA),
    ...MODEL_APIS.map((base, index) =>
      v5PostRoute(`model_${index}`, base, identity, vid, now, 'player', PLAYER_UA),
    ),
    legacyRoute(identity, vid, now),
    apiPreloadRoute(identity, vid, now),
  ];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function collectModels(payload: unknown, vid: string): Record<string, unknown>[] {
  const data = asRecord(asRecord(payload)?.data) ?? {};
  const entries = asRecord(data[CONTENT_TYPE]) ?? asRecord(data.video_model_data) ?? data;
  const entry = asRecord(entries[vid]);
  const raw = entry?.video_model;
  let model: unknown = raw;
  if (typeof raw === 'string') {
    try {
      model = JSON.parse(raw) as unknown;
    } catch {
      model = null;
    }
  }
  const candidates = [model, asRecord(model)?.video_model, data.video_model, data];
  const models: Record<string, unknown>[] = [];
  for (const candidate of candidates) {
    const record = asRecord(candidate);
    if (!record) continue;
    const resolved = asRecord(record.video_model) ?? record;
    if (resolved.video_list) models.push(resolved);
  }
  return models;
}

function toOption(item: Record<string, unknown>, url: string, vid: string): SignedPlayOption {  const meta = asRecord(item.video_meta) ?? {};
  const number = (value: unknown): number | null => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };
  const quality = String(
    item.quality_desc ?? item.definition ?? meta.definition ?? item.height ?? item.vheight ?? '',
  );
  const width = number(item.vwidth ?? item.width ?? meta.vwidth ?? meta.width);
  const height = number(item.vheight ?? item.height ?? meta.vheight ?? meta.height);
  const spadeA = item.spade_a ?? asRecord(item.encrypt_info)?.spade_a;
  return {
    url,
    vid,
    quality: quality || (height ? `${height}p` : ''),
    codec: String(item.codec_type ?? meta.codec_type ?? '').toLowerCase(),
    width,
    height,
    spadeA: typeof spadeA === 'string' && spadeA ? spadeA : null,
    source: 'api',
  };
}

/** Parses signed API responses into playable options. Exported for offline tests. */
export function parseSignedPlayResponse(payload: unknown, vid: string): SignedPlayOption[] {
  const options: SignedPlayOption[] = [];
  const seen = new Set<string>();
  for (const model of collectModels(payload, vid)) {
    // Upstream shapes differ by route: legacy `video_model` nests `video_list`
    // as an object, the `preload` route returns it as a JSON string whose
    // `video_list` is an array. Accept both.
    const rawList = model.video_list;
    const items: unknown[] = Array.isArray(rawList)
      ? rawList
      : Object.values(asRecord(rawList) ?? {});
    for (const item of items) {
      const row = asRecord(item);
      if (!row) continue;
      const candidates: unknown[] = [
        row.main_url,
        row.backup_url,
        row.backup_url_1,
        ...(Array.isArray(row.backup_url_list) ? row.backup_url_list : []),
      ];
      for (const candidate of candidates) {
        if (typeof candidate !== 'string' || !candidate) continue;
        let media = candidate.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
        if (!isPublicMediaUrl(media) || !MEDIA_HOST.test(new URL(media).hostname)) continue;
        const option = toOption(row, media, vid);
        const key = `${option.url}|${option.spadeA ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        options.push(option);
      }
    }
  }
  return options;
}

/**
 * JSON numbers above 2^53 lose precision on `JSON.parse`. Upstream returns
 * `series_id`/`vid` as 19-digit numbers, so quote them in the raw text before
 * parsing (the same trick the upstream client uses).
 */
export function preserveLargeIntegers(text: string, fields: readonly string[]): string {
  if (!fields.length) return text;
  const names = fields.map((field) => field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp(`("(?:${names})"\\s*:\\s*)(-?\\d{16,})(?=\\s*[,}\\]])`, 'g');
  return text.replace(pattern, '$1"$2"');
}

export interface NodeSignedRequesterOptions {
  /** Fields returned as 16+ digit numbers that must stay exact strings. */
  preserveLargeIntegerFields?: readonly string[];
}

/**
 * Parses a raw playback model returned by the Python decode sidecar. Unlike the
 * HTTP API shape, `video_list` is an array here and each rendition carries its
 * metadata/encryption info inline.
 */
export function parseSdkPlayResponse(model: unknown, vid: string): SignedPlayOption[] {
  const record = asRecord(model);
  const rows = Array.isArray(record?.video_list) ? record.video_list : [];
  const options: SignedPlayOption[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const item = asRecord(row);
    if (!item) continue;
    const candidates: unknown[] = [
      item.main_url,
      item.backup_url,
      item.backup_url_1,
      ...(Array.isArray(item.backup_url_list) ? item.backup_url_list : []),
    ];
    for (const candidate of candidates) {
      if (typeof candidate !== 'string' || !candidate) continue;
      const media = candidate.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
      if (!isPublicMediaUrl(media) || !MEDIA_HOST.test(new URL(media).hostname)) continue;
      const option = toOption(item, media, vid);
      const key = `${option.url}|${option.spadeA ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push(option);
    }
  }
  return options;
}

/**
 * Default Node transport for signed API calls: HTTPS only, fixed hosts,
 * redirects disabled and a hard response-size bound. Signed query strings are
 * never logged.
 */
export function createNodeSignedRequester(
  options: NodeSignedRequesterOptions = {},
): SignedRequester {
  return async (url, init, timeoutMs, signal) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('BLOCKED');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('BLOCKED');
    if (!ALLOWED_API_HOSTS.has(parsed.hostname)) throw new Error('BLOCKED');
    const response = await fetch(parsed, {
      method: init.method,
      headers: init.headers,
      body: init.body ? new Uint8Array(init.body) : undefined,
      redirect: 'manual',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (response.status < 200 || response.status >= 300) throw new Error(`HTTP_${response.status}`);
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) throw new Error('RESPONSE_TOO_LARGE');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_RESPONSE_BYTES) throw new Error('RESPONSE_TOO_LARGE');
    if (buffer.length === 0) throw new Error('EMPTY_RESPONSE');
    try {
      const text = buffer.toString('utf8');
      const normalized = options.preserveLargeIntegerFields?.length
        ? preserveLargeIntegers(text, options.preserveLargeIntegerFields)
        : text;
      return JSON.parse(normalized) as unknown;
    } catch {
      throw new Error('INVALID_RESPONSE');
    }
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const IDENTITY_FAILURES = new Set(['EMPTY_RESPONSE', 'ETIMEDOUT', 'ECONNABORTED', 'BUSINESS_REJECTED']);

function errorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'UNKNOWN';
  const message = error.message;
  if (IDENTITY_FAILURES.has(message) || message === 'NO_COMPATIBLE_SOURCE') return message;
  return /^HTTP_\d+$/.test(message) ? message : 'UNKNOWN';
}

export function createSignedPlaybackClient(options: SignedPlaybackOptions): SignedPlaybackClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = options.sleep ?? delay;
  const minInterval = options.minIntervalMs ?? 1000;
  const resetAfter = options.identityResetAfterMs ?? 30_000;
  const roundsToRotate = options.emptyRoundsToRotate ?? 2;
  let readyAt = 0;
  let emptyRounds = 0;
  let lastResetAt = 0;
  let preferredRouteId = '';
  let queue: Promise<unknown> = Promise.resolve();

  interface AttemptResult {
    options: SignedPlayOption[];
    routeId: string;
  }

  async function attempt(identity: PlaybackIdentity, vid: string, signal?: AbortSignal): Promise<AttemptResult> {
    const routes = buildSignedRoutes(identity, vid, now());
    if (preferredRouteId) {
      const index = routes.findIndex((route) => route.id === preferredRouteId);
      if (index > 0) routes.unshift(routes.splice(index, 1)[0]!);
    }
    let lastError: unknown;
    for (const route of routes) {
      for (let retry = 0; retry < 2; retry++) {
        try {
          const payload = await options.requester(route.url, route.init, timeoutMs, signal);
          const record = asRecord(payload);
          const code = Number(record?.code ?? record?.Code ?? 0);
          if (!Number.isFinite(code) || code !== 0) throw new Error('BUSINESS_REJECTED');
          const parsed = parseSignedPlayResponse(payload, vid);
          if (parsed.length) return { options: parsed, routeId: route.id };
          lastError = new Error('NO_COMPATIBLE_SOURCE');
          break; // Response was valid but had no model for this vid; try next route.
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : '';
          if (message !== 'EMPTY_RESPONSE' || retry > 0) break;
          await sleep(250);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('SIGNED_PLAYBACK_FAILED');
  }

  async function perform(id: string, signal?: AbortSignal): Promise<SignedPlayOption[]> {
    const wait = readyAt - now();
    if (wait > 0) await sleep(wait);
    let lastError: unknown;
    try {
      for (let round = 0; round < 2; round++) {
        const identity = signal ? await options.device.get(signal) : await options.device.get();
        try {
          const result = await attempt(identity, id, signal);
          preferredRouteId = result.routeId;
          return result.options;
        } catch (error) {
          lastError = error;
          const code = errorCode(error);
          // Upstream rotates at most once per request and only after the
          // 30s cooldown has elapsed since the previous registration.
          if (round === 0 && code === 'EMPTY_RESPONSE' && now() - lastResetAt >= resetAfter) {
            options.device.reset();
            lastResetAt = now();
            emptyRounds = 0;
            continue;
          }
          break;
        }
      }
      throw lastError instanceof Error ? lastError : new Error('SIGNED_PLAYBACK_FAILED');
    } catch (error) {
      if (IDENTITY_FAILURES.has(errorCode(error))) {
        emptyRounds++;
        const code = errorCode(error);
        // Upstream rotates immediately on an explicit business refusal.
        if (code === 'BUSINESS_REJECTED' ||
            (emptyRounds >= roundsToRotate && now() - lastResetAt >= resetAfter)) {
          // Rotate for the next call, as upstream does after two empty rounds.
          options.device.reset();
          lastResetAt = now();
          emptyRounds = 0;
        }
      }
      throw error;
    } finally {
      readyAt = Math.max(readyAt, now() + minInterval);
    }
  }

  return {
    fetchPlayOptions(vid: string, requestOptions?: { signal?: AbortSignal }): Promise<SignedPlayOption[]> {
      const id = normalizeVid(vid);
      if (!id) return Promise.reject(new Error('INVALID_VID'));
      // Serialize attempts so identity rotation cannot race across callers.
      const run = queue.then(
        () => perform(id, requestOptions?.signal),
        () => perform(id, requestOptions?.signal),
      );
      queue = run.catch(() => {});
      return run;
    },
  };
}
