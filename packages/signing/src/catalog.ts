import * as crypto from 'node:crypto';
import type { DramaSummary } from '@hongguo/core';
import type { SignedRequester } from './client.js';
import {
  be32,
  branchOf,
  buildMedusa,
  helios,
  le32,
  pythonUrlEncode,
  xGorgon,
} from './search-crypto.js';

const CATEGORY_API = '/reading/distribution/category/landpage/v/';
const BASE = 'https://api5-normal-sinfonlineb.fqnovel.com';
const PAGE_LIMIT = 50;
const MAX_RESULTS = 20;
const USER_AGENT = 'com.phoenix.read/73532 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3)';

const GENRES = [
  { reqScene: 'default', genre: 'short_play' },
  { reqScene: 'ai_series', genre: 'ai_series' },
];

const DEVICE = {
  ac: 'wifi', channel: 'update_64', aid: '8662', app_name: 'novelread',
  version_code: '73532', version_name: '7.3.5.32', device_platform: 'android', os: 'android',
  ssmix: 'a', device_type: '25053RT47C', device_brand: 'Redmi', language: 'zh', os_api: '36',
  os_version: '16', manifest_version_code: '73532', resolution: '1280*2772', dpi: '520',
  update_version_code: '73532', host_abi: 'arm64-v8a', dragon_device_type: 'phone',
  pv_player: '73532', compliance_status: '0', need_personal_recommend: '1',
  player_so_load: '1', is_android_pad_screen: '0',
};

const localId = (): string =>
  String(1000000000000000n + BigInt(`0x${crypto.randomBytes(6).toString('hex')}`));

function appCover(value: unknown): string {
  const url = String(value ?? '').trim();
  if (!/^https?:\/\//i.test(url) || /\.heic(?:\?|$)/i.test(url)) return '';
  return url;
}

/** Rewrites HEIC covers to the public JPEG variant used by the upstream client. */
function catalogCover(value: unknown): string {
  const compatible = appCover(value);
  try {
    const url = new URL(String(value ?? ''));
    if (!/\.heic$/i.test(url.pathname)) return compatible;
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !/(^|\.)(fqnovelpic\.com|byteimg\.com)$/i.test(url.hostname) ||
      !url.pathname.startsWith('/novel-pic/') ||
      !url.pathname.includes('~')
    ) {
      return '';
    }
    return `https://p3-novel.byteimg.com${url.pathname.split('~', 1)[0]}~tplv-shrink:640:0.image`;
  } catch {
    return compatible;
  }
}

function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function pageBody(config: { reqScene: string; genre: string }, offset: number, sessionId: string) {
  return {
    filter_ids: '',
    req_scene: config.reqScene,
    offset,
    need_selector_panel: false,
    limit: PAGE_LIMIT,
    select_items: {
      genre: [config.genre],
      sort: ['online_time'],
      category_dim_theme: [],
      category_dim_role: [],
      category_dim_epoch: [],
      gender: [],
      online_time: ['days_7'],
      creation_status: [],
    },
    session_id: sessionId,
    req_type: offset ? 'only_content' : 'default',
    client_req_type: 3,
  };
}

/** Builds a signed App catalog request. Exported for offline tests. */
export function buildAppCatalogRequest(input: {
  config: { reqScene: string; genre: string };
  offset: number;
  sessionId: string;
  now: number;
}) {
  const body = Buffer.from(JSON.stringify(pageBody(input.config, input.offset, input.sessionId)));
  const device: Record<string, string> = {
    ...DEVICE,
    iid: localId(),
    device_id: localId(),
  };
  const khronos = Math.floor(input.now / 1000);
  let query = '';
  let url = '';
  let requestTicket = input.now;
  for (let n = 0; n < 128; n += 1) {
    requestTicket = input.now + n;
    query = pythonUrlEncode({ ...device, ts: String(khronos), _rticket: String(requestTicket) });
    url = `${BASE}${CATEGORY_API}?${query}`;
    if (branchOf(url, body, khronos) === 0) break;
    if (n === 127) throw new Error('APP_CATALOG_SIGNATURE');
  }
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
    'Accept-Encoding': 'identity',
    'x-xs-from-web': '0',
    'sdk-version': '2',
    'x-ss-dp': '8662',
    'x-tt-store-region': 'cn',
    'x-tt-store-region-src': 'did',
    'x-ss-req-ticket': String(requestTicket),
    'x-khronos': String(khronos),
    'x-gorgon': xGorgon(query, body, khronos, Math.floor(Math.random() * 65536)),
    'x-ladon': be32(khronos).toString('base64'),
    'x-argus': le32(khronos).toString('base64'),
    'x-helios': helios(khronos),
    'x-medusa': buildMedusa(url, body, khronos, device),
    'x-tt-dt': '',
    'Content-Type': 'application/json; charset=utf-8',
    'x-ss-stub': crypto.createHash('md5').update(body).digest('hex').toUpperCase(),
  };
  return { url, init: { method: 'POST' as const, headers, body } };
}

