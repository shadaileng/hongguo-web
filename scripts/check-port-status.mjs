import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => {
  const file = path.join(ROOT, relative);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
const hasFile = (relative) => existsSync(path.join(ROOT, relative));
const hasText = (relative, pattern) => pattern.test(read(relative));

const checks = [
  ['官网目录/搜索/详情/分集解析', [
    hasFile('packages/core/src/providers/catalog.ts'),
    hasFile('packages/core/src/providers/search.ts'),
    hasFile('packages/core/src/providers/episodes.ts'),
    hasFile('packages/core/src/providers/play.ts'),
  ]],
  ['令牌 vid 与 19 位精度', [
    hasText('packages/core/src/util/url.ts', /isValidVid/),
    hasText('packages/signing/src/client.ts', /preserveLargeIntegers/),
  ]],
  ['搜索重试与错误分类', [
    hasText('packages/core/src/constants.ts', /SEARCH_RETRIES/),
    hasText('packages/core/src/service.ts', /failureMessage/),
  ]],
  ['近期上新', [
    hasFile('packages/signing/src/catalog.ts'),
    hasText('apps/server/src/app.ts', /\/new-releases/),
  ]],
  ['搜索联想', [
    hasFile('packages/core/src/providers/suggest.ts'),
    hasText('apps/server/src/app.ts', /\/suggest/),
    hasText('apps/web/src/components/ui/SearchBox.vue', /suggest/),
  ]],
  ['分集补全与 appVid 映射', [
    hasText('packages/core/src/providers/episodes.ts', /mergeEpisodeList/),
    hasText('packages/core/src/providers/episodes.ts', /findAppVid/),
    hasText('packages/core/src/types.ts', /appVid/),
  ]],
  ['匿名设备/V5/签名路由', [
    hasFile('packages/signing/src/device.ts'),
    hasFile('packages/signing/src/v5.ts'),
    hasText('packages/signing/src/client.ts', /buildSignedRoutes/),
  ]],
  ['App 分集详情接口', [hasFile('packages/signing/src/episodes.ts')]],
  ['App 签名搜索', [
    hasFile('packages/signing/src/search.ts'),
    hasFile('packages/signing/src/search-crypto.ts'),
    hasText('apps/server/src/signed-playback.ts', /createSignedSearchClient/),
  ]],
  ['续作/补搜与详情辅助数据', [
    hasFile('packages/core/src/providers/series.ts'),
    hasText('packages/core/src/service.ts', /searchSeries/),
    hasText('apps/server/src/app.ts', /\/series\/sequels/),
    hasText('packages/core/src/types.ts', /seasonGroupId/),
  ]],
  ['清晰度 6 档选择', [
    hasText('packages/signing/src/quality.ts', /360p/),
    hasText('apps/web/src/stores/settings.ts', /360p/),
    hasText('packages/schema/src/pages.ts', /540p/),
  ]],
  ['CENC 解密与 Range 代理', [
    hasFile('packages/signing/src/content-key.ts'),
    hasFile('packages/signing/src/mp4.ts'),
    hasFile('packages/signing/src/media-proxy.ts'),
  ]],
  ['SDK 模型解析', [
    hasText('packages/signing/src/client.ts', /parseSdkPlayResponse/),
    hasText('apps/server/src/signed-playback.ts', /parseSdkPlayResponse/),
  ]],
  ['Python 解码 sidecar', [
    hasFile('services/python-decoder/decode_service.py'),
    hasFile('services/python-decoder/requirements.txt'),
    hasFile('services/python-decoder/phone_account/medusa_wire_tables.json'),
    hasFile('apps/server/src/python-decoder.ts'),
  ]],
  ['外部片源适配器', [hasFile('packages/core/src/providers/external.ts')]],
  ['Schema 驱动 UI 与 BFF', [
    hasFile('packages/schema/src/pages.ts'),
    hasFile('apps/web/src/components/SchemaPage.vue'),
    hasFile('apps/server/src/app.ts'),
  ]],
  ['全局 Toast 操作反馈', [
    hasFile('apps/web/src/stores/toast.ts'),
    hasFile('apps/web/src/components/ui/ToastHost.vue'),
    hasText('apps/web/src/App.vue', /ToastHost/),
  ]],
  ['一键启动/停止', [
    hasFile('scripts/launch.mjs'),
    hasFile('scripts/stop.mjs'),
    hasText('package.json', /"stop":/),
  ]],
  ['端到端验收脚本', [
    hasFile('scripts/verify-e2e.mjs'),
    hasText('package.json', /"verify:e2e":/),
  ]],
  ['长期跟踪文档', [
    hasFile('docs/references/02-原项目移植进度跟踪.md'),
    hasText('docs/.vitepress/config.mts', /02-原项目移植进度跟踪/),
  ]],
];

let failed = 0;
console.log('| 能力 | 状态 |');
console.log('|---|:---:|');
for (const [name, results] of checks) {
  const ok = results.every(Boolean);
  if (!ok) failed += 1;
  console.log(`| ${name} | ${ok ? '✅' : '❌'} |`);
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
if (failed) process.exitCode = 1;
