import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PythonDecodeResult {
  model: unknown;
  userAgent: string;
}

export interface PythonDecoderOptions {
  enabled?: boolean;
  pythonBin?: string;
  serviceDir?: string;
  timeoutMs?: number;
  warn?: (message: string) => void;
}

export interface PythonDecoder {
  readonly enabled: boolean;
  decode(video: string): Promise<PythonDecodeResult>;
  stop(): Promise<void>;
}

interface PendingRequest {
  resolve: (value: PythonDecodeResult) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
  video: string;
}

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_SERVICE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../services/python-decoder',
);
const SAFE_ERROR = /^[A-Z][A-Z0-9_]{2,39}$/;

function safeCode(message: string): string {
  return SAFE_ERROR.test(message) ? message : 'PYTHON_DECODER_ERROR';
}

/**
 * Manages one long-lived Python decode process. The child speaks the vendored
 * JSON-line protocol over stdio; it never listens on a network port and is
 * stopped when the BFF shuts down. All failures degrade to the public path.
 */
export function createPythonDecoder(options: PythonDecoderOptions = {}): PythonDecoder {
  const enabled = options.enabled !== false;
  const pythonBin = options.pythonBin ?? 'python';
  const serviceDir = options.serviceDir ?? DEFAULT_SERVICE_DIR;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const warn = options.warn ?? (() => {});

  let child: ChildProcessWithoutNullStreams | null = null;
  let stdoutBuffer = '';
  let nextId = 1;
  let stopping = false;
  const pending = new Map<number, PendingRequest>();

  function failAll(error: Error): void {
    const code = safeCode(error.message);
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      warn(`python-decoder:fail ${code} decode=${request.video}`);
      request.reject(error);
    }
    pending.clear();
  }

  function handleLine(line: string): void {
    if (!line) return;
    let reply: Record<string, unknown>;
    try {
      reply = JSON.parse(line) as Record<string, unknown>;
    } catch {
      warn('python-decoder: invalid reply');
      return;
    }
    const id = Number(reply.id);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    if (reply.ok === true && reply.model && typeof reply.model === 'object') {
      const userAgent = typeof reply.userAgent === 'string' ? reply.userAgent.trim().slice(0, 512) : '';
      request.resolve({ model: reply.model, userAgent });
    } else {
      const stage = typeof reply.stage === 'string' ? safeCode(reply.stage) : 'PYTHON_DECODER_ERROR';
      const kind = typeof reply.kind === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(reply.kind)
        ? reply.kind
        : '';
      request.reject(new Error(kind ? `${stage}:${kind}` : stage));
    }
  }

  function ensureChild(): void {
    if (child || stopping) return;
    const started = spawn(pythonBin, ['decode_service.py'], {
      cwd: serviceDir,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child = started;
    stdoutBuffer = '';

    started.stdout.setEncoding('utf8');
    started.stdout.on('data', (chunk: string) => {
      stdoutBuffer += chunk;
      if (stdoutBuffer.length > 4 * 1024 * 1024) {
        stdoutBuffer = '';
        failAll(new Error('PYTHON_DECODER_OVERFLOW'));
        started.kill();
        return;
      }
      let index: number;
      while ((index = stdoutBuffer.indexOf('\n')) >= 0) {
        const line = stdoutBuffer.slice(0, index).trim();
        stdoutBuffer = stdoutBuffer.slice(index + 1);
        handleLine(line);
      }
    });
    started.stderr.on('data', () => {
      // Never forward raw stderr: it may contain signed URLs or identity data.
    });
    started.on('error', () => {
      child = null;
      failAll(new Error('PYTHON_DECODER_SPAWN_FAILED'));
    });
    started.on('exit', () => {
      if (child === started) child = null;
      failAll(new Error('PYTHON_DECODER_EXIT'));
    });
  }

  return {
    enabled,
    async decode(video: string) {
      if (!enabled) throw new Error('PYTHON_DECODER_DISABLED');
      if (!/^\d{1,30}$/.test(String(video ?? ''))) throw new Error('INVALID_VID');
      ensureChild();
      const active = child;
      if (!active || !active.stdin.writable) throw new Error('PYTHON_DECODER_UNAVAILABLE');
      const id = nextId++;
      return new Promise<PythonDecodeResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('PYTHON_DECODER_TIMEOUT'));
          active.kill();
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer, video: String(video) });
        active.stdin.write(`${JSON.stringify({ id, cmd: 'decode', video: String(video) })}\n`);
      });
    },
    async stop() {
      stopping = true;
      failAll(new Error('PYTHON_DECODER_STOPPED'));
      const active = child;
      if (!active) return;
      try {
        active.stdin.write(`${JSON.stringify({ id: nextId++, cmd: 'quit' })}\n`);
      } catch {
        // The process may already be gone.
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          active.kill();
          resolve();
        }, 1000);
        active.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      child = null;
      stopping = false;
    },
  };
}
