import { findAppVid, type EpisodeListPort, type HongguoApi, type PlayQuery, type PlaySource } from '@hongguo/core';
import {
  createMediaProxy,
  createNodeDeviceRequester,
  createNodeSignedRequester,
  createPlaybackDevice,
  createSignedEpisodeListClient,
  createSignedPlaybackClient,
  createSignedCatalogClient,
  createSignedSearchClient,
  normalizeQuality,
  parseSdkPlayResponse,
  selectPlayOption,
  type MediaProxy,
  type Quality,
  type SignedPlayOption,
} from '@hongguo/signing';
import { createPythonDecoder, type PythonDecoder } from './python-decoder.js';

export interface SignedPlaybackBridgeOptions {
  enabled: boolean;
  warn?: (message: string) => void;
  debug?: (message: string) => void;
  pythonDecoderEnabled?: boolean;
  pythonBin?: string;
  pythonDecoder?: PythonDecoder;
}

/**
 * Signed backend pieces. The episode-list port must be injected when the base
 * service is constructed, so `createApp` builds the base after this bridge.
 */
export interface SignedPlaybackBridge {
  enabled: boolean;
  mediaProxy?: MediaProxy;
  episodeListPort?: EpisodeListPort;
  pythonDecoder?: PythonDecoder;
  wrap(base: HongguoApi): HongguoApi;
}

interface CachedPlaySource {
  source: PlaySource;
  expiresAt: number;
}

const PLAY_CACHE_TTL_MS = 45_000;
const PLAY_CACHE_MAX = 64;

function safeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  // Decoder failures arrive as "<CODE>:<ExceptionClass>"; both parts are
  // allow-listed so upstream text can never reach the log.
  return /^[A-Z][A-Z0-9_]{2,39}(?::[A-Za-z0-9_]{1,40})?$/.test(message) ? message : 'UNKNOWN';
}

/** Only echo ids that match the public shapes; never log arbitrary upstream text. */
function safeId(value: unknown): string {
  const text = String(value ?? '');
  return /^[A-Za-z0-9_-]{1,64}$/.test(text) ? text : '<redacted>';
}

let nextPlayRequestId = 1;

/** Maps a public `v1_*` token to the numeric App vid used by the SDK decoder. */
async function resolveDecodeVid(base: HongguoApi, query: PlayQuery): Promise<string | null> {
  const vid = String(query.vid ?? '');
  if (/^\d{1,30}$/.test(vid)) return vid;
  if (query.source && query.source !== 'hongguo') return null;
  if (!query.seriesId) return null;
  try {
    const detail = await base.getDetail(query.seriesId, { source: query.source });
    return findAppVid(detail, vid);
  } catch {
    return null;
  }
}

