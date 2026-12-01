import { spawn, spawnSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ensurePythonDecoder, ROOT } from './ensure-python-decoder.mjs';
import { stopProjectServices } from './stop.mjs';

const IS_WINDOWS = process.platform === 'win32';
const PID_FILE = path.join(ROOT, '.dev-pids.json');
const mode = process.argv[2] ?? 'dev';

const COMMANDS = {
  dev: ['run', 'dev:raw'],
  start: ['run', 'start:raw'],
};

function pnpmCommand(args) {
  // When started by pnpm, npm_execpath points at the pnpm executable/script.
  // Using it directly avoids shell:true (and its argument-escaping warning).
  const execPath = process.env.npm_execpath || 'pnpm';
  if (/\.c?js$/.test(execPath)) return [process.execPath, [execPath, ...args]];
  return [execPath, args];
}

function killChild(child) {
  if (!child || child.pid == null || child.exitCode !== null) return;
  if (IS_WINDOWS) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

async function main() {
  const python = ensurePythonDecoder();
  console.info(`[launch] PYTHON_BIN=${python}`);

  if (mode === 'check') {
    console.info('[launch] decoder check passed');
    return;
  }

  const args = COMMANDS[mode];
  if (!args) throw new Error(`Unknown launch mode: ${mode}`);
  const [command, commandArgs] = pnpmCommand(args);

  const child = spawn(command, commandArgs, {
    stdio: 'inherit',
    shell: false,
    detached: !IS_WINDOWS,
    env: { ...process.env, PYTHON_BIN: python },
  });
  if (child.pid) writeFileSync(PID_FILE, JSON.stringify({ pids: [child.pid], mode }));

  const forward = (signal) => {
    killChild(child);
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));

  child.on('exit', (code, signal) => {
    try {
      unlinkSync(PID_FILE);
    } catch {
      // Already removed by `pnpm stop`.
    }
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    // pnpm may exit while concurrently/tsx/vite children survive (e.g. a port
    // conflict). Sweep leftovers so `pnpm stop` is not needed after a crash.
    void stopProjectServices({ quiet: true }).finally(() => process.exit(code ?? 1));
  });
}

main().catch((error) => {
  console.error(`[launch] ${error instanceof Error ? error.message : 'UNKNOWN'}`);
  process.exit(1);
});
