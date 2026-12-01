import { defineStore } from 'pinia';
import {
  SCHEMA_VERSION,
  getPageSchema,
  validatePageSchema,
  validateSchemaDocument,
  type PageSchema,
} from '@hongguo/schema';

const STORAGE_KEY = 'hongguo.schema.v1';
const MAX_REMOTE_BYTES = 256 * 1024;

interface Persisted {
  version: string;
  overrides: Record<string, PageSchema>;
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: SCHEMA_VERSION, overrides: {} };
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    // Discard stored overrides from a stale schema version — the built-in
    // pages have changed and an old override would silently hide new nodes
    // (e.g. the home tab-bar added in schema v1.1.0).
    if (parsed.version !== SCHEMA_VERSION) {
      localStorage.removeItem(STORAGE_KEY);
      return { version: SCHEMA_VERSION, overrides: {} };
    }
    const overrides: Record<string, PageSchema> = {};
    for (const [id, value] of Object.entries(parsed.overrides ?? {})) {
      const page = validatePageSchema(value);
      if (page && page.id === id) overrides[id] = page;
    }
    return { version: SCHEMA_VERSION, overrides };
  } catch {
    return { version: SCHEMA_VERSION, overrides: {} };
  }
}

export const useSchemaEditorStore = defineStore('schema-editor', {
  state: () => {
    const initial = load();
    return {
      version: initial.version,
      overrides: initial.overrides,
      remoteVersion: '',
      lastMessage: '',
      activeId: 'home',
      draft: JSON.stringify(initial.overrides.home ?? getPageSchema('home') ?? {}, null, 2),
    };
  },
  getters: {
    ids: (state) => Object.keys(state.overrides),
  },
  actions: {
    persist(): void {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ version: this.version, overrides: this.overrides } satisfies Persisted),
        );
      } catch {
        /* storage may be unavailable */
      }
    },
    setDraft(value: string): void {
      this.draft = String(value ?? '');
    },
    select(id: string): void {
      this.activeId = id;
      const value = this.overrides[id] ?? getPageSchema(id);
      this.draft = value ? JSON.stringify(value, null, 2) : '';
    },
    save(id: string, raw: string): boolean {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        this.lastMessage = 'JSON 解析失败';
        return false;
      }
      const page = validatePageSchema(value);
      if (!page || page.id !== id) {
        this.lastMessage = 'Schema 校验失败或页面 ID 不一致';
        return false;
      }
      this.overrides[id] = page;
      this.lastMessage = `已保存 ${id}`;
      this.persist();
      return true;
    },
    remove(id: string): void {
      delete this.overrides[id];
      this.lastMessage = `已恢复内置 ${id}`;
      this.persist();
    },
    reset(): void {
      this.overrides = {};
      this.lastMessage = '已清空全部本地覆盖';
      this.persist();
    },
    async loadRemote(url: string): Promise<boolean> {
      const target = String(url ?? '').trim();
      if (!target) {
        this.lastMessage = '请输入远程 schema 地址';
        return false;
      }
      try {
        const response = await fetch(target, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        if (text.length > MAX_REMOTE_BYTES) throw new Error('响应过大');
        const document = validateSchemaDocument(JSON.parse(text));
        if (!document) throw new Error('文档校验失败');
        for (const page of document.pages) this.overrides[page.id] = page;
        this.remoteVersion = document.version;
        this.lastMessage = `已加载远程 schema v${document.version}`;
        this.persist();
        return true;
      } catch (error) {
        this.lastMessage = `加载失败：${error instanceof Error ? error.message : '未知错误'}`;
        return false;
      }
    },
    snapshot(id: string): { page: PageSchema | null; raw: string; overridden: boolean; version: string } {
      const page = this.overrides[id] ?? null;
      return {
        page,
        raw: JSON.stringify(page ?? null, null, 2),
        overridden: Boolean(page),
        version: this.version,
      };
    },
  },
});