export interface AppCatalogParseResult {
  items: DramaSummary[];
  hasMore: boolean;
  nextOffset: number | null;
  sessionId: string;
}

/** Parses one App catalog page into shared DramaSummary rows. */
export function parseAppCatalogPayload(payload: unknown): AppCatalogParseResult {
  const record = payload as Record<string, any> | null;
  if (!record || typeof record !== 'object') throw new Error('APP_EMPTY');
  if (Number(record.code ?? 0) !== 0) throw new Error('APP_BUSINESS');
  const data = record.data;
  if (!data || !Array.isArray(data.video_data)) throw new Error('APP_SCHEMA');
  const items: DramaSummary[] = [];
  for (const row of data.video_data) {
    const id = String(row?.series_id ?? '');
    if (!/^\d{1,30}$/.test(id)) continue;
    const title = cleanText(row.title || row.series_title || row.series_name);
    if (!title) continue;
    const cover = catalogCover(row.cover);
    const labels: string[] = [];
    const add = (value: unknown) => {
      const text = cleanText(value);
      if (text && !labels.includes(text)) labels.push(text);
    };
    add(row.tag_info?.text);
    for (const item of Array.isArray(row.sub_title_list) ? row.sub_title_list : []) add(item?.content);
    items.push({
      seriesId: id,
      title,
      cover: /^https?:\/\//i.test(cover) ? cover : '',
      episodeCount: Number(row.episode_cnt) || 0,
      tags: labels.filter((label) => !['新剧', '今日上新'].includes(label)).slice(0, 4),
      episodeLabel: labels.includes('今日上新') ? '今日上新' : '近期上新',
      completionStatus: 'unknown',
      publishedAt: Number(row.first_visible_time || row.create_time) || null,
      rank: null,
      heat: '',
      url: `https://hongguoduanju.com/detail?series_id=${id}`,
    });
  }
  const next = Number(data.next_offset);
  return {
    items,
    hasMore: data.has_more === true,
    nextOffset: Number.isSafeInteger(next) && next >= 0 ? next : null,
    sessionId: String(data.session_id ?? ''),
  };
}

export interface SignedCatalogClient {
  listNewReleases(pages?: number): Promise<DramaSummary[]>;
}

/** App catalog client with bounded pagination and de-duplication. */
export function createSignedCatalogClient(options: {
  requester: SignedRequester;
  now?: () => number;
  timeoutMs?: number;
}): SignedCatalogClient {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 8000;
  return {
    async listNewReleases(pages = 2) {
      const seen = new Set<string>();
      const items: DramaSummary[] = [];
      for (const config of GENRES) {
        let offset = 0;
        let sessionId = '';
        for (let page = 1; page <= pages; page += 1) {
          try {
            const request = buildAppCatalogRequest({ config, offset, sessionId, now: now() });
            const payload = await options.requester(request.url, request.init, timeoutMs);
            const parsed = parseAppCatalogPayload(payload);
            for (const item of parsed.items) {
              if (seen.has(item.seriesId)) continue;
              seen.add(item.seriesId);
              items.push(item);
            }
            if (!parsed.hasMore || parsed.nextOffset === null || parsed.nextOffset <= offset) break;
            offset = parsed.nextOffset;
            sessionId = parsed.sessionId;
          } catch {
            break;
          }
        }
      }
      return items
        .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
        .slice(0, MAX_RESULTS);
    },
  };
}
