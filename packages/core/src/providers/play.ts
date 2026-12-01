import { SITE_ORIGIN, WEB_REFERER, WEB_UA } from '../constants.js';
import type { PlaySource } from '../types.js';
import { findPlayerLoader, readRouterData } from '../util/router-data.js';
import { isRecord, normalizeVideoUrl } from '../util/text.js';
import { isPublicMediaUrl } from '../util/url.js';

const MEDIA_HOST = /^([a-z0-9-]+\.)*(?:qznovelvod|fqnovelvod|douyinvod)\.com$/i;

export interface PlayParseContext {
  vid: string;
  seriesId?: string;
  siteOrigin?: string;
  now?: number;
}

function baseSource(url: string, vid: string, now: number, expiresAt: number | null): PlaySource {
  return {
    url,
    vid,
    quality: '360p',
    width: 360,
    height: 640,
    codec: 'h264',
    source: 'web',
    userAgent: WEB_UA,
    referer: WEB_REFERER,
    expiresAt,
  };
}

/**
 * Normalise the response of the public fallback endpoint:
 * `POST /api/video/protected/fallback-play-info { item_id }`.
 */
export function parseFallbackPlayPayload(payload: unknown, context: PlayParseContext): PlaySource | null {
  if (!isRecord(payload)) return null;
  const status = Number(payload.base_resp?.StatusCode ?? payload.code ?? 0);
  if (status !== 0) return null;

  let media: URL;
  try {
    media = new URL(normalizeVideoUrl(payload.main_url));
  } catch {
    return null;
  }
  if (
    media.protocol !== 'https:' ||
    media.username ||
    media.password ||
    !isPublicMediaUrl(media.href) ||
    !MEDIA_HOST.test(media.hostname)
  ) {
    return null;
  }

  const now = context.now ?? Date.now();
  const expires = Number(payload.url_expire);
  const expiresAt = Number.isFinite(expires) && expires > 0 ? expires * 1000 : null;
  if (expiresAt !== null && expiresAt <= now + 5_000) return null;

  return baseSource(media.href, String(context.vid), now, expiresAt);
}

function matchesPlayer(value: unknown, videoUrl: URL, vid: string, seriesId: string, siteOrigin: string): boolean {
  try {
    const target = new URL(String(value));
    if (target.origin !== siteOrigin || target.username || target.password) return false;
    if (target.pathname === `/player/${seriesId}/${vid}`) return true;
    return (
      target.pathname === `/player/${seriesId}` &&
      videoUrl.origin === siteOrigin &&
      videoUrl.pathname.startsWith(`/video/public/${vid}/`)
    );
  } catch {
    return false;
  }
}

/**
 * Parse the JSON-LD `VideoObject.contentUrl` that the public player page embeds
 * for the currently selected episode. Never trust a recommended video's URL.
 */
export function parseVideoObjectPlaySource(html: string, context: PlayParseContext): PlaySource | null {
  const vid = String(context.vid);
  const siteOrigin = context.siteOrigin ?? SITE_ORIGIN;
  const source = String(html);
  let seriesId = context.seriesId ? String(context.seriesId) : '';

  if (!seriesId) {
    try {
      const data = findPlayerLoader(readRouterData(source));
      if (data && /^\d{1,30}$/.test(String(data.series_id ?? ''))) seriesId = String(data.series_id);
    } catch {
      /* the JSON-LD block can still carry the canonical player URL */
    }
  }

  for (const script of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\btype\s*=\s*["']application\/ld\+json["']/i.test(script[1] ?? '')) continue;
    let video: Record<string, any>;
    try {
      const parsed = JSON.parse(script[2] ?? '');
      if (!isRecord(parsed)) continue;
      video = parsed;
    } catch {
      continue;
    }
    if (video['@type'] !== 'VideoObject') continue;

    let videoUrl: URL;
    try {
      videoUrl = new URL(normalizeVideoUrl(video.contentUrl));
    } catch {
      continue;
    }
    if (!seriesId) {
      const canonical = String(video.url ?? '');
      const match = canonical.match(/\/player\/(\d{1,30})\/(?:\d{1,30}|v\d+_[A-Za-z0-9_-]{1,200})/);
      if (match) seriesId = match[1] as string;
    }
    if (!seriesId) continue;
    if (!matchesPlayer(video.url, videoUrl, vid, seriesId, siteOrigin)) continue;
    if (video['@id'] && !matchesPlayer(video['@id'], videoUrl, vid, seriesId, siteOrigin)) continue;
    if (!isPublicMediaUrl(videoUrl.href)) continue;

    return {
      url: videoUrl.href,
      vid,
      quality: 'source',
      width: null,
      height: null,
      codec: '',
      source: 'web',
      userAgent: WEB_UA,
      referer: WEB_REFERER,
      expiresAt: null,
    };
  }
  return null;
}

/** True when the page only exposes a short SEO preview instead of the full episode. */
export function isProtectedPlayerPage(html: string): boolean {
  try {
    const data = findPlayerLoader(readRouterData(html));
    return data?.protectedPlayback === true;
  } catch {
    return false;
  }
}
