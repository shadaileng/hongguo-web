import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVICE_DIR = path.join(ROOT, 'services', 'python-decoder');
const VENV_DIR = path.join(SERVICE_DIR, '.venv');
const IS_WINDOWS = process.platform === 'win32';
const VENV_PYTHON = path.join(
  VENV_DIR,
  IS_WINDOWS ? 'Scripts' : 'bin',
  IS_WINDOWS ? 'python.exe' : 'python',
);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: SERVICE_DIR,
    stdio: options.quiet ? 'ignore' : 'inherit',
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${result.status})`);
  return result;
}

function importable(python) {
  if (!python || !existsSync(python)) return false;
  const result = spawnSync(
    python,
    ['-c', 'import unicorn, requests, Crypto'],
    { cwd: SERVICE_DIR, stdio: 'ignore', env: process.env },
  );
  return !result.error && result.status === 0;
}

function baseInterpreter() {
  if (process.env.PYTHON_BIN && existsSync(process.env.PYTHON_BIN)) return process.env.PYTHON_BIN;
  if (process.env.PYTHON_BIN) throw new Error(`PYTHON_BIN does not exist: ${process.env.PYTHON_BIN}`);
  return IS_WINDOWS ? 'python' : 'python3';
}

/**
 * Ensures the Python decode sidecar is usable. Idempotent: a healthy venv is
 * reused. Returns the interpreter path the BFF should use via PYTHON_BIN.
 */
export function ensurePythonDecoder() {
  if (!existsSync(path.join(SERVICE_DIR, 'decode_service.py'))) {
    throw new Error(`Python decoder not found at ${SERVICE_DIR}`);
  }
  if (importable(VENV_PYTHON)) return VENV_PYTHON;

  const python = baseInterpreter();
  const check = spawnSync(python, ['--version'], { stdio: 'ignore', env: process.env });
  if (check.error || check.status !== 0) {
    throw new Error('Python 3.11+ is required for full-episode playback. Install Python or set PYTHON_BIN.');
  }

  console.info('[setup] preparing Python decoder venv...');
  mkdirSync(VENV_DIR, { recursive: true });
  run(python, ['-m', 'venv', VENV_DIR]);
  run(VENV_PYTHON, ['-m', 'pip', 'install', '--quiet', '--upgrade', 'pip'], { quiet: true });
  run(VENV_PYTHON, ['-m', 'pip', 'install', '--quiet', '-r', path.join(SERVICE_DIR, 'requirements.txt')]);

  if (!importable(VENV_PYTHON)) throw new Error('Python decoder dependencies are incomplete');
  console.info('[setup] Python decoder ready');
  return VENV_PYTHON;
}

export { ROOT, SERVICE_DIR, VENV_PYTHON };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.info(ensurePythonDecoder());
}
