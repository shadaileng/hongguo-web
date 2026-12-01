import type { DramaSummary, SearchResult } from '@hongguo/core';
import type { SignedRequester } from './client.js';
import type { PlaybackDevice, PlaybackIdentity } from './device.js';
import { signPlayer } from './signature.js';
import {
  branchOf,
  buildMedusa,
  helios,
  pythonUrlEncode,
  xGorgon,
} from './search-crypto.js';

const SEARCH_API = 'https://api5-normal-sinfonlinea.fqnovel.com/reading/bookapi/search/tab/v';
const SEARCH_UA =
  'com.phoenix.read/72232 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3)';
const SEARCH_TAB = 11;
const DEFAULT_TIMEOUT_MS = 8000;

const DEVICE: Record<string, string> = {
  ac: 'wifi', channel: 'update_64', aid: '8662', app_name: 'novelread',
  version_code: '71332', version_name: '7.1.3.32', device_platform: 'android', os: 'android',
  ssmix: 'a', device_type: '25053RT47C', device_brand: 'Redmi', language: 'zh', os_api: '36',
  os_version: '16', manifest_version_code: '71332', resolution: '1280*2772', dpi: '520',
  update_version_code: '71332', host_abi: 'arm64-v8a', dragon_device_type: 'phone',
  pv_player: '71332', compliance_status: '0', need_personal_recommend: '1',
  player_so_load: '1', is_android_pad_screen: '0',
};

export interface SearchCursor {
  searchId?: string;
  passback?: string;
  nextOffset?: number;
}

export interface SignedSearchRequest {
  url: string;
  init: {
    method: 'GET';
    headers: Record<string, string>;
  };
}

export interface SignedSearchClient {
  search(keyword: string, page?: number): Promise<SearchResult>;
}

export interface SignedSearchOptions {
  device: PlaybackDevice;
  requester: SignedRequester;
  now?: () => number;
  timeoutMs?: number;
}

