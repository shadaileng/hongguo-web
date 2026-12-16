import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { CommunityNetworkPort } from './ports.js';
import { CommunityError } from './types.js';

function privateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function privateIpv6(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('::ffff:')) return privateIpv4(lower.slice(7));
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(lower)) return true;
  return false;
}

function isPrivateAddress(address: string): boolean {
  return isIP(address) === 4 ? privateIpv4(address) : privateIpv6(address);
}

export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CommunityError('实例地址无效', 400, 'input');
  }
  if (url.protocol !== 'https:') throw new CommunityError('实例地址必须使用 HTTPS', 400, 'input');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => [] as Array<{ address: string }>);
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new CommunityError('实例地址不是公网地址', 400, 'input');
  }
  return url;
}

export function createCommunityNetwork(): CommunityNetworkPort {
  return {
    async fetchJson(rawUrl, init = {}, maxBytes = 8192) {
      const url = await assertPublicHttpsUrl(rawUrl);
      const response = await fetch(url, {
        ...init,
        redirect: 'manual',
        signal: init.signal ?? AbortSignal.timeout(5_000),
      });
      if (response.status >= 300 && response.status < 400) {
        throw new CommunityError('实例地址发生重定向', 502, 'network');
      }
      if (!response.ok) throw new CommunityError(`实例请求失败（${response.status}）`, 502, 'network');
      const length = Number(response.headers.get('content-length') ?? 0);
      if (Number.isFinite(length) && length > maxBytes) {
        throw new CommunityError('实例响应过大', 502, 'network');
      }
      const text = await response.text();
      if (text.length > maxBytes) throw new CommunityError('实例响应过大', 502, 'network');
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new CommunityError('实例响应不是合法 JSON', 502, 'network');
      }
    },
  };
}
