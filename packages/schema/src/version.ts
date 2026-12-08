import type { PageSchema, SchemaNode } from './types.js';

/** Schema document format version used for versioned overrides/remote delivery. */
export const SCHEMA_VERSION = '1.6.0';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validNode(value: unknown, depth = 0): boolean {
  if (!isRecord(value) || depth > 40) return false;
  if (typeof value.type !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(value.type)) return false;
  if (['script', 'iframe', 'object', 'embed', 'html', 'v-html'].includes(value.type)) return false;
  if (value.props !== undefined && !isRecord(value.props)) return false;
  if (value.on !== undefined && !isRecord(value.on)) return false;
  if (value.repeat !== undefined) {
    if (!isRecord(value.repeat) || typeof value.repeat.over !== 'string' || typeof value.repeat.as !== 'string') {
      return false;
    }
  }
  if (value.slots !== undefined && !isRecord(value.slots)) return false;
  if (value.children !== undefined) {
    if (!Array.isArray(value.children) || value.children.length > 500) return false;
    if (!value.children.every((child) => validNode(child, depth + 1))) return false;
  }
  if (value.slots !== undefined) {
    for (const slot of Object.values(value.slots)) {
      const nodes = Array.isArray(slot) ? slot : [slot];
      if (!nodes.every((node) => validNode(node, depth + 1))) return false;
    }
  }
  return true;
}

/** Validates an untrusted schema document before it can drive the renderer. */
export function validatePageSchema(value: unknown): PageSchema | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(value.id)) return null;
  if (typeof value.route !== 'string' || !value.route.startsWith('/')) return null;
  if (typeof value.title !== 'string' || value.title.length > 200) return null;
  if (value.version !== undefined && (typeof value.version !== 'string' || value.version.length > 32)) return null;
  if (!Array.isArray(value.data) || value.data.length > 50) return null;
  for (const item of value.data) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.source !== 'string') return null;
    if (item.params !== undefined && !isRecord(item.params)) return null;
  }
  if (!validNode(value.layout as SchemaNode)) return null;
  return value as unknown as PageSchema;
}

export interface SchemaDocument {
  version: string;
  pages: PageSchema[];
}

/** Validates a remote schema bundle (version + page array). */
export function validateSchemaDocument(value: unknown): SchemaDocument | null {
  if (!isRecord(value) || typeof value.version !== 'string' || !Array.isArray(value.pages)) return null;
  if (value.version.length > 32 || value.pages.length > 100) return null;
  const pages = value.pages.map(validatePageSchema);
  if (pages.some((page) => page === null)) return null;
  return { version: value.version, pages: pages as PageSchema[] };
}
