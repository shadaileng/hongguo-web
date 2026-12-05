import { gzipSync } from 'node:zlib';
import { signedValues, type SignedHttpInit, type SignedRequester } from './client.js';
import type { PlaybackDevice, PlaybackIdentity } from './device.js';
import { signPlaybackV5 } from './v5.js';

const SERIES_FIELDS_API =
  'https://api5-normal-sinfonlineb.fqnovel.com/reading/distribution/book_pack_fields/select_panel_series/v1/';
const SERIES_PLAN_API = 'https://api5-normal.fqnovel.com/reading/bookapi/plan/v';
const SERIES_PLAN_UA =
  'com.phoenix.read/74732 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3)';
const SERIES_FIELDS_UA = 'okhttp/4.12.0';
const DEFAULT_TIMEOUT_MS = 9000;
const MAX_IDS = 20;
const REQ_FIELDS = ['episode_cnt', 'series_title', 'series_cover', 'series_status'] as const;
const NUMERIC_ID = /^\d{1,30}$/;

export interface SeriesFieldsRequest {
  url: string;
  init: SignedHttpInit;
}

export interface SignedSeriesFieldsEntry {
  seriesId: string;
  title?: string;
  cover?: string;
  episodeCount?: number;
  seriesStatus?: number | null;
}

export interface SignedSeriesFieldsOptions {
  device: PlaybackDevice;
  requester: SignedRequester;
  now?: () => number;
  timeoutMs?: number;
}

export interface SignedSeriesFieldsClient {
  fetchSeriesFields(
    seriesIds: readonly string[],
    options?: { signal?: AbortSignal },
  ): Promise<SignedSeriesFieldsEntry[]>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizedIds(seriesIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of seriesIds) {
    const value = String(id ?? '').trim();
    if (!NUMERIC_ID.test(value) || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
    if (result.length === MAX_IDS) break;
  }
  return result;
}

/**
 * Builds the signed V5 request for official series fields. `req_ids` must be
 * raw JSON number literals: 19-digit ids exceed Number.MAX_SAFE_INTEGER, so a
 * normal JSON.stringify of parsed numbers would silently change their values.
 */
export function buildSeriesFieldsRequest(input: {
  seriesIds: readonly string[];
  identity: PlaybackIdentity;
  now: number;
}): SeriesFieldsRequest {
  const ids = normalizedIds(input.seriesIds);
  if (!ids.length) throw new Error('INVALID_SERIES_ID');
  const bodyText =
    `{"book_pack_channel":"select_panel_series","req_ids":[${ids.join(',')}],` +
    `"req_fields":${JSON.stringify(REQ_FIELDS)}}`;
  const body = gzipSync(Buffer.from(bodyText));
  const signed = signPlaybackV5({
    base: SERIES_FIELDS_API,
    values: signedValues(input.identity, 'preload'),
    body,
    now: input.now,
    field21: 312,
  });
  return {
    url: signed.url,
    init: {
      method: 'POST',
      headers: {
        ...signed.headers,
        'User-Agent': SERIES_FIELDS_UA,
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
      },
      body,
    },
  };
}

/** Maps `data[seriesId].base_info` to entries, preserving only verified fields. */
export function parseSeriesFieldsResponse(payload: unknown): SignedSeriesFieldsEntry[] {
  const record = asRecord(payload);
  if (!record) throw new Error('INVALID_RESPONSE');
  if (Number(record.code ?? record.Code ?? 0) !== 0) throw new Error('BUSINESS_REJECTED');
  const data = asRecord(record.data);
  if (!data) throw new Error('INVALID_RESPONSE');

  const entries: SignedSeriesFieldsEntry[] = [];
  for (const [seriesId, value] of Object.entries(data)) {
    if (!NUMERIC_ID.test(seriesId)) continue;
    const base = asRecord(asRecord(value)?.base_info);
    if (!base) continue;
    const title = typeof base.series_title === 'string' ? base.series_title.trim() : '';
    const cover = typeof base.series_cover === 'string' && /^https?:\/\//i.test(base.series_cover)
      ? base.series_cover
      : '';
    const episodeCount = Number(base.episode_cnt);
    const seriesStatus = Number(base.series_status);
    entries.push({
      seriesId,
      ...(title ? { title } : {}),
      ...(cover ? { cover } : {}),
      ...(Number.isSafeInteger(episodeCount) && episodeCount >= 0 ? { episodeCount } : {}),
      ...(Number.isFinite(seriesStatus) ? { seriesStatus } : {}),
    });
  }
  if (!entries.length) throw new Error('EMPTY_RESPONSE');
  return entries;
}

/** Signed batch client for the official `select_panel_series` fields route. */
export function createSignedSeriesFieldsClient(
  options: SignedSeriesFieldsOptions,
): SignedSeriesFieldsClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async fetchSeriesFields(seriesIds, requestOptions) {
      const ids = normalizedIds(seriesIds);
      if (!ids.length) throw new Error('INVALID_SERIES_ID');
      const identity = requestOptions?.signal
        ? await options.device.get(requestOptions.signal)
        : await options.device.get();
      const route = buildSeriesFieldsRequest({ seriesIds: ids, identity, now: now() });
      const payload = await options.requester(
        route.url,
        route.init,
        timeoutMs,
        requestOptions?.signal,
      );
      return parseSeriesFieldsResponse(payload);
    },
  };
}

