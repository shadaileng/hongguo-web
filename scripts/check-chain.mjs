/**
 * Playback-chain diagnostic. Starts no long-lived services; the Python
 * sidecar is spawned briefly and always stopped.
 *
 *   pnpm run check:chain [vid]
 *
 * Checks each hop independently so a single upstream outage is easy to spot:
 * env → SDK materials → HTTP reachability → device → bootstrap → playback →
 * signed fallback → public fallback. No signed URL, token, identity or key
 * is ever printed.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVICE_DIR = path.join(ROOT, 'services', 'python-decoder');
const IS_WINDOWS = process.platform === 'win32';
const VENV_PYTHON = path.join(
  SERVICE_DIR, '.venv',
  IS_WINDOWS ? 'Scripts' : 'bin',
  IS_WINDOWS ? 'python.exe' : 'python',
);
const DEFAULT_VID = '7704580213098679358';
const VID = /^\d{8,30}$/.test(process.argv[2] ?? '') ? process.argv[2] : DEFAULT_VID;
const CACHE_DIR = process.env.PYTHON_DECODER_CACHE_DIR
  || path.join(process.env.TMPDIR || (IS_WINDOWS ? process.env.TEMP || 'C:\\Temp' : '/tmp'), 'hongguo-sdk-playback');

const EXPECT = {
  'libmetasec_ml.so': [4501136, 'c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3'],
  'sdk-app-config.encoded': [304, '584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855'],
};

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(24)} ${detail}`);
}
function skip(name, detail) {
  console.log(`SKIP  ${name.padEnd(24)} ${detail}`);
}

(async () => {
  console.log(`vid=${VID}`);
  console.log(`cache=${CACHE_DIR}\n`);

  // 1. Environment
  record('Python venv', existsSync(VENV_PYTHON), existsSync(VENV_PYTHON) ? 'exists' : `missing: ${VENV_PYTHON}`);
  if (!existsSync(VENV_PYTHON)) {
    console.log('\nRun "pnpm run setup:python" first.');
    process.exitCode = 1;
    return;
  }

  // 2. SDK materials (hash verified locally, no network)
  const { createHash } = await import('node:crypto');
  for (const [name, [size, digest]] of Object.entries(EXPECT)) {
    const file = path.join(CACHE_DIR, name);
    if (!existsSync(file)) {
      record(`材料 ${name}`, false, 'missing (will be downloaded on first decode)');
      continue;
    }
    try {
      const buf = readFileSync(file);
      const actual = createHash('sha256').update(buf).digest('hex');
      record(`材料 ${name}`, buf.length === size && actual === digest,
        `${buf.length}/${size} bytes, sha256 ${actual === digest ? 'match' : 'MISMATCH'}`);
    } catch (error) {
      record(`材料 ${name}`, false, error instanceof Error ? error.message.slice(0, 60) : 'READ_ERROR');
    }
  }

  // 3. HTTP reachability of the three upstream hosts (no identity, no signing)
  const endpoints = [
    ['zlink 落地页', 'https://applink.novelquickapp.com/doRXv'],
    ['APK 分发', 'https://lf9-apk.ugapk.cn/package/apk/novelread/'],
    ['官网', 'https://hongguoduanju.com/'],
  ];
  for (const [name, url] of endpoints) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(12000),
        redirect: 'manual',
      });
      const ok = response.status === 200 || (response.status >= 300 && response.status < 400 && Boolean(response.headers.get('location')));
      record(`HTTP ${name}`, ok, `status=${response.status}`);
    } catch (error) {
      record(`HTTP ${name}`, false, error instanceof Error ? error.message.slice(0, 60) : 'UNKNOWN');
    }
  }

  // 4. Spawn decoder and check its protocol hop by hop
  const child = spawn(VENV_PYTHON, ['decode_service.py'], {
    cwd: SERVICE_DIR,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buffer = '';
  const pending = new Map();
  let nextId = 1;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      try {
        const reply = JSON.parse(line);
        const entry = pending.get(Number(reply.id));
        if (!entry) continue;
        pending.delete(Number(reply.id));
        clearTimeout(entry.timer);
        entry.resolve(reply);
      } catch { /* ignore malformed line */ }
    }
  });
  const request = (payload, timeoutMs = 40000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('TIMEOUT'));
    }, timeoutMs);
    pending.set(id, { resolve, timer });
    try {
      child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });

  try {
    // 5. ping: process alive + protocol framing
    try {
      const reply = await request({ cmd: 'ping' }, 8000);
      record('Decoder ping', reply.ok === true, reply.ok === true ? 'alive' : `reply=${JSON.stringify(reply).slice(0, 60)}`);
    } catch (error) {
      record('Decoder ping', false, error instanceof Error ? error.message : 'UNKNOWN');
    }

    // 6. decode: covers material download + device + bootstrap + playback in one call
    const started = Date.now();
    try {
      const reply = await request({ cmd: 'decode', video: VID }, 60000);
      if (reply.ok === true && reply.model && typeof reply.model === 'object') {
        const list = Array.isArray(reply.model.video_list) ? reply.model.video_list : [];
        record('SDK 解码全链路', true, `${list.length} 档清晰度, ${Date.now() - started}ms`);
      } else {
        const stage = typeof reply.stage === 'string' ? reply.stage.slice(0, 40) : 'UNKNOWN';
        const kind = typeof reply.kind === 'string' ? reply.kind.slice(0, 40) : '';
        record('SDK 解码全链路', false,
          `${kind ? `${stage}:${kind}` : stage}, ${Date.now() - started}ms`);
      }
    } catch (error) {
      record('SDK 解码全链路', false, error instanceof Error ? error.message : 'UNKNOWN');
    }
  } finally {
    try { child.stdin.write(`${JSON.stringify({ id: nextId++, cmd: 'quit' })}\n`); } catch { /* gone */ }
    child.kill();
  }

  // 7. Signed fallback (needs built packages)
  const signingDist = path.join(ROOT, 'packages', 'signing', 'dist', 'index.js');
  if (!existsSync(signingDist)) {
    skip('V5 签名路由', 'run "pnpm run build" first');
  } else {
    try {
      const {
        buildSignedRoutes,
        createNodeDeviceRequester,
        createNodeSignedRequester,
        createPlaybackDevice,
        parseSignedPlayResponse,
      } = await import(pathToFileURL(signingDist).href);
      const requester = createNodeSignedRequester();
      const identity = await createPlaybackDevice(createNodeDeviceRequester()).get();
      const routes = buildSignedRoutes(identity, VID, Date.now());
      let usable = 0;
      for (const route of routes) {
        try {
          const payload = await requester(route.url, route.init, 7000);
          if (parseSignedPlayResponse(payload, VID).length) usable++;
        } catch { /* route failed, counted below */ }
      }
      record('V5 签名路由', usable > 0, `${usable}/${routes.length} routes usable`);
    } catch (error) {
      record('V5 签名路由', false, error instanceof Error ? error.message.slice(0, 60) : 'UNKNOWN');
    }
  }

  // 8. Public fallback: detail API needs a BFF, so only report its address
  try {
    const response = await fetch('http://127.0.0.1:8787/api/config', {
      signal: AbortSignal.timeout(3000),
    });
    const config = await response.json();
    record('BFF /api/config', response.ok,
      `signedPlayback=${config.signedPlayback} pythonDecoder=${config.pythonDecoder}`);
  } catch {
    skip('BFF /api/config', 'no local BFF (dev server not running)');
  }

  const failed = results.filter((item) => !item.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  if (failed) process.exitCode = 1;
})();
