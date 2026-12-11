#!/usr/bin/env node
/**
 * E4 通知实验：暂停/恢复本项目 Worker，并查看通知队列积压。
 *
 *   pnpm experiment:worker status
 *   pnpm experiment:worker pause
 *   pnpm experiment:worker resume
 *
 * 只操作本仓库 apps/worker 的进程；不操作其他项目或全局 Docker。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PID_FILE = path.join(ROOT, '.local', 'worker.pid');

function loadEnv() {
  const file = path.join(ROOT, '.env');
  const env = {};
  if (!existsSync(file)) {
    return env;
  }
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) {
      env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

const env = { ...loadEnv(), ...process.env };

function isAlive(pid) {
  if (process.platform === 'win32') {
    const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`], { encoding: 'utf8' });
    return (result.stdout ?? '').includes(String(pid));
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function findWorkerPids() {
  if (existsSync(PID_FILE)) {
    const raw = readFileSync(PID_FILE, 'utf8').trim();
    const pid = Number(raw);
    if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) {
      return [pid];
    }
    return [];
  }
  if (process.platform !== 'win32') {
    const result = spawnSync('pgrep', ['-f', 'apps/worker/src/main.ts'], { encoding: 'utf8' });
    return (result.stdout ?? '')
      .split(/\s+/)
      .filter((value) => /^\d+$/.test(value))
      .map(Number);
  }
  const result = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | Where-Object { $_.CommandLine -like '*ts-node/register/transpile-only*' -and $_.CommandLine -like '*src/main.ts*' -and $_.CommandLine -notlike '*apps*api*' } | Select-Object -ExpandProperty ProcessId",
    ],
    { encoding: 'utf8' },
  );
  return (result.stdout ?? '')
    .split(/\r?\n/)
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
}

async function queueStatus() {
  const management = env.RABBITMQ_MANAGEMENT_URL ?? 'http://localhost:15672';
  const auth = Buffer.from(
    `${env.RABBITMQ_USER ?? 'guihua'}:${env.RABBITMQ_PASSWORD ?? 'guihua_dev'}`,
  ).toString('base64');
  const queues = ['notifications', 'notifications.retry', 'notifications.failed'].map((suffix) => {
    const namespace = (env.QUEUE_NAMESPACE ?? 'guihua.').replace(/\.$/, '.');
    return `${namespace}${suffix}`;
  });
  for (const queue of queues) {
    const response = await fetch(`${management}/api/queues/%2F/${encodeURIComponent(queue)}`, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (!response.ok) {
      console.log(`${queue}: 无法读取（${response.status}）`);
      continue;
    }
    const body = await response.json();
    console.log(
      `${queue}: ready=${body.messages_ready ?? 0} unacked=${body.messages_unacknowledged ?? 0} consumers=${body.consumers ?? 0}`,
    );
  }
}

function pause() {
  const pids = findWorkerPids();
  if (pids.length === 0) {
    console.log('没有运行中的 Worker');
    return;
  }
  for (const pid of pids) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  }
  console.log(`已暂停 Worker：${pids.join(', ')}；消息将留在队列中。`);
}

function resume() {
  const envFile = path.join(ROOT, 'apps', 'worker', 'src', 'main.ts');
  if (!existsSync(envFile)) {
    throw new Error('找不到 Worker 入口');
  }
  const child = spawn(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/main.ts'], {
    cwd: path.join(ROOT, 'apps', 'worker'),
    env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  console.log(`已恢复 Worker：pid=${child.pid}`);
}

const command = process.argv[2] ?? 'status';
if (command === 'status') {
  const pids = findWorkerPids();
  console.log(`Worker 进程：${pids.length > 0 ? pids.join(', ') : '未运行'}`);
  queueStatus().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else if (command === 'pause') {
  pause();
} else if (command === 'resume') {
  resume();
} else {
  console.error('用法：pnpm experiment:worker status|pause|resume');
  process.exit(2);
}
