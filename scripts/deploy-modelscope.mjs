#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY_RUN = process.argv.includes('--dry-run');

let sensitiveValues = [];

const logInfo = (message) => console.log(`[INFO]  ${message}`);
const logOk = (message) => console.log(`[OK]    ${message}`);
const logWarn = (message) => console.log(`[WARN]  ${message}`);
const fail = (message) => {
  throw new Error(message);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function redact(text) {
  let output = String(text ?? '');
  for (const value of sensitiveValues) {
    if (value) output = output.split(value).join('***');
  }
  return output.replace(/https:\/\/oauth2:[^@]+@/g, 'https://oauth2:***@');
}

function loadEnvFile() {
  const file = path.join(ROOT, '.env.modelscope');
  if (!existsSync(file)) return {};

  const values = {};
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const equals = line.indexOf('=');
    if (equals < 1) continue;

    const key = line.slice(0, equals).trim().replace(/^export\s+/, '');
    let value = line.slice(equals + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

const fileValues = loadEnvFile();
const pick = (key, fallback = '') => {
  const fromEnv = process.env[key];
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  const fromFile = fileValues[key];
  if (fromFile !== undefined && fromFile !== '') return fromFile;
  return fallback;
};

function asBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  const normalized = String(value).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

const TOKEN = pick('MODEL_SCOPE_TOKEN');
const USERNAME = pick('MODEL_SCOPE_USERNAME');
const STUDIO = pick('MODEL_SCOPE_STUDIO_NAME', 'hongguo-drama-web');
const VISIBILITY = asBool(pick('MODEL_SCOPE_VISIBILITY'), false);
const MS_API_BASE = pick('MS_API_BASE', 'https://modelscope.cn/openapi/v1').replace(/\/$/, '');
const MS_HOST = pick('MS_HOST', 'www.modelscope.cn');
const AUTH_SECRET = pick('AUTH_SECRET');
const WAIT_FOR_HEALTH = asBool(pick('WAIT_FOR_HEALTH'), false);

const OPTIONAL_SECRET_KEYS = [
  'AUTH_ENABLED',
  'ALLOW_REGISTRATION',
  'SIGNED_PLAYBACK_ENABLED',
  'PYTHON_DECODER_ENABLED',
  'PLAY_RETRY_ENABLED',
  'LOG_LEVEL',
  'TZ',
  'ALLOWED_ORIGINS',
];
const OPTIONAL_SECRETS = OPTIONAL_SECRET_KEYS.map((key) => [key, pick(key)])
  .filter(([, value]) => value !== '');

sensitiveValues = [TOKEN, AUTH_SECRET, ...OPTIONAL_SECRETS.map(([, value]) => value)].filter(Boolean);

function validateInputs() {
  const missing = [
    ['MODEL_SCOPE_TOKEN', TOKEN],
    ['MODEL_SCOPE_USERNAME', USERNAME],
    ['AUTH_SECRET', AUTH_SECRET],
  ].filter(([, value]) => !value);
  if (missing.length > 0) {
    fail(`缺少必填配置：${missing.map(([key]) => key).join('、')}（检查环境变量或 .env.modelscope）`);
  }

  const placeholders = new Set([
    'modelscope_xxxxxxxxxxxxxxxxx',
    'your-modelscope-username',
    '<your-modelscope-token>',
    '<your-modelscope-username>',
    '<your-auth-secret>',
  ]);
  for (const [key, value] of [
    ['MODEL_SCOPE_TOKEN', TOKEN],
    ['MODEL_SCOPE_USERNAME', USERNAME],
    ['AUTH_SECRET', AUTH_SECRET],
  ]) {
    if (placeholders.has(value) || (value.includes('<') && value.includes('>'))) {
      fail(`${key} 仍是占位符，请填入实际值`);
    }
  }

  const configPath = path.join(ROOT, 'modelscope', 'ms_deploy.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (
    config.sdk_type !== 'docker' ||
    config.port !== 7860 ||
    config.resource_configuration !== 'platform/2v-cpu-16g-mem'
  ) {
    fail('modelscope/ms_deploy.json 配置不符合预期（docker / 7860 / platform/2v-cpu-16g-mem）');
  }
  if (!existsSync(path.join(ROOT, 'modelscope', 'Dockerfile'))) {
    fail('modelscope/Dockerfile 不存在');
  }
}

const SDK_ASSETS = [
  ['libmetasec_ml.so', 'c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3'],
  ['sdk-app-config.encoded', '584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855'],
];

function validateSdkAssets() {
  const dir = pick('HONGGUO_SDK_ASSETS_DIR');
  if (!dir) {
    logInfo('未设置 HONGGUO_SDK_ASSETS_DIR：SDK 材料不随代码推送，运行时按既有链路下载/降级');
    return;
  }

  for (const [name, expected] of SDK_ASSETS) {
    const file = path.resolve(dir, name);
    if (!existsSync(file)) fail(`SDK 材料缺失：${name}`);
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (actual !== expected) fail(`SDK 材料 hash 不匹配：${name}`);
    logOk(`${name} hash 校验通过（不随代码推送）`);
  }
}

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  '.vite',
  'coverage',
  '.venv',
  '__pycache__',
  'data',
  '.git',
]);

function shouldIgnore(base, source) {
  const relative = path.relative(base, source);
  if (!relative) return false;
  const parts = relative.split(path.sep);
  if (parts.some((part) => IGNORED_DIRS.has(part))) return true;
  if (/\.(log|pyc|pyo|sqlite)$/.test(source) || /\.test\.ts$/.test(source)) return true;
  return false;
}

function copyDeploymentFiles(target) {
  const copyFile = (relative, destination = relative) => {
    const source = path.join(ROOT, relative);
    if (!existsSync(source)) fail(`缺少部署文件：${relative}`);
    cpSync(source, path.join(target, destination));
  };
  const copyDir = (relative) => {
    const source = path.join(ROOT, relative);
    if (!existsSync(source)) fail(`缺少部署目录：${relative}`);
    cpSync(source, path.join(target, relative), {
      recursive: true,
      filter: (item) => !shouldIgnore(source, item),
    });
  };

  copyFile('modelscope/Dockerfile', 'Dockerfile');
  copyFile('modelscope/ms_deploy.json', 'ms_deploy.json');
  copyFile('.dockerignore');
  for (const file of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
  ]) {
    copyFile(file);
  }
  for (const dir of ['apps', 'packages', 'services/python-decoder']) {
    copyDir(dir);
  }

  logOk(`部署文件已打包（${readdirSync(target).length} 个顶层条目）`);
}