function cleanTitle(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function appCover(value: unknown): string {
  const url = String(value ?? '').trim();
  if (!/^https?:\/\//i.test(url) || /\.heic(?:\?|$)/i.test(url)) return '';
  return url;
}

function parseInteger(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Builds the signed App search request. Exported for offline vector tests. */
export function buildSignedSearchRequest(input: {
  keyword: string;
  page: number;
  identity: PlaybackIdentity;
  now: number;
  cursor?: SearchCursor;
}): SignedSearchRequest {
  const keyword = cleanTitle(input.keyword);
  if (!keyword || keyword.length > 80) throw new Error('APP_INPUT');
  const page = parseInteger(input.page);
  if (page === null || page < 1 || page > 50) throw new Error('APP_INPUT');

  const identity = input.identity;
  const device: Record<string, string> = {
    ...DEVICE,
    version_code: '72232',
    version_name: '7.2.2.32',
    manifest_version_code: '72232',
    update_version_code: '72232',
    pv_player: '72232',
    iid: identity.iid,
    cdid: identity.cdid,
    device_id: identity.device_id,
  };

  const khronos = Math.floor(input.now / 1000);
  const ticketBase = input.now;
  const base: Record<string, string> = {
    ...device,
    query: keyword,
    count: '20',
    tab_type: String(SEARCH_TAB),
    bookshelf_search_plan: '4',
    use_correct: 'true',
    user_is_login: '0',
  };
  const cursor = input.cursor;
  if (cursor?.searchId) base.search_id = cursor.searchId;
  if (cursor?.passback) base.passback = cursor.passback;
  const offset = parseInteger(cursor?.nextOffset) ?? (page - 1) * 20;
  base.offset = String(offset);

  let requestTicket = ticketBase;
  let query = '';
  let url = '';
  for (let n = 0; n < 128; n += 1) {
    requestTicket = ticketBase + n;
    query = pythonUrlEncode({ ...base, ts: String(khronos), _rticket: String(requestTicket) });
    url = `${SEARCH_API}?${query}`;
    if (branchOf(url, null, khronos) === 0) break;
    if (n === 127) throw new Error('APP_SIGNATURE_BRANCH');
  }

  const signed = signPlayer({ query, ts: BigInt(khronos) });
  const random = Math.floor(Math.random() * 65536);
  const headers: Record<string, string> = {
    'User-Agent': SEARCH_UA,
    Accept: 'application/json; charset=utf-8,application/x-protobuf',
    'x-ss-req-ticket': String(requestTicket),
    'x-tt-request-tag': 't=0;n=0',
    'sdk-version': '2',
    'passport-sdk-version': '50561',
    'x-xs-from-web': '0',
    ...signed,
    'x-gorgon': xGorgon(query, null, khronos, random),
    'x-helios': helios(khronos),
    'x-medusa': buildMedusa(url, null, khronos, device),
    'x-tt-dt': '',
  };
  return { url, init: { method: 'GET', headers } };
}

/** Parses a raw App search response into the shared SearchResult shape. */
export function parseAppSearchResponse(payload: unknown, page = 1): SearchResult {
  const pageNumber = parseInteger(page);
  if (pageNumber === null || pageNumber < 1 || pageNumber > 50) throw new Error('APP_INPUT');
  const record = payload as Record<string, any> | null;
  if (!record || typeof record !== 'object') throw new Error('APP_EMPTY');
  if (Number(record.code ?? 0) !== 0) throw new Error('APP_BUSINESS');
  const tabs = Array.isArray(record.search_tabs)
    ? record.search_tabs
    : record.data?.search_tabs;
  if (!Array.isArray(tabs)) throw new Error('APP_SCHEMA');
  const tab = tabs.find((item: any) => Number(item?.tab_type) === SEARCH_TAB);
  if (!tab) throw new Error('APP_TAB_MISSING');

  const seen = new Set<string>();
  const items: DramaSummary[] = [];
  const playable = (item: any): boolean => {
    const contentType = item?.content_type == null ? 1004 : Number(item.content_type);
    if (![1003, 1004].includes(contentType)) return false;
    if (contentType === 1003) {
      const albumId = String(item?.album_info?.album_id_str || item?.album_info?.album_id || '');
      return /^\d{1,30}$/.test(albumId) && albumId === String(item?.series_id || '')
        && Number(item.album_info?.episode_cnt) > 0;
    }
    return /^\d{1,30}$/.test(String(item?.series_id || ''));
  };

  for (const cell of Array.isArray(tab.data) ? tab.data : []) {
    const rows = Array.isArray(cell?.video_data) ? cell.video_data : [];
    const video = rows.find(playable);
    if (!video) continue;
    const contentType = String(video.content_type ?? 1004);
    const album = contentType === '1003' ? video.album_info ?? {} : {};
    const seriesId = String(contentType === '1003'
      ? album.album_id_str || album.album_id
      : video.series_id);
    const title = cleanTitle(
      cell?.search_high_light?.title?.text || album.title || video.title || cell?.cell_name || '',
    );
    if (!title || seen.has(seriesId)) continue;
    seen.add(seriesId);
    items.push({
      seriesId,
      title,
      cover: appCover(album.cover || video?.cover),
      episodeCount: Number(album.episode_cnt ?? video?.episode_cnt ?? video?.episode_count ?? 0) || 0,
      tags: [],
      episodeLabel: '',
      completionStatus: 'unknown',
      publishedAt: null,
      rank: null,
      heat: '',
      url: `https://hongguoduanju.com/detail?series_id=${seriesId}`,
    });
  }

  const hasMore = tab.has_more === true && pageNumber < 50;
  return {
    items,
    keyword: '',
    page: pageNumber,
    total: 0,
    totalPages: 0,
    hasMore,
  };
}

/** Signed App search client. Failures throw short machine codes only. */
export function createSignedSearchClient(options: SignedSearchOptions): SignedSearchClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async search(keyword: string, page = 1) {
      const identity = await options.device.get();
      const request = buildSignedSearchRequest({ keyword, page, identity, now: now() });
      const payload = await options.requester(request.url, request.init, timeoutMs);
      return parseAppSearchResponse(payload, page);
    },
  };
}
