const PRIVATE_HOST_SUFFIXES = /(^|\.)(localhost|local|internal|lan|home)$/i;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateIpv4(host: string): boolean {
  const match = IPV4.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part < 0 || part > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIpv6(host: string): boolean {
  const value = host.toLowerCase();
  if (value === '::' || value === '::1') return true;
  if (value.startsWith('fc') || value.startsWith('fd')) return true;
  if (value.startsWith('fe80')) return true;
  // IPv4-mapped addresses: ::ffff:127.0.0.1
  const mapped = value.match(/::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  return mapped ? isPrivateIpv4(mapped[1] as string) : false;
}

/**
 * Reject loopback/private/link-local targets and credentials in the URL.
 * This is a synchronous pre-flight check; the Node adapter additionally
 * pins the resolved address when it performs the request.
 */
export function isPublicMediaUrl(value: unknown): boolean {
  let url: URL;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) return false;
  if (IPV4.test(host)) return !isPrivateIpv4(host);
  if (host.includes(':')) return !isPrivateIpv6(host);
  return host.includes('.') && !PRIVATE_HOST_SUFFIXES.test(host);
}

export function isHttpsPublicUrl(value: unknown): boolean {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && isPublicMediaUrl(url.href);
  } catch {
    return false;
  }
}

/** Extract a numeric series id from a share URL, a raw id or page text. */
export function seriesIdFromShareUrl(value: string): string {
  const text = String(value ?? '').trim();
  if (/^\d{6,30}$/.test(text)) return text;
  const direct = text.match(/(?:video_)?series_id["']?\s*[:=]\s*["']?(\d{6,30})(?![0-9])/i);
  if (direct) return direct[1] as string;
  try {
    const url = new URL(text);
    const param = url.searchParams.get('video_series_id') ?? url.searchParams.get('series_id');
    if (param && /^\d{6,30}$/.test(param)) return param;
    const fromPath = url.pathname.match(/\/(?:player|detail)\/(\d{6,30})(?:\/|$)/);
    if (fromPath) return fromPath[1] as string;
  } catch {
    /* not a URL */
  }
  const loose = text.match(/(\d{6,30})/);
  return loose ? (loose[1] as string) : '';
}

export function normalizeSeriesId(value: unknown): string {
  const id = String(value ?? '').trim();
  return /^\d{1,30}$/.test(id) ? id : '';
}

/**
 * Video ids are either legacy numeric ids or the tokenised ids now used by the
 * official player pages, e.g. `v1_UtF-tMv0ZQOLc6pG6Ac46pILong`.
 */
export function isValidVid(value: unknown): boolean {
  const vid = String(value ?? '').trim();
  return /^\d{1,30}$/.test(vid) || /^v\d+_[A-Za-z0-9_-]{1,200}$/.test(vid);
}

export function normalizeVid(value: unknown): string {
  const vid = String(value ?? '').trim();
  return isValidVid(vid) ? vid : '';
}
