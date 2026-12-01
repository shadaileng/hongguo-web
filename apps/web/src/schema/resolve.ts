import { getPageSchema, type PageSchema } from '@hongguo/schema';
import { pinia } from '../stores/pinia';
import { useSchemaEditorStore } from '../stores/schema-editor';

/** Local editor overrides take precedence over the built-in page schemas. */
export function resolvePageSchema(id: string): PageSchema | undefined {
  return useSchemaEditorStore(pinia).overrides[id] ?? getPageSchema(id);
}
