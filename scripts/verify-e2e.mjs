// End-to-end acceptance check for the core data chain. Starts no long-lived
// services; the Python sidecar is spawned briefly and always stopped.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERIES_ID = '7711182077240036377';
const KEYWORD = '全球死考';
const IS_WINDOWS = process.platform === 'win32';
const VENV_PYTHON = path.join(
  ROOT, 'services', 'python-decoder', '.venv',
  IS_WINDOWS ? 'Scripts' : 'bin',
  IS_WINDOWS ? 'python.exe' : 'python',
);

for (const file of ['packages/core/dist/node.js', 'packages/signing/dist/index.js']) {
  if (!existsSync(path.join(ROOT, file))) {
    console.error(`Missing ${file}; run "pnpm run build" first.`);
    process.exit(1);
  }
}
if (!existsSync(VENV_PYTHON)) {
  console.error('Python decoder venv missing; run "pnpm run setup:python" first.');
  process.exit(1);
}

const distImport = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href);
const { createNodeHongguoClient } = await distImport('packages/core/dist/node.js');
const {
  createPlaybackDevice,
  createNodeDeviceRequester,
  createNodeSignedRequester,
  createSignedEpisodeListClient,
  createSignedSearchClient,
  parseSdkPlayResponse,
  createMediaProxy,
} = await distImport('packages/signing/dist/index.js');

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

function spawnDecoder() {
  const child = spawn(VENV_PYTHON, ['decode_service.py'], {
    cwd: path.join(ROOT, 'services', 'python-decoder'),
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
      } catch {
        // Ignore malformed lines from a child we are about to discard.
      }
    }
  });
  return {
    request(payload, timeoutMs = 25000) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('PYTHON_TIMEOUT'));
        }, timeoutMs);
        pending.set(id, { resolve, timer });
        child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      });
    },
    stop() {
      try { child.stdin.write(`${JSON.stringify({ id: nextId++, cmd: 'quit' })}\n`); } catch { /* gone */ }
      child.kill();
    },
  };
}

const device = createPlaybackDevice(createNodeDeviceRequester());
const requester = createNodeSignedRequester();
const episodesRequester = createNodeSignedRequester({
  preserveLargeIntegerFields: ['series_id', 'vid'],
});
const listClient = createSignedEpisodeListClient({ device, requester: episodesRequester });
const api = createNodeHongguoClient({
  episodeListPort: { fetchEpisodeList: (id, options) => listClient.fetchEpisodeList(id, options) },
});
const mediaProxy = createMediaProxy();
const decoder = spawnDecoder();

let detail;
let decodeVid;
try {
  try {
    const result = await api.search(KEYWORD);
    record('官网搜索', result.items.length > 0, `${result.items.length} 条`);
  } catch (error) {
    record('官网搜索', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  try {
    const client = createSignedSearchClient({ device, requester });
    const result = await client.search(KEYWORD);
    record('App 签名搜索', result.items.length > 0, `${result.items.length} 条`);
  } catch (error) {
    record('App 签名搜索', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  try {
    detail = await api.getDetail(SERIES_ID);
    decodeVid = detail.episodes[5]?.appVid ?? detail.episodes[5]?.vid;
    record('详情补全', detail.total >= (detail.announcedTotal ?? 0) && Boolean(decodeVid),
      `${detail.total}/${detail.announcedTotal} 集, appVid=${Boolean(detail.episodes[0]?.appVid)}`);
  } catch (error) {
    record('详情补全', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  try {
    const result = await api.findSequels({ seriesId: SERIES_ID, title: detail?.title ?? '' });
    record('续作查找', result.success, `${result.results.length} 个后续季`);
  } catch (error) {
    record('续作查找', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  const started = Date.now();
  let options = [];
  try {
    const reply = await decoder.request({ cmd: 'decode', video: decodeVid });
    if (reply.ok !== true) throw new Error(reply.stage ?? 'DECODE_FAILED');
    options = parseSdkPlayResponse(reply.model, decodeVid);
    record('SDK 解码', options.length > 0, `${options.length} 档, ${options[0]?.quality ?? '-'}`);
  } catch (error) {
    record('SDK 解码', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  try {
    const lowest = options.slice().sort((a, b) => (a.width ?? 0) * (a.height ?? 0) - (b.width ?? 0) * (b.height ?? 0))[0];
    if (!lowest) throw new Error('NO_OPTION');
    const token = mediaProxy.register({ url: lowest.url, spadeA: lowest.spadeA });
    const media = await mediaProxy.serve(token);
    const magic = media.body.subarray(4, 8).toString('latin1');
    record('媒体解密', media.status === 200 && magic === 'ftyp',
      `${media.status}, ${media.body.length} bytes, ${magic}`);
  } catch (error) {
    record('媒体解密', false, error instanceof Error ? error.message.slice(0, 80) : 'UNKNOWN');
  }

  record('取源耗时', Date.now() - started < 10000, `${Date.now() - started}ms`);
} finally {
  decoder.stop();
}

const failed = results.filter((item) => !item.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exitCode = 1;
