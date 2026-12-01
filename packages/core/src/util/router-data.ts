import { HongguoError } from '../errors.js';
import { isRecord } from './text.js';

export interface RouterData {
  loaderData?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Read only the JSON assignment from a server-rendered page. Remote scripts are
 * never executed: the object literal is located by brace matching and parsed.
 */
export function readRouterData(html: string): RouterData {
  const source = String(html);
  const match = source.match(/(?:window\.)?_ROUTER_DATA\s*=\s*(\{)/);
  if (!match || match.index === undefined) {
    throw new HongguoError('来源页面未返回目录数据，请重试或打开来源页面', 'format', { fallback: true });
  }
  const start = match.index + match[0].length - 1;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try {
        const parsed = JSON.parse(source.slice(start, i + 1));
        if (!isRecord(parsed)) throw new Error('not an object');
        return parsed as RouterData;
      } catch (error) {
        throw new HongguoError('来源目录数据格式异常，请重试', 'format', { cause: error, fallback: true });
      }
    }
  }
  throw new HongguoError('来源目录数据不完整，请重试', 'format', { fallback: true });
}

export function loaderDataOf(router: RouterData): Record<string, unknown> {
  return isRecord(router.loaderData) ? router.loaderData : {};
}

/** Find the first loader entry whose `categoryRoute.contentType` matches. */
export function findCategoryLoader(router: RouterData, category: string): Record<string, any> | undefined {
  for (const value of Object.values(loaderDataOf(router))) {
    if (isRecord(value) && isRecord(value.categoryRoute) && value.categoryRoute.contentType === category) {
      return value;
    }
  }
  return undefined;
}

export function findPlayerLoader(router: RouterData): Record<string, any> | undefined {
  const loaders = loaderDataOf(router);
  const candidates = [
    loaders['player_(series_id)/(vid)/page'],
    loaders['player_(series_id)/page'],
    loaders.detail_page,
  ];
  for (const value of candidates) {
    if (isRecord(value)) return value;
  }
  return undefined;
}
