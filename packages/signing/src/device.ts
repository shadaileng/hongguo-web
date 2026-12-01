import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const REGISTER_URL =
  'https://log5-applog-lf.fqnovel.com/service/2/device_register/?tt_data=a&cronet_version=8d40f833_2026-03-03&ttnet_version=4.2.243.31-douyin&use_store_region_cookie=1';
const KDF_SALT = Buffer.from(
  '4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58',
  'hex',
);
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_RETRY_AFTER_MS = 10_000;

export interface PlaybackIdentity {
  readonly device_id: string;
  readonly iid: string;
  readonly cdid: string;
}

export interface DeviceRequestInit {
  method: string;
  headers: Record<string, string>;
  body: Buffer;
}

export type DeviceRequester = (
  url: string,
  init: DeviceRequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
) => Promise<unknown>;

export interface PlaybackDeviceOptions {
  now?: () => number;
  timeoutMs?: number;
  retryAfterMs?: number;
}

export class DeviceRegistrationError extends Error {
  readonly registrationFailure: string;
  constructor(registrationFailure: string) {
    super('匿名播放设备注册失败，请检查网络，10 秒后重试');
    this.name = 'DeviceRegistrationError';
    this.registrationFailure = registrationFailure;
  }
}

function responseId(response: unknown, name: string): string {
  if (!response || typeof response !== 'object') return '';
  const record = response as Record<string, unknown>;
  const preferred = record[`${name}_str`];
  const value = preferred === undefined || preferred === null || preferred === '' ? record[name] : preferred;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : '';
  }
  return typeof value === 'string' && /^\d{1,30}$/.test(value) && /[1-9]/.test(value) ? value : '';
}

/**
 * Builds the encrypted anonymous-device registration payload. Exported so it
 * can be verified offline without contacting the upstream endpoint.
 */
export function buildRegistrationRequest(now: number): { url: string; init: DeviceRequestInit } {
  const cdid = randomUUID();
  const header = {
    display_name: '红果免费短剧',
    update_version_code: 73932,
    manifest_version_code: 73932,
    app_version_minor: '7.3.9.32',
    aid: 8662,
    channel: 'update_64',
    package: 'com.phoenix.read',
    app_version: '7.3.9.32',
    version_code: 73932,
    sdk_version: '3.7.0-rc.34-fanqie-xiaoshuo',
    sdk_target_version: 29,
    git_hash: '3a88f4e',
    os: 'Android',
    os_version: '16',
    os_api: 36,
    device_model: '25053RT47C',
    device_brand: 'Redmi',
    device_manufacturer: 'Redmi',
    cpu_abi: 'arm64-v8a',
    release_build: 'b5e187f',
    density_dpi: 520,
    display_density: 'mdpi',
    resolution: '1280x2772',
    language: 'zh',
    timezone: 8,
    access: 'wifi',
    not_request_sender: 0,
    carrier: 'CHINA MOBILE',
    mcc_mnc: '46000',
    rom: 'eng.root.20231116.160340',
    rom_version: 'W528JS release-keys',
    cdid,
    sig_hash: '56a962410c494bbaf0b58dba20cae56f',
    openudid: randomBytes(8).toString('hex'),
    clientudid: randomUUID(),
    ipv6_list: [],
    region: 'CN',
    tz_name: 'Asia/Shanghai',
    tz_offset: 28800,
    sim_region: 'cn',
    sim_serial_number: [],
    oaid_may_support: false,
    req_id: randomUUID(),
    device_platform: 'android',
    custom: { account_region_src: 'fallback', account_region: 'cn', host_bit: 64, dragon_device_type: 'phone' },
    pre_installed_channel: '',
    apk_first_install_time: now,
    is_system_app: 0,
    sdk_flavor: 'china',
    guest_mode: 0,
  };
  const compressed = gzipSync(Buffer.from(JSON.stringify({ magic_tag: 'ss_app_log', header, _gen_time: now })));
  const random = randomBytes(32);
  const derived = createHash('sha512')
    .update(Buffer.concat([createHash('sha512').update(random).digest(), KDF_SALT]))
    .digest();
  const cipher = createCipheriv('aes-128-cbc', derived.subarray(0, 16), derived.subarray(16, 32));
  const plaintext = Buffer.concat([createHash('sha512').update(compressed).digest(), compressed]);
  const body = Buffer.concat([
    Buffer.from('746305100000', 'hex'),
    random,
    cipher.update(plaintext),
    cipher.final(),
  ]);
  return {
    url: REGISTER_URL,
    init: {
      method: 'POST',
      headers: {
        'User-Agent':
          'com.phoenix.read/72232 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3)',
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream;tt-data=a',
        'log-encode-type': 'gzip',
        'x-ss-dp': '8662',
        'x-ss-req-ticket': String(now),
        'x-vc-bdturing-sdk-version': '4.0.3.cn',
        lc: '101',
        'sdk-version': '2',
        'passport-sdk-version': '5051452',
        'x-neptune': '-8|50:51:59:30:40:47:49:39',
        'x-ss-stub': createHash('md5').update(body).digest('hex').toUpperCase(),
      },
      body,
    },
  };
}