function runGit(args, cwd, { allowFailure = false } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
  if (result.error) fail(`无法执行 git ${args[0]}：${result.error.message}`);
  if (result.status !== 0 && !allowFailure) {
    const detail = redact(result.stderr || result.stdout || `exit ${result.status}`).trim();
    fail(`git ${args[0]} 失败：${detail}`);
  }
  return {
    status: result.status ?? 1,
    stdout: redact(result.stdout ?? ''),
    stderr: redact(result.stderr ?? ''),
  };
}

async function prepareGitBase(target, { created = false } = {}) {
  const remote = `https://oauth2:${TOKEN}@${MS_HOST}/studios/${USERNAME}/${STUDIO}.git`;

  runGit(['init', '-q'], target);
  runGit(['symbolic-ref', 'HEAD', 'refs/heads/master'], target);
  runGit(['config', 'user.name', USERNAME], target);
  runGit(['config', 'user.email', `${USERNAME}@users.modelscope.cn`], target);
  runGit(['remote', 'add', 'origin', remote], target);

  // 刚创建的创空间 Git 仓库可能尚未就绪；重试后再判定为空仓库。
  const maxAttempts = created ? 6 : 2;
  let fetched = { status: 1 };
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    fetched = runGit(['fetch', 'origin', 'master'], target, { allowFailure: true });
    if (fetched.status === 0) break;
    if (attempt < maxAttempts) await sleep(5_000);
  }

  if (fetched.status === 0) {
    runGit(['checkout', '-q', '-B', 'master', 'FETCH_HEAD'], target);
    logInfo('已基于远端 master 建立基底');
  } else {
    runGit(['checkout', '-q', '-B', 'master'], target);
    logInfo('远端暂无可用 master，创建空分支（首次部署）');
  }
}

function commitAndPush(target) {
  runGit(['add', '-A'], target);
  const changed = runGit(['diff', '--cached', '--quiet'], target, { allowFailure: true }).status !== 0;
  if (changed) {
    runGit(['commit', '-q', '-m', `deploy: ${new Date().toISOString()}`], target);
    logOk('已创建部署提交');
  } else {
    logInfo('内容与远端基底一致，跳过新提交');
  }

  const push = runGit(['push', '-u', 'origin', 'master'], target, { allowFailure: true });
  if (push.status === 0) {
    logOk('代码已推送到魔搭创空间 master 分支（未使用 force push）');
    return;
  }

  const detail = (push.stderr || push.stdout || `exit ${push.status}`).trim();
  if (/fetch first|non-fast-forward|rejected/i.test(detail)) {
    logWarn('远端 master 有新提交，尝试基于远端 rebase 后重推');
    const fetched = runGit(['fetch', 'origin', 'master'], target, { allowFailure: true });
    if (fetched.status === 0) {
      const rebased = runGit(['rebase', 'FETCH_HEAD'], target, { allowFailure: true });
      if (rebased.status === 0) {
        const retry = runGit(['push', '-u', 'origin', 'master'], target, { allowFailure: true });
        if (retry.status === 0) {
          logOk('代码已推送到魔搭创空间 master 分支（rebase 后重试成功，未使用 force push）');
          return;
        }
        fail(`git push 重试失败：${(retry.stderr || retry.stdout || `exit ${retry.status}`).trim()}`);
      }
      fail(`git rebase 失败：${(rebased.stderr || rebased.stdout || `exit ${rebased.status}`).trim()}`);
    }
  }
  fail(`git push 失败：${detail}`);
}

