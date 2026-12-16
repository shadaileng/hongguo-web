import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

type EnvTarget = Record<string, string | undefined>;

/** Files closest to the start directory win; walk up to the workspace root. */
const MAX_PARENT_DEPTH = 6;

/** Parse dotenv-style lines. No interpolation, no command execution, no value logging. */
export function parseEnv(content: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    let entry = line.trim();
    if (!entry || entry.startsWith('#')) continue;
    if (entry.startsWith('export ')) entry = entry.slice(7).trim();
    const separator = entry.indexOf('=');
    if (separator < 1) continue;
    const key = entry.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = entry.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

/** Candidate .env paths, nearest first. Stops at the pnpm workspace root when found. */
export function envFileCandidates(startDir: string): string[] {
  const candidates: string[] = [];
  let dir = path.resolve(startDir);
  for (let depth = 0; depth <= MAX_PARENT_DEPTH; depth += 1) {
    candidates.push(path.join(dir, '.env'));
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return candidates;
}

/**
 * Fill missing keys from .env files. Explicit process.env values (including
 * empty strings) are never overwritten, so deployment secrets keep priority.
 */
export function loadEnvFiles(target: EnvTarget = process.env, startDir = process.cwd()): string[] {
  const loaded: string[] = [];
  for (const file of envFileCandidates(startDir)) {
    if (!existsSync(file)) continue;
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
      if (target[key] === undefined) target[key] = value;
    }
    loaded.push(file);
  }
  return loaded;
}
