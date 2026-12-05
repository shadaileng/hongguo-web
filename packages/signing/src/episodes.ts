import { gzipSync } from 'node:zlib';
import { signedValues, type SignedHttpInit, type SignedRequester } from './client.js';
import type { PlaybackDevice, PlaybackIdentity } from './device.js';
import { signPlaybackV5 } from './v5.js';

/**
 * Signed App episode-list endpoints. The first route is the one used by the
 * upstream App detail request; the second is the documented preload variant and
 * stays as a fallback in case the gateway retires the first path.
 */
const EPISODE_LIST_APIS = [
  'https://api5-normal-sinfonlineb.fqnovel.com/novel/player/video_detail/v1/',
  'https://api5-normal-sinfonlineb.fqnovel.com/novel/player/multi_video_detail/preload/v1',
] as const;
const EPISODE_LIST_UA = 'okhttp/4.12.0';
const DEFAULT_TIMEOUT_MS = 9000;
const MAX_IDENTITY_ROUNDS = 3;
const RETRY_DELAY_MS = 250;
const VID_PATTERN = /^(?:\d{1,30}|v\d+_[A-Za-z0-9_-]{1,200})$/;

function isValidVid(value: string): boolean {
  return VID_PATTERN.test(value);
}

export interface EpisodeListRequest {
  url: string;
  init: SignedHttpInit;
}

export interface SignedEpisodeEntry {
  vid: string;
  index: number;
  title: string;
  cover: string;
  /** Upstream `disable_play === true`, or any episode outside the public list. */
  locked: boolean;
}

export interface SignedEpisodeList {
  seriesId: string;
  title: string;
  cover: string;
  intro: string;
  episodes: SignedEpisodeEntry[];
}