export interface PlaybackDevice {
  /** Lazily register once and share the same identity for the process. */
  get(signal?: AbortSignal): Promise<PlaybackIdentity>;
  /** Force a fresh registration (bypasses the failure cooldown). */
  register(signal?: AbortSignal): Promise<PlaybackIdentity>;
  reset(): void;
}

/** HTTPS-only Node transport for the fixed device-registration endpoint. */
export function createNodeDeviceRequester(): DeviceRequester {
  return async (url, init, timeoutMs, signal) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('BLOCKED');
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'log5-applog-lf.fqnovel.com') {
      throw new Error('BLOCKED');
    }
    const response = await fetch(parsed, {
      method: init.method,
      headers: init.headers,
      body: new Uint8Array(init.body),
      redirect: 'manual',
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
    if (response.status < 200 || response.status >= 300) throw new Error(`HTTP_${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 64 * 1024) throw new Error('RESPONSE_TOO_LARGE');
    if (buffer.length === 0) throw new Error('EMPTY_RESPONSE');
    try {
      return JSON.parse(buffer.toString('utf8')) as unknown;
    } catch {
      throw new Error('INVALID_RESPONSE');
    }
  };
}

/**
 * Anonymous playback device identity. Only process memory is used: no cookies,
 * tokens, account state or disk persistence are involved.
 */
export function createPlaybackDevice(
  requester: DeviceRequester,
  options: PlaybackDeviceOptions = {},
): PlaybackDevice {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryAfterMs = options.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS;
  let identity: Promise<PlaybackIdentity> | undefined;
  let cooldownUntil = 0;
  let registrationCooldownUntil = 0;
  let lastFailure = 'UNKNOWN';

  function signalFor(signal?: AbortSignal): AbortSignal | undefined {
    if (!signal) return undefined;
    return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  }

  async function register(signal?: AbortSignal): Promise<PlaybackIdentity> {
    if (now() < registrationCooldownUntil) {
      throw new DeviceRegistrationError(lastFailure);
    }
    try {
      const { url, init } = buildRegistrationRequest(now());
      const response = await requester(url, init, timeoutMs, signalFor(signal));
      const record = response && typeof response === 'object' ? (response as Record<string, unknown>) : {};
      const code = Number(record.code ?? record.Code ?? 0);
      if (!Number.isFinite(code) || code !== 0) throw new Error('BUSINESS_REJECTED');
      const device_id = responseId(response, 'device_id');
      const install_id = responseId(response, 'install_id');
      if (!device_id || !install_id) throw new Error('INVALID_RESPONSE');
      lastFailure = 'UNKNOWN';
      registrationCooldownUntil = 0;
      return Object.freeze({ device_id, iid: install_id, cdid: randomUUID() });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'UNKNOWN';
      lastFailure = /HTTP_\d{3}|TIMEOUT|NETWORK_ERROR|BUSINESS_REJECTED|INVALID_RESPONSE/.test(reason)
        ? reason
        : 'UNKNOWN';
      registrationCooldownUntil = now() + retryAfterMs;
      throw new DeviceRegistrationError(lastFailure);
    }
  }

  return {
    register,
    get(signal?: AbortSignal): Promise<PlaybackIdentity> {
      if (cooldownUntil && now() >= cooldownUntil) {
        identity = undefined;
        cooldownUntil = 0;
      }
      identity ??= register(signal).catch((error: unknown) => {
        cooldownUntil = now() + retryAfterMs;
        if (error instanceof Error && error.name === 'AbortError') identity = undefined;
        throw error;
      });
      return identity;
    },
    reset(): void {
      identity = undefined;
      cooldownUntil = 0;
      registrationCooldownUntil = 0;
      lastFailure = 'UNKNOWN';
    },
  };
}
