#!/usr/bin/env node
/**
 * 本项目中间件启停：优先 Docker Compose，否则使用本机（WSL2）服务。
 * 只管理本项目自己的容器 project 或本机服务。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPOSE = path.join(ROOT, 'infra', 'docker-compose.yml');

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
const distro = env.WSL_DISTRO ?? 'Ubuntu';
const command = process.argv[2] ?? 'status';

function hasDocker() {
  const result = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
  return result.status === 0;
}

function wsl(script) {
  const result = spawnSync('wsl', ['-d', distro, '-u', 'root', '--', 'bash', '-lc', script], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`WSL 命令失败：${result.stderr ?? ''}`);
  }
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function compose(action) {
  const result = spawnSync(
    'docker',
    ['compose', '-f', COMPOSE, '-p', 'guihua', action],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`docker compose ${action} 失败：${result.stderr ?? ''}`);
  }
  return result.stdout ?? '';
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

async function main() {
  if (command === 'start') {
    if (hasDocker()) {
      console.log(compose('up -d'));
      return;
    }
    if (process.platform !== 'win32') {
      throw new Error('未找到 Docker Compose；请在 Linux 上使用本机 PostgreSQL/Redis/RabbitMQ 或安装 Docker');
    }
    console.log(
      wsl('service postgresql start; service redis-server start; service rabbitmq-server start'),
    );
    return;
  }

  if (command === 'stop') {
    if (hasDocker()) {
      console.log(compose('stop'));
      return;
    }
    console.log(
      wsl('service rabbitmq-server stop; service redis-server stop; service postgresql stop'),
    );
    return;
  }

  if (command === 'status') {
    const rows = [];
    for (const [name, port] of [
      ['PostgreSQL', 5432],
      ['Redis', 6379],
      ['RabbitMQ', 5672],
      ['RabbitMQ 管理界面', 15672],
    ]) {
      rows.push(`${name}:${port} ${(await portOpen(port)) ? 'ok' : 'down'}`);
    }
    console.log(rows.join('\n'));
    return;
  }

  console.error('用法：node scripts/infra.mjs start|stop|status');
  process.exit(2);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
