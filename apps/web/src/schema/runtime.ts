import type { SchemaAction, SchemaCondition, SchemaValue } from '@hongguo/schema';

export interface RuntimeRoute {
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
}

export interface RuntimeContext {
  route: RuntimeRoute;
  data: Record<string, unknown>;
  settings: Record<string, unknown>;
  page: { loading: boolean; error: string | null };
}

export type ActionDispatch = (
  action: SchemaAction | SchemaAction[],
  event?: unknown,
  scope?: Record<string, unknown>,
) => void;

/** Resolve a dotted path against `{ ...ctx, ...scope }`. */
export function getPath(
  path: string,
  scope: Record<string, unknown>,
  ctx: RuntimeContext,
): unknown {
  const clean = path.startsWith('$') ? path.slice(1) : path;
  if (!clean) return undefined;
  const root: Record<string, unknown> = { ...ctx, ...scope };
  let current: unknown = root;
  for (const part of clean.split('.')) {
    if (current == null) return undefined;
    if (Array.isArray(current)) {
      current = current[Number(part)];
      continue;
    }
    if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
      continue;
    }
    return undefined;
  }
  return current;
}

/**
 * Resolve schema values:
 * - `$item.seriesId` → the raw bound value (any type)
 * - `/detail/{$item.seriesId}` → interpolated string
 * - arrays/objects are resolved recursively
 */
export function resolveValue<T = unknown>(
  value: unknown,
  scope: Record<string, unknown>,
  ctx: RuntimeContext,
): T {
  if (typeof value === 'string') {
    if (value.startsWith('$')) return getPath(value, scope, ctx) as T;
    // A string that is exactly one interpolation keeps the resolved type:
    // `{$event.value}` on a toggle must stay boolean, not "false".
    const single = value.match(/^\{\$([^}]+)\}$/);
    if (single) return getPath((single[1] as string).trim(), scope, ctx) as T;
    return value.replace(/\{\$([^}]+)\}/g, (_match, path: string) => {
      const resolved = getPath(path.trim(), scope, ctx);
      return resolved === undefined || resolved === null ? '' : String(resolved);
    }) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveValue(item, scope, ctx)) as T;
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = resolveValue(item, scope, ctx);
    }
    return output as T;
  }
  return value as T;
}

export function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

export function evaluateCondition(
  condition: SchemaCondition,
  scope: Record<string, unknown>,
  ctx: RuntimeContext,
): boolean {
  const actual = getPath(condition.path, scope, ctx);
  const expected = condition.value as SchemaValue | undefined;
  switch (condition.op ?? 'truthy') {
    case 'truthy':
      return Boolean(actual);
    case 'falsy':
      return !actual;
    case 'empty':
      return isEmptyValue(actual);
    case 'notEmpty':
      return !isEmptyValue(actual);
    case 'eq':
      return actual === expected || String(actual) === String(expected);
    case 'neq':
      return !(actual === expected || String(actual) === String(expected));
    case 'gt':
      return Number(actual) > Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'includes':
      return Array.isArray(actual)
        ? actual.includes(expected)
        : String(actual ?? '').includes(String(expected ?? ''));
    default:
      return false;
  }
}

export function evaluateWhen(
  when: SchemaCondition | SchemaCondition[] | undefined,
  scope: Record<string, unknown>,
  ctx: RuntimeContext,
): boolean {
  if (!when) return true;
  const list = Array.isArray(when) ? when : [when];
  return list.every((condition) => evaluateCondition(condition, scope, ctx));
}

export function normalizeRouteQuery(
  query: Record<string, unknown>,
): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) output[key] = value[0] === null || value[0] === undefined ? '' : String(value[0]);
    else if (value !== null && value !== undefined) output[key] = String(value);
  }
  return output;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '未知错误';
}
