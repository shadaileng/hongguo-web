import type { Logger } from './ports.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];
const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/** Accepts `DEBUG` / `info` / `WARN` / `ERROR` (case-insensitive), falls back to `info`. */
export function parseLogLevel(value: string | undefined, fallback: LogLevel = 'info'): LogLevel {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const match = LOG_LEVELS.find((level) => level === value.trim().toLowerCase());
  return match ?? fallback;
}

export const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

export interface ConsoleLoggerOptions {
  /** Minimum level that gets printed (default `info`). */
  level?: LogLevel;
  /** Timestamp style: `iso` → `2026-12-02T11:52:38.123Z`, `local` → `2026-12-02 11:52:38.123`, `none` → no timestamp. */
  timestamp?: 'iso' | 'local' | 'none';
}

export function createConsoleLogger(prefix = '[hongguo]', options: ConsoleLoggerOptions = {}): Logger {
  const threshold = LEVEL_RANK[parseLogLevel(options.level)];
  const stamp = (): string => {
    if (options.timestamp === 'none') return '';
    const date = new Date();
    return options.timestamp === 'local'
      ? `${date.toISOString().replace('T', ' ').replace('Z', '').slice(0, 23)}Z`
      : `${date.toISOString().slice(0, 23)}Z`;
  };
  const emit = (level: LogLevel, target: (...args: unknown[]) => void, message: string, args: unknown[]): void => {
    if (LEVEL_RANK[level] < threshold) return;
    const rendered = [stamp(), prefix, message, ...args].filter((part) => part !== '');
    target(...rendered);
  };
  return {
    debug: (message, ...args) => emit('debug', console.debug, message, args),
    info: (message, ...args) => emit('info', console.info, message, args),
    warn: (message, ...args) => emit('warn', console.warn, message, args),
    error: (message, ...args) => emit('error', console.error, message, args),
  };
}
