import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PID_FILE = path.join(ROOT, '.dev-pids.json');
const PORTS = [8787, 5173];
const IS_WINDOWS = process.platform === 'win32';
const cliDryRun = process.argv.includes('--dry-run');

function fromPidFile() {
  if (!existsSync(PID_FILE)) return [];
  try {
    const data = JSON.parse(readFileSync(PID_FILE, 'utf8'));
    return Array.isArray(data.pids) ? data.pids.filter((pid) => Number.isInteger(pid) && pid > 0) : [];
  } catch {
    return [];
  }
}

function windowsTargets() {
  const script =
    `$pids = @(); ` +
    `foreach ($p in @(${PORTS.join(',')})) { ` +
    `Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | ` +
    `ForEach-Object { $pids += $_.OwningProcess } }; ` +
    `$exclude = @(); $cur = $PID; ` +
    `while ($cur) { $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$cur" -ErrorAction SilentlyContinue; ` +
    `if (-not $proc) { break }; $exclude += $proc.ProcessId; $cur = $proc.ParentProcessId }; ` +
    `Get-CimInstance Win32_Process | Where-Object { ` +
    `( ` +
    `($_.CommandLine -like "*$env:HG_STOP_ROOT*" -and ` +
    `($_.CommandLine -like '*concurrently*' -or $_.CommandLine -like '*tsx*' -or ` +
    `$_.CommandLine -like '*vite*' -or $_.CommandLine -like '*decode_service.py*' -or ` +
    `$_.CommandLine -like '*launch.mjs*')) -or ` +
    `($_.CommandLine -like '*pnpm*' -and $_.CommandLine -like '*@hongguo*') ` +
    `) -and $exclude -notcontains $_.ProcessId ` +
    `} | ForEach-Object { $pids += $_.ProcessId }; ` +
    `$pids | Where-Object { $_ -and $exclude -notcontains $_ } | Sort-Object -Unique`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    env: { ...process.env, HG_STOP_ROOT: ROOT },
  });
  return (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

function posixTargets() {
  const commands = [
    ...PORTS.map((port) => `lsof -nP -iTCP:${port} -sTCP:LISTEN -t 2>/dev/null || true`),
    `ancestors="$$"; p=$$; while [ -n "$p" ]; do p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' '); [ -n "$p" ] && ancestors="$ancestors $p"; done`,
    `for pid in $(ps -eo pid=,args= | grep -E "${ROOT}|@hongguo" | grep -E 'concurrently|tsx|vite|decode_service.py|launch.mjs|@hongguo' | grep -v grep | awk '{print $1}'); do ` +
      `case " $ancestors " in *" $pid "*) ;; *) echo "$pid";; esac; done`,
  ];
  const result = spawnSync('bash', ['-c', commands.join('; ')], { encoding: 'utf8' });
  return (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0 && pid !== process.pid);
}

async function killPid(pid) {
  // A target that is already gone counts as stopped — keeps `pnpm stop`
  // idempotent instead of failing on stale pidfile / port-scan entries.
  const alive =
    IS_WINDOWS
      ? spawnSync('tasklist', ['//FI', `PID eq ${pid}`], { encoding: 'utf8' }).stdout
          .includes(String(pid))
      : spawnSync('kill', ['-0', String(pid)], { stdio: 'ignore' }).status === 0;
  if (!alive) return true;
  if (IS_WINDOWS) {
    return spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }).status === 0;
  }
  const result = spawnSync('kill', ['-TERM', String(pid)], { stdio: 'ignore' });
  if (result.status !== 0) return false;
  await new Promise((resolve) => setTimeout(resolve, 600));
  const stillAlive = spawnSync('kill', ['-0', String(pid)], { stdio: 'ignore' }).status === 0;
  if (stillAlive) spawnSync('kill', ['-KILL', String(pid)], { stdio: 'ignore' });
  return true;
}

export function collectTargets() {
  return [...new Set([...fromPidFile(), ...(IS_WINDOWS ? windowsTargets() : posixTargets())])];
}

/** Stops all project services. Returns the pids that were targeted. */
export async function stopProjectServices(options = {}) {
  const quiet = options.quiet === true;
  const dryRun = options.dryRun === true;
  const pids = collectTargets();
  if (pids.length === 0) {
    if (!quiet) console.info('[stop] no project services found');
    return [];
  }
  if (!quiet) console.info(`[stop] ${dryRun ? 'would stop' : 'stopping'} pids: ${pids.join(', ')}`);
  if (dryRun) return pids;
  const results = [];
  for (const pid of pids) results.push([pid, await killPid(pid)]);
  if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
  const failed = results.filter(([, ok]) => !ok).map(([pid]) => pid);
  if (!quiet) {
    if (failed.length) console.warn(`[stop] failed to stop: ${failed.join(', ')}`);
    else console.info('[stop] all project services stopped');
  }
  if (failed.length) process.exitCode = 1;
  return pids;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopProjectServices({ dryRun: cliDryRun }).catch((error) => {
    console.error(`[stop] ${error instanceof Error ? error.message : 'UNKNOWN'}`);
    process.exit(1);
  });
}
