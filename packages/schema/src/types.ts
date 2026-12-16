export type SchemaValue =
  | string
  | number
  | boolean
  | null
  | SchemaValue[]
  | { [key: string]: SchemaValue };

/**
 * A binding is resolved by the renderer:
 * - `$item.seriesId` returns the raw value at that path.
 * - `/detail/{$item.seriesId}` interpolates the value into a string.
 */
export type Binding = string;

export type SchemaActionType =
  | 'navigate'
  | 'search'
  | 'play'
  | 'set'
  | 'refresh'
  | 'back'
  | 'favorite'
  | 'find-sequels'
  | 'play-next'
  | 'remove-history'
  | 'remove-favorite'
  | 'check-updates'
  | 'select-schema'
  | 'draft-schema'
  | 'save-schema'
  | 'reset-schema'
  | 'load-schema-remote'
  | 'toggle-fullscreen'
  | 'set-auth'
  | 'register'
  | 'login'
  | 'logout'
  | 'sync-library'
  | 'totp-setup'
  | 'totp-enable'
  | 'totp-disable'
  | 'admin-remove'
  | 'admin-delete-user'
  | 'run-migrations'
  | 'community-consent'
  | 'community-alias'
  | 'community-revoke'
  | 'save-community-config';

export interface SchemaAction {
  type: SchemaActionType;
  /** Route path, supports `{$binding}` interpolation. */
  to?: Binding;
  query?: Record<string, SchemaValue>;
  /** `navigate` only: carry the current detail snapshot over to the play page. */
  handoff?: boolean;
  /** Dotted settings-store key for `set`. */
  key?: string;
  value?: SchemaValue;
  /** Optional event name forwarded by the component. */
  event?: string;
  /** `login` only: password or TOTP. */
  method?: 'password' | 'totp';
}

export type SchemaConditionOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'truthy'
  | 'falsy'
  | 'includes'
  | 'empty'
  | 'notEmpty';

export interface SchemaCondition {
  /** Dotted path resolved against the render context (leading `$` is optional). */
  path: string;
  op?: SchemaConditionOp;
  value?: SchemaValue;
}

export interface SchemaRepeat {
  over: Binding;
  as: string;
  indexAs?: string;
}

export interface SchemaNode {
  /** Component registry key, e.g. `grid`, `drama-card`, `video-player`. */
  type: string;
  id?: string;
  props?: Record<string, SchemaValue>;
  /** Binds the whole node to a value; components receive it as `model`. */
  bind?: Binding;
  when?: SchemaCondition | SchemaCondition[];
  repeat?: SchemaRepeat;
  slots?: Record<string, SchemaNode | SchemaNode[]>;
  children?: SchemaNode[];
  on?: Record<string, SchemaAction | SchemaAction[]>;
  class?: string;
}

export interface PageDataSource {
  /** Unique key inside the page, addressed as `data.<id>`. */
  id: string;
  /** Registered data-source id, e.g. `catalog.list`. */
  source: string;
  params?: Record<string, SchemaValue>;
  when?: SchemaCondition | SchemaCondition[];
  /** When true, a failure yields `null` instead of failing the page. */
  optional?: boolean;
}

export interface PageSchema {
  id: string;
  route: string;
  title: string;
  /** Optional version for overrides/remote delivery. */
  version?: string;
  description?: string;
  data: PageDataSource[];
  layout: SchemaNode;
  meta?: Record<string, SchemaValue>;
}

export interface PageDataState {
  loading: boolean;
  error: string | null;
  /** `HongguoError.kind` of the first failure, when the implementation provides it. */
  errorKind: string | null;
  data: Record<string, unknown>;
}

export type DataSource = (params: Record<string, unknown>) => Promise<unknown>;
export type DataSourceRegistry = Record<string, DataSource>;
