export type UserRole = 'user' | 'admin';
export type LibraryKind = 'favorite' | 'history';

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  salt: string;
  totp_secret_enc: string | null;
  totp_enabled: number;
  role: UserRole;
  created_at: number;
  updated_at: number;
}

export interface SessionRow {
  id: string;
  user_id: string;
  expires_at: number;
  csrf_secret: string;
  created_at: number;
}

export interface PublicUser {
  id: string;
  username: string;
  role: UserRole;
  totpEnabled: boolean;
}

export interface LibraryItemRow {
  kind: LibraryKind;
  seriesId: string;
  payload: string;
  updatedAt: number;
  deletedAt: number | null;
  /** Monotonic revision of this individual record. */
  revision?: number;
  /** True when two devices wrote divergent payloads in a short window. */
  conflict?: boolean;
}

export interface LibrarySyncInput {
  kind: LibraryKind;
  seriesId: string;
  payload?: string;
  deletedAt?: number | null;
  updatedAt?: number;
}

export interface LibraryEventInput {
  seq: number;
  kind: LibraryKind;
  seriesId: string;
  payload?: string;
  deletedAt?: number | null;
  clientUpdatedAt?: number;
}

export interface LibraryEventRow {
  deviceId: string;
  seq: number;
  serverSeq: number;
  kind: LibraryKind;
  seriesId: string;
  op: 'upsert' | 'delete';
  payload: string;
  clientTime: number | null;
  serverTime: number;
}

export interface LibrarySyncState {
  version: number;
  serverSeq: number;
}

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = 'input') {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

declare global {
  namespace Express {
    interface Request {
      authUser?: PublicUser;
      authSession?: SessionRow;
    }
  }
}