function studioPath() {
  return `/studios/${encodeURIComponent(USERNAME)}/${encodeURIComponent(STUDIO)}`;
}

function isApiError(data) {
  return Boolean(data && (data.error || data.success === false));
}

function messageOf(data) {
  return data?.error?.message || data?.message || data?.error || data?.msg || '';
}

async function apiRequest(pathname, { method = 'GET', body } = {}) {
  const response = await fetch(`${MS_API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text.slice(0, 200) };
  }
  return { ok: response.ok, status: response.status, data };
}

async function ensureStudio() {
  const existing = await apiRequest(studioPath());
  if (existing.ok && !isApiError(existing.data)) {
    logOk('创空间已存在，自动复用');
    return false;
  }
  if (existing.status !== 404) {
    fail(`预检创空间失败（HTTP ${existing.status}）：${redact(messageOf(existing.data))}`);
  }

  const created = await apiRequest('/studios', {
    method: 'POST',
    body: {
      owner: USERNAME,
      repo_name: STUDIO,
      sdk_type: 'docker',
      display_name: '红果短剧 Web',
      private: VISIBILITY,
    },
  });
  if (!created.ok || isApiError(created.data)) {
    fail(`创建创空间失败（HTTP ${created.status}）：${redact(messageOf(created.data))}`);
  }
  logOk('创空间创建成功');
  return true;
}

async function setSecrets() {
  const entries = [['AUTH_SECRET', AUTH_SECRET], ...OPTIONAL_SECRETS];
  for (const [key, value] of entries) {
    if (!value) continue;
    const result = await apiRequest(`${studioPath()}/secrets`, {
      method: 'POST',
      body: { key, value },
    });
    if (!result.ok || isApiError(result.data)) {
      logWarn(`${key} Secret 设置失败（HTTP ${result.status}）：${redact(messageOf(result.data))}`);
    } else {
      logOk(`${key} Secret 已设置`);
    }
  }
}

async function triggerDeploy() {
  const result = await apiRequest(`${studioPath()}/deploy`, { method: 'POST', body: {} });
  if (result.ok && !isApiError(result.data)) {
    logOk('已提交创空间部署请求');
  } else {
    logWarn(`部署触发失败（HTTP ${result.status}），魔搭通常在 push 后自动构建`);
  }
}

function studioUrl() {
  return `https://${USERNAME}-${STUDIO}.ms.show`;
}

async function waitForHealth() {
  const url = `${studioUrl()}/api/health`;
  logInfo(`等待创空间构建，最长约 7 分钟：${url}`);
  let code = '';

  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      code = String(response.status);
      if (response.ok) {
        logOk('健康检查通过，服务已就绪');
        return;
      }
    } catch {
      code = '无响应';
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }

  logWarn(`/api/health 未在约 7 分钟内返回 200（最后结果：${code}），请查看创空间构建/运行日志`);
}

async function main() {
  validateInputs();
  validateSdkAssets();

  const target = mkdtempSync(path.join(tmpdir(), 'hongguo-ms-'));
  try {
    // 先创建/确认创空间，再拉远端 master；否则首次创建后远端可能带初始提交。
    const created = !DRY_RUN && (await ensureStudio());
    if (!DRY_RUN) await prepareGitBase(target, { created });
    copyDeploymentFiles(target);

    if (DRY_RUN) {
      logOk('离线自检通过：配置合法、部署文件完整、日志未输出任何密钥');
      logInfo(`将推送到 ${USERNAME}/${STUDIO}；Dry-run 未调用 API、未推送`);
      return;
    }

    await setSecrets();
    commitAndPush(target);
    await triggerDeploy();

    logOk(`创空间地址：${studioUrl()}`);
    logInfo('构建在魔搭侧异步进行，可用 WAIT_FOR_HEALTH=1 等待 /api/health');
    if (WAIT_FOR_HEALTH) await waitForHealth();
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[ERROR] ${redact(error?.message ?? error)}`);
  process.exitCode = 1;
});
