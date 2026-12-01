/**
 * Diagnostic: replay the first signed route with curl instead of Node fetch.
 * This distinguishes an undici/TLS-fingerprint refusal from an upstream
 * gateway drop. Secrets are written to a temp dir and deleted afterwards.
 * Run after `pnpm build`:  pnpm check:signed:curl [vid]
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildSignedRoutes,
  createNodeDeviceRequester,
  createPlaybackDevice,
  parseSignedPlayResponse,
} from '@hongguo/signing';

const vid = process.argv[2] ?? '7704580213098679358';
const dir = mkdtempSync(path.join(tmpdir(), 'hongguo-signed-'));
try {
  const device = createPlaybackDevice(createNodeDeviceRequester());
  let identity;
  try {
    identity = await device.get();
    console.log(`device: ok (id length ${identity.device_id.length})`);
  } catch (error) {
    console.log(`device: FAILED (${error?.registrationFailure ?? error?.message ?? 'UNKNOWN'})`);
    process.exit(1);
  }

  const route = buildSignedRoutes(identity, vid, Date.now())[0];
  if (!route) process.exit(1);
  const host = new URL(route.url).hostname;
  const bodyPath = path.join(dir, 'payload.bin');
  const outPath = path.join(dir, 'response.bin');
  const configPath = path.join(dir, 'curl.cfg');
  if (route.init.body) writeFileSync(bodyPath, route.init.body);

  const config = [
    `url = ${JSON.stringify(route.url)}`,
    `request = ${JSON.stringify(route.init.method)}`,
    ...Object.entries(route.init.headers).map(([name, value]) =>
      `header = ${JSON.stringify(`${name}: ${value}`)}`),
    ...(route.init.body ? [`data-binary = ${JSON.stringify(`@${bodyPath}`)}`] : []),
  ].join('\n');
  writeFileSync(configPath, config, 'utf8');

  const result = spawnSync('curl', ['-sS', '-K', configPath, '-o', outPath, '-w', '%{http_code} %{size_download}'], {
    encoding: 'utf8',
    timeout: 15000,
  });
  if (result.error || result.status !== 0) {
    console.log(`curl: FAILED (${result.error?.message ?? `exit ${result.status}`})`);
    process.exit(1);
  }
  const [statusText, sizeText] = (result.stdout ?? '').trim().split(/\s+/);
  console.log(`route: ${route.id} @ ${host}`);
  console.log(`curl: HTTP ${statusText}, ${sizeText} bytes`);
  if (statusText === '200' && Number(sizeText) > 0) {
    try {
      const payload = JSON.parse(readFileSync(outPath, 'utf8'));
      const options = parseSignedPlayResponse(payload, vid);
      console.log(`usable options: ${options.length}`);
      process.exit(options.length > 0 ? 0 : 2);
    } catch {
      console.log('response: not JSON');
      process.exit(2);
    }
  }
  process.exit(2);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