export interface SignedSeriesPlanEntry {
  seriesId: string;
  title: string;
  cover: string;
  episodeCount: number;
}

export interface SignedSeriesPlanClient {
  listSeriesPlan(
    seriesId: string,
    options?: { signal?: AbortSignal },
  ): Promise<SignedSeriesPlanEntry[]>;
}

export type SignedSeriesPlanOptions = SignedSeriesFieldsOptions;

/**
 * `GetPlanRequest` is serialized with snake_case names; its `source` property
 * becomes `from`. Using `source` here returns `101116 SERVICE_ERROR`.
 */
export function buildSeriesPlanRequest(input: {
  seriesId: string;
  identity: PlaybackIdentity;
  now: number;
}): SeriesFieldsRequest {
  const id = String(input.seriesId ?? '').trim();
  if (!NUMERIC_ID.test(id)) throw new Error('INVALID_SERIES_ID');
  const signed = signPlaybackV5({
    base: SERIES_PLAN_API,
    values: {
      ...signedValues(input.identity, 'preload'),
      scene: '10',
      from: 'series_short_play_info',
      book_id: id,
      filter_ids: id,
      is_horizontal_screen: 'false',
    },
    body: null,
    now: input.now,
  });
  return {
    url: signed.url,
    init: {
      method: 'GET',
      headers: { ...signed.headers, 'User-Agent': SERIES_PLAN_UA, Accept: 'application/json' },
    },
  };
}

/** Parses the `系列剧` cell returned by `getCommonPlan`. */
export function parseSeriesPlanResponse(payload: unknown): SignedSeriesPlanEntry[] {
  const record = asRecord(payload);
  if (!record) throw new Error('INVALID_RESPONSE');
  if (Number(record.code ?? record.Code ?? 0) !== 0) throw new Error('BUSINESS_REJECTED');
  const data = asRecord(record.data) ??
    (Array.isArray(record.data) ? record.data as unknown as Record<string, unknown> : null);
  if (!data) throw new Error('INVALID_RESPONSE');
  const cells = Object.values(data).map(asRecord).filter((cell): cell is Record<string, unknown> => Boolean(cell));
  const cell = cells.find((item) => Array.isArray(item.video_data));
  const rows = Array.isArray(cell?.video_data) ? cell.video_data : [];
  if (!rows.length) throw new Error('EMPTY_RESPONSE');

  const entries: SignedSeriesPlanEntry[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const item = asRecord(row);
    const seriesId = String(item?.series_id ?? '').trim();
    if (!NUMERIC_ID.test(seriesId) || seen.has(seriesId)) continue;
    seen.add(seriesId);
    const title = typeof item?.title === 'string' ? item.title.trim() : '';
    const cover = typeof item?.cover === 'string' && /^https?:\/\//i.test(item.cover) ? item.cover : '';
    const episodeCount = Number(item?.episode_cnt);
    entries.push({
      seriesId,
      title,
      cover,
      episodeCount: Number.isSafeInteger(episodeCount) && episodeCount >= 0 ? episodeCount : 0,
    });
  }
  if (!entries.length) throw new Error('EMPTY_RESPONSE');
  return entries;
}

/** Signed client for the official series-season list (`getCommonPlan`). */
export function createSignedSeriesPlanClient(
  options: SignedSeriesPlanOptions,
): SignedSeriesPlanClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async listSeriesPlan(seriesId, requestOptions) {
      const id = String(seriesId ?? '').trim();
      if (!NUMERIC_ID.test(id)) throw new Error('INVALID_SERIES_ID');
      const identity = requestOptions?.signal
        ? await options.device.get(requestOptions.signal)
        : await options.device.get();
      const route = buildSeriesPlanRequest({ seriesId: id, identity, now: now() });
      const payload = await options.requester(
        route.url,
        route.init,
        timeoutMs,
        requestOptions?.signal,
      );
      return parseSeriesPlanResponse(payload);
    },
  };
}