function toPlaySource(option: SignedPlayOption, vid: string, token: string, quality: Quality): PlaySource {
  return {
    // Browsers only ever see the opaque BFF token, never the signed CDN URL.
    url: `/api/media/${token}`,
    vid,
    quality: option.quality || quality,
    width: option.width,
    height: option.height,
    codec: option.codec || 'unknown',
    source: 'app',
    userAgent: null,
    referer: null,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
}

/**
 * Creates the signed App integration: episode-list completion plus signed
 * playback. Signed media is exposed through a Range-capable decrypting proxy;
 * any failure falls back to the existing public path so the MVP behaviour is
 * intact.
 */
export function createSignedPlaybackBridge(
  options: SignedPlaybackBridgeOptions,
): SignedPlaybackBridge {
  if (!options.enabled) {
    return { enabled: false, wrap: (base) => base };
  }

  const device = createPlaybackDevice(createNodeDeviceRequester());
  const requester = createNodeSignedRequester();
  const mediaProxy = createMediaProxy();
  const signed = createSignedPlaybackClient({ device, requester });
  // Detail ids are 19-digit numbers; keep them exact strings before JSON.parse.
  const episodeRequester = createNodeSignedRequester({
    preserveLargeIntegerFields: ['series_id', 'vid'],
  });
  const episodeList = createSignedEpisodeListClient({ device, requester: episodeRequester });
  const searchClient = createSignedSearchClient({ device, requester });
  const catalogClient = createSignedCatalogClient({ requester });
  const warn = options.warn ?? (() => {});
  const debug = options.debug ?? (() => {});
  const playCache = new Map<string, CachedPlaySource>();
  const pythonDecoder =
    options.pythonDecoder ??
    createPythonDecoder({
      enabled: options.pythonDecoderEnabled !== false,
      pythonBin: options.pythonBin,
      warn: (message) => warn(message),
    });

  return {
    enabled: true,
    mediaProxy,
    pythonDecoder,
    episodeListPort: {
      fetchEpisodeList: (seriesId, requestOptions) =>
        episodeList.fetchEpisodeList(seriesId, requestOptions),
    },
    wrap(base: HongguoApi): HongguoApi {
      return {
        listCatalog: (query) => base.listCatalog(query),
        async search(keyword, query) {
          try {
            return await base.search(keyword, query);
          } catch (error) {
            // App search is a fallback only; never replace the upstream error
            // with our own when it also fails.
            warn(`官网搜索不可用，尝试 App 搜索: ${safeErrorCode(error)}`);
            try {
              const result = await searchClient.search(keyword, query?.page ?? 1);
              return { ...result, keyword };
            } catch (appError) {
              warn(`App 搜索不可用: ${safeErrorCode(appError)}`);
              throw error;
            }
          }
        },
        getDetail: (seriesId, query) => base.getDetail(seriesId, query),
        suggest: base.suggest ? (prefix) => base.suggest!(prefix) : undefined,
        async listNewReleases() {
          try {
            return await catalogClient.listNewReleases();
          } catch {
            return [];
          }
        },
        searchSeries: base.searchSeries
          ? (keyword, query) => base.searchSeries!(keyword, query)
          : undefined,
        findSequels: base.findSequels
          ? (series, options) => base.findSequels!(series, options)
          : undefined,
        async getPlaySource(query) {
          const rid = `play-${nextPlayRequestId++}`;
          const vid = safeId(query.vid);
          const seriesId = safeId(query.seriesId ?? '-');
          const startedAt = Date.now();
          let quality: Quality = 'auto';
          try {
            quality = normalizeQuality(query.quality ?? 'auto');
          } catch {
            // An unsupported UI value must not break playback.
          }
          debug(`play:start rid=${rid} vid=${vid} series=${seriesId} q=${quality} src=${safeId(query.source ?? '-')} refresh=${query.forceRefresh === true}`);

          const cacheKey = `${String(query.vid)}|${quality}`;
          const remember = (source: PlaySource, via: string): PlaySource => {
            if (playCache.size >= PLAY_CACHE_MAX) {
              const oldest = playCache.keys().next().value;
              if (oldest) playCache.delete(oldest);
            }
            playCache.set(cacheKey, { source, expiresAt: Date.now() + PLAY_CACHE_TTL_MS });
            debug(`play:resolved rid=${rid} vid=${vid} via=${via} q=${source.quality} ms=${Date.now() - startedAt}`);
            return source;
          };
          if (!query.forceRefresh) {
            const cached = playCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) {
              debug(`play:cache-hit rid=${rid} vid=${vid} q=${quality} via=cache ms=${Date.now() - startedAt}`);
              return cached.source;
            }
            if (cached) playCache.delete(cacheKey);
          }

          // Resolve the numeric App vid once. Guest `v1_*` tokens need the
          // detail cache; external sources and unknown vids skip the SDK path.
          const decodeVid = pythonDecoder.enabled ? await resolveDecodeVid(base, query) : null;
          const decodeLabel = safeId(decodeVid ?? '-');
          debug(`play:decode-vid rid=${rid} vid=${vid} decode=${decodeLabel} enabled=${pythonDecoder.enabled}`);

          // 1. Python decode sidecar (official SDK digest protocol). It is the
          //    only channel that works in the current network and avoids the
          //    ~10s delay from the failing V5 routes.
          if (decodeVid) {
            const stageStart = Date.now();
            try {
              const decoded = await pythonDecoder.decode(decodeVid);
              const candidates = parseSdkPlayResponse(decoded.model, decodeVid);
              const chosen = selectPlayOption(candidates, quality);
              if (!chosen) throw new Error('QUALITY_UNAVAILABLE');
              const token = mediaProxy.register({
                url: chosen.url,
                spadeA: chosen.spadeA,
                ...(decoded.userAgent ? { userAgent: decoded.userAgent } : {}),
              });
              debug(`play:bridge-sdk rid=${rid} vid=${vid} decode=${decodeLabel} q=${chosen.quality ?? quality} ms=${Date.now() - stageStart}`);
              return remember(toPlaySource(chosen, query.vid, token, quality), 'sdk');
            } catch (error) {
              // Never log URLs, tokens or device identity: they are secrets.
              warn(`Python 解码不可用: ${safeErrorCode(error)} rid=${rid} vid=${vid} decode=${decodeLabel} q=${quality} ms=${Date.now() - stageStart}`);
            }
          } else {
            debug(`play:sdk-skip rid=${rid} vid=${vid} reason=${pythonDecoder.enabled ? 'no-decode-vid' : 'disabled'}`);
          }

          // 2. Signed V5 routes: kept as a fallback for networks where the SDK
          //    channel is unavailable but the official V5 endpoints answer.
          const signedStart = Date.now();
          try {
            const candidates = await signed.fetchPlayOptions(query.vid);
            const chosen = selectPlayOption(candidates, quality);
            if (!chosen) throw new Error('QUALITY_UNAVAILABLE');
            const token = mediaProxy.register({ url: chosen.url, spadeA: chosen.spadeA });
            debug(`play:bridge-signed rid=${rid} vid=${vid} q=${chosen.quality ?? quality} ms=${Date.now() - signedStart}`);
            return remember(toPlaySource(chosen, query.vid, token, quality), 'signed');
          } catch (error) {
            warn(`签名片源不可用: ${safeErrorCode(error)} rid=${rid} vid=${vid} q=${quality} ms=${Date.now() - signedStart}`);
          }

          // 3. Public web fallback (360p guest channel).
          const fallbackStart = Date.now();
          debug(`play:bridge-fallback rid=${rid} vid=${vid} q=${quality}`);
          try {
            const source = await base.getPlaySource(query);
            return remember(source, 'public');
          } catch (error) {
            warn(`公开片源不可用: ${safeErrorCode(error)} rid=${rid} vid=${vid} q=${quality} ms=${Date.now() - fallbackStart}`);
            throw error;
          }
        },
      };
    },
  };
}