export interface SignedEpisodeListOptions {
  device: PlaybackDevice;
  requester: SignedRequester;
  now?: () => number;
  timeoutMs?: number;
  /** Injectable for offline retry tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface SignedEpisodeListClient {
  fetchEpisodeList(seriesId: string, options?: { signal?: AbortSignal }): Promise<SignedEpisodeList>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function httpsUrl(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\//i.test(text) ? text : '';
}

function detailBody(seriesId: string): Buffer {
  return gzipSync(
    Buffer.from(
      JSON.stringify({
        series_id: String(seriesId),
        biz_param: {
          caller_scene: 'single_col',
          detail_page_version: 0,
          from_video_id: '',
          need_all_video_definition: false,
          need_mp4_align: false,
          source: 4,
          video_id_type: 1,
        },
      }),
    ),
  );
}

function detailRoute(
  base: string,
  identity: PlaybackIdentity,
  seriesId: string,
  now: number,
): EpisodeListRequest {
  const body = detailBody(seriesId);
  const signed = signPlaybackV5({
    base,
    values: signedValues(identity, 'preload'),
    body,
    now,
    field21: 312,
  });
  return {
    url: signed.url,
    init: {
      method: 'POST',
      headers: {
        ...signed.headers,
        'User-Agent': EPISODE_LIST_UA,
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip',
      },
      body,
    },
  };
}

/** Builds every signed candidate for one series, in preference order. */
export function buildEpisodeListRoutes(input: {
  seriesId: string;
  identity: PlaybackIdentity;
  now: number;
}): EpisodeListRequest[] {
  return EPISODE_LIST_APIS.map((base) =>
    detailRoute(base, input.identity, input.seriesId, input.now),
  );
}

/** Primary signed episode-list request. Exported for offline signature tests. */
export function buildEpisodeListRequest(input: {
  seriesId: string;
  identity: PlaybackIdentity;
  now: number;
}): EpisodeListRequest {
  return buildEpisodeListRoutes(input)[0]!;
}

/**
 * Parses the signed detail payload into an ordered, de-duplicated episode list.
 * Mirrors the upstream client's integrity checks: matching series id, numeric
 * or tokenised vids, unique vids/indexes and a list at least as long as
 * `episode_cnt`.
 */
export function parseSignedEpisodeList(payload: unknown, seriesId: string): SignedEpisodeList {
  const record = asRecord(payload);
  if (!record) throw new Error('INVALID_RESPONSE');
  const code = Number(record.code ?? record.Code ?? 0);
  if (!Number.isFinite(code) || code !== 0) throw new Error('BUSINESS_REJECTED');

  const data = asRecord(record.data);
  // `video_detail/v1` returns `data.video_data`; the preload variant nests the
  // same object under `data[seriesId].video_data`.
  const byId = asRecord(data?.[String(seriesId)]);
  const detail =
    asRecord(data?.video_data) ??
    asRecord(byId?.video_data) ??
    (Array.isArray(byId?.video_list) ? byId : null);
  if (!detail) throw new Error('INVALID_RESPONSE');
  if (String(detail.series_id ?? '') !== String(seriesId)) throw new Error('SERIES_MISMATCH');

  const rows = Array.isArray(detail.video_list) ? detail.video_list : [];
  if (rows.length === 0) throw new Error('EMPTY_LIST');

  const requested = String(seriesId);
  const seenVids = new Set<string>();
  const seenIndexes = new Set<number>();
  const episodes: SignedEpisodeEntry[] = [];

  rows.forEach((row, position) => {
    const item = asRecord(row);
    if (!item) throw new Error('INVALID_RESPONSE');
    const vid = String(item.vid ?? '').trim();
    if (!isValidVid(vid) || seenVids.has(vid)) throw new Error('INVALID_RESPONSE');
    if (item.series_id != null && String(item.series_id) !== requested) {
      throw new Error('SERIES_MISMATCH');
    }
    const rawIndex = Number(item.vid_index);
    const index = Number.isSafeInteger(rawIndex) && rawIndex > 0 ? rawIndex : position + 1;
    if (seenIndexes.has(index)) throw new Error('INVALID_RESPONSE');
    seenVids.add(vid);
    seenIndexes.add(index);
    episodes.push({
      vid,
      index,
      title: typeof item.title === 'string' ? item.title : '',
      cover: httpsUrl(item.cover_url ?? item.series_cover),
      locked: item.disable_play === true,
    });
  });

  episodes.sort((a, b) => a.index - b.index);
  const announced = Number(detail.episode_cnt);
  if (Number.isSafeInteger(announced) && announced > episodes.length) {
    throw new Error('INCOMPLETE_LIST');
  }

  return {
    seriesId: requested,
    title:
      typeof detail.series_title === 'string' && detail.series_title
        ? detail.series_title
        : '未命名短剧',
    cover: httpsUrl(detail.series_cover ?? detail.cover_url),
    intro: typeof detail.series_intro === 'string' ? detail.series_intro.trim() : '',
    episodes,
  };
}

/**
 * Signed App detail client. A missing/empty response is an error, never a
 * successful empty list: the upstream gateway returns HTTP 200 + 0 bytes when
 * it blocks a request.
 */
export function createSignedEpisodeListClient(
  options: SignedEpisodeListOptions,
): SignedEpisodeListClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  return {
    async fetchEpisodeList(seriesId: string, requestOptions?: { signal?: AbortSignal }) {
      const id = String(seriesId ?? '').trim();
      if (!/^\d{1,30}$/.test(id)) throw new Error('INVALID_SERIES_ID');
      let lastError: unknown;
      // A gateway can refuse an anonymous identity wholesale. Retry with a
      // freshly registered device a bounded number of times before degrading.
      for (let attempt = 0; attempt < MAX_IDENTITY_ROUNDS; attempt++) {
        if (attempt > 0) {
          options.device.reset();
          await sleep(RETRY_DELAY_MS);
        }
        const identity = requestOptions?.signal
          ? await options.device.get(requestOptions.signal)
          : await options.device.get();
        const routes = buildEpisodeListRoutes({ seriesId: id, identity, now: now() });
        let retryable = false;
        for (const route of routes) {
          try {
            const payload = await options.requester(
              route.url,
              route.init,
              timeoutMs,
              requestOptions?.signal,
            );
            return parseSignedEpisodeList(payload, id);
          } catch (error) {
            lastError = error;
            const message = error instanceof Error ? error.message : '';
            if (message === 'BUSINESS_REJECTED') {
              retryable = true;
              break;
            }
            if (message === 'EMPTY_RESPONSE') retryable = true;
            // Malformed/mismatched data is authoritative for this identity.
            if (message === 'SERIES_MISMATCH') break;
          }
        }
        if (!retryable || attempt === MAX_IDENTITY_ROUNDS - 1) break;
      }
      throw lastError instanceof Error ? lastError : new Error('EPISODE_LIST_FAILED');
    },
  };
}
