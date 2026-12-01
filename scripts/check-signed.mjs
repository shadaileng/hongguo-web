/**
 * Offline-safe diagnostic for the signed playback path.
 * Run after `pnpm build`:  pnpm check:signed [vid]
 *
 * Prints one line per upstream route (status / byte length / usable options).
 * Never prints signed URLs, device identity, keys or response bodies.
 */
import {
  buildSignedRoutes,
  createNodeDeviceRequester,
  createNodeSignedRequester,
  createPlaybackDevice,
  parseSignedPlayResponse,
} from '@hongguo/signing';

const vid = process.argv[2] ?? '7704580213098679358';
const requester = createNodeSignedRequester();
const device = createPlaybackDevice(createNodeDeviceRequester());

let identity;
try {
  identity = await device.get();
  console.log(`device: ok (id length ${identity.device_id.length})`);
} catch (error) {
  console.log(`device: FAILED (${error?.registrationFailure ?? error?.message ?? 'UNKNOWN'})`);
  process.exit(1);
}

const routes = buildSignedRoutes(identity, vid, Date.now());
let usable = 0;
for (const route of routes) {
  const host = new URL(route.url).hostname;
  try {
    const payload = await requester(route.url, route.init, 7000);
    const options = parseSignedPlayResponse(payload, vid);
    if (options.length) usable++;
    console.log(
      `${route.id.padEnd(16)} ${host.padEnd(38)} OK options=${options.length}`,
    );
  } catch (error) {
    console.log(
      `${route.id.padEnd(16)} ${host.padEnd(38)} FAIL ${error instanceof Error ? error.message : 'UNKNOWN'}`,
    );
  }
}
console.log(usable > 0 ? `SIGNED PLAYBACK AVAILABLE (${usable} routes)` : 'SIGNED PLAYBACK UNAVAILABLE');
process.exit(usable > 0 ? 0 : 2);
