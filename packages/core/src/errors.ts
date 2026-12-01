export type HongguoErrorKind =
  | 'input'
  | 'timeout'
  | 'upstream'
  | 'format'
  | 'blocked'
  | 'not-found'
  | 'preview-only';

export interface HongguoErrorOptions {
  cause?: unknown;
  status?: number;
  retryable?: boolean;
  /** Set when the upstream shape likely changed and a fallback strategy may work. */
  fallback?: boolean;
}

export class HongguoError extends Error {
  readonly kind: HongguoErrorKind;
  readonly status: number | undefined;
  readonly retryable: boolean;
  readonly fallback: boolean;

  constructor(message: string, kind: HongguoErrorKind, options: HongguoErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'HongguoError';
    this.kind = kind;
    this.status = options.status;
    this.retryable = options.retryable ?? (kind === 'timeout' || kind === 'upstream');
    this.fallback = options.fallback ?? false;
  }
}

export function toHongguoError(error: unknown, fallbackMessage = '请求失败'): HongguoError {
  if (error instanceof HongguoError) return error;
  if (error instanceof Error) {
    return new HongguoError(error.message || fallbackMessage, 'upstream', { cause: error });
  }
  return new HongguoError(fallbackMessage, 'upstream', { cause: error });
}
