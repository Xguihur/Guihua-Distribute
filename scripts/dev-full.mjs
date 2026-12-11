#!/usr/bin/env node
/**
 * 本仓库唯一推荐入口：准备中间件、迁移与种子、两个 API、Worker、网关与页面。
 * 只管理本项目创建的进程与 Compose project，不终止其他项目的服务。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGatewayConfig } from './nginx-config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv(file) {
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

const fileEnv = loadEnv(path.join(ROOT, '.env'));
const env = { ...fileEnv, ...process.env };

const ports = {
  apiA: Number(env.API_A_PORT ?? 3100),
  apiB: Number(env.API_B_PORT ?? 3101),
  gateway: Number(env.GATEWAY_PORT ?? 8080),
  web: Number(env.WEB_PORT ?? 5173),
  postgres: 5432,
  redis: 6379,
  rabbit: 5672,
};

const children = [];
let shuttingDown = false;

function log(tag, message) {
  process.stdout.write(`[${tag}] ${message}\n`);
}

function portOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(700);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: { ...env, ...(options.env ?? {}) },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 失败：\n${result.stdout ?? ''}${result.stderr ?? ''}`);
  }
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

async function waitForPort(label, port, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portOpen(port)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`${label} 在 ${timeoutMs / 1000}s 内未监听端口 ${port}`);
}

function startInfra() {
  if (process.platform === 'win32' && env.INFRA_BACKEND !== 'docker') {
    // 本机验证环境：WSL2 内的真实 PostgreSQL / Redis / RabbitMQ。
    log('infra', '启动 WSL2 中的 PostgreSQL、Redis、RabbitMQ');
    const result = spawnSync(
      'wsl',
      [
        '-d',
        env.WSL_DISTRO ?? 'Ubuntu',
        '-u',
        'root',
        '--',
        'bash',
        '-lc',
        'service postgresql start; service redis-server start; service rabbitmq-server start',
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(`启动 WSL 中间件失败：${result.stderr ?? ''}`);
    }
    return;
  }

  if (existsSync(path.join(ROOT, 'infra', 'docker-compose.yml'))) {
    log('infra', '通过 Docker Compose 启动本项目中间件');
    run('docker', ['compose', '-f', 'infra/docker-compose.yml', '-p', 'guihua', 'up', '-d']);
    return;
  }

  throw new Error('未找到可用的中间件启动方式：需要 Docker Compose 或本机 PostgreSQL/Redis/RabbitMQ');
}

async function ensureInfra() {
  const checks = [
    ['PostgreSQL', ports.postgres],
    ['Redis', ports.redis],
    ['RabbitMQ', ports.rabbit],
  ];
  const down = [];
  for (const [label, port] of checks) {
    if (!(await portOpen(port))) {
      down.push(`${label}:${port}`);
    }
  }
  if (down.length > 0) {
    log('infra', `缺失 ${down.join(', ')}，尝试启动`);
    startInfra();
    for (const [label, port] of checks) {
      await waitForPort(label, port, 90000);
    }
  }
  log('infra', 'PostgreSQL / Redis / RabbitMQ 均可用');
}

function startChild(tag, cwd, args, extraEnv = {}, binary = process.execPath) {
  const child = spawn(binary, args, {
    cwd,
    env: { ...env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const forward = (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) {
        log(tag, line);
      }
    }
  };
  child.stdout.on('data', forward);
  child.stderr.on('data', forward);
  child.on('exit', (code) => {
    if (!shuttingDown) {
      log(tag, `进程退出，代码 ${code}`);
    }
  });
  children.push({ tag, child });
  return child;
}

async function waitForHttp(label, url, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // 继续等待。
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`${label} 在 ${timeoutMs / 1000}s 内未就绪：${url}`);
}

function nginxArgs() {
  const prefix = path.join(ROOT, '.local', 'nginx');
  const bin = env.NGINX_BIN ?? path.join(prefix, 'nginx.exe');
  if (!existsSync(bin)) {
    throw new Error(
      `找不到 Nginx：${bin}。把 nginx 1.27.x 解压到 .local/nginx，或设置 NGINX_BIN；也可用 infra/docker-compose.yml 的 gateway 服务。`,
    );
  }
  const conf = writeGatewayConfig({ apiA: ports.apiA, apiB: ports.apiB, gateway: ports.gateway });
  return { bin, prefix, conf };
}

function shutdown(code = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  log('dev', '停止本项目创建的进程（中间件保持运行）');
  const gateway = nginxArgs();
  spawnSync(gateway.bin, ['-p', gateway.prefix, '-c', gateway.conf, '-s', 'quit'], {
    cwd: gateway.prefix,
    stdio: 'ignore',
  });
  for (const { child } of children) {
    child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 1200);
}

async function main() {
  for (const port of [ports.apiA, ports.apiB, ports.gateway, ports.web]) {
    if (await portOpen(port)) {
      throw new Error(
        `端口 ${port} 已被占用。请先停止占用进程或统一调整 .env 中的 API_A_PORT / API_B_PORT / GATEWAY_PORT / WEB_PORT。`,
      );
    }
  }

  await ensureInfra();

  log('db', '应用数据库迁移');
  run('pnpm', ['--filter', '@guihua/database', 'migrate:deploy']);
  log('db', '写入幂等种子数据（不清空已有报名）');
  run('pnpm', ['--filter', '@guihua/database', 'seed']);

  const apiDir = path.join(ROOT, 'apps', 'api');
  startChild('api-a', apiDir, ['-r', 'ts-node/register/transpile-only', 'src/main.ts'], {
    INSTANCE_ID: 'A',
    PORT: String(ports.apiA),
  });
  startChild('api-b', apiDir, ['-r', 'ts-node/register/transpile-only', 'src/main.ts'], {
    INSTANCE_ID: 'B',
    PORT: String(ports.apiB),
  });

  await waitForHttp('API A', `http://127.0.0.1:${ports.apiA}/api/health`);
  await waitForHttp('API B', `http://127.0.0.1:${ports.apiB}/api/health`);

  const gateway = nginxArgs();
  startChild(
    'gateway',
    gateway.prefix,
    ['-p', gateway.prefix, '-c', gateway.conf, '-g', 'daemon off;'],
    {},
    gateway.bin,
  );
  await waitForHttp('网关', `http://127.0.0.1:${ports.gateway}/api/health`);

  startChild('worker', path.join(ROOT, 'apps', 'worker'), [
    '-r',
    'ts-node/register/transpile-only',
    'src/main.ts',
  ]);

  startChild('web', path.join(ROOT, 'apps', 'web'), [
    path.join(ROOT, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js'),
    '--host',
    '0.0.0.0',
  ]);
  await waitForHttp('Web', `http://127.0.0.1:${ports.web}/`);

  log('ready', `页面 http://localhost:${ports.web}`);
  log('ready', `网关 http://localhost:${ports.gateway}/api（轮询 API A=${ports.apiA} / B=${ports.apiB}）`);
  log('ready', `RabbitMQ 管理界面 ${env.RABBITMQ_MANAGEMENT_URL ?? 'http://localhost:15672'}`);
  log('ready', '实验脚本：pnpm experiment:concurrency / pnpm experiment:cache / pnpm experiment:worker');
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

main().catch((error) => {
  console.error(`\n[dev:full] ${error.message}\n`);
  shutdown(1);
});
