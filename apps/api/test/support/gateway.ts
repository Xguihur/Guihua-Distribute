import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NGINX_BIN, NGINX_PREFIX, PORTS } from './env';

export interface ExternalProcess {
  logs(): string;
  stop(): Promise<void>;
  isRunning(): boolean;
}

function startExternal(name: string, bin: string, args: string[], cwd: string): ExternalProcess {
  const output: string[] = [];
  const child: ChildProcess = spawn(bin, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', (chunk: Buffer) => output.push(chunk.toString('utf8')));
  child.stderr?.on('data', (chunk: Buffer) => output.push(chunk.toString('utf8')));

  return {
    logs: () => output.join(''),
    isRunning: () => child.exitCode === null && child.signalCode === null,
    async stop(): Promise<void> {
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill('SIGTERM');
      });
    },
  };
}

export interface GatewayHandle extends ExternalProcess {
  url: string;
}

export interface GatewayConfig {
  port: number;
  apiA: number;
  apiB: number;
}

export function renderGatewayConfig(config: GatewayConfig): string {
  const mime = path.join(NGINX_PREFIX, 'conf', 'mime.types').replace(/\\/g, '/');
  return `worker_processes 1;
error_log logs/error.log warn;

events {
  worker_connections 256;
}

http {
  include ${mime};
  default_type application/json;
  access_log logs/access.log;

  upstream guihua_test_api {
    server 127.0.0.1:${config.apiA} max_fails=2 fail_timeout=2s;
    server 127.0.0.1:${config.apiB} max_fails=2 fail_timeout=2s;
  }

  server {
    listen ${config.port};
    server_name localhost;

    location /api/ {
      proxy_pass http://guihua_test_api;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_connect_timeout 2s;
      proxy_read_timeout 30s;
      proxy_next_upstream error timeout http_502 http_503 http_504;
      proxy_next_upstream_tries 2;
    }
  }
}
`;
}

import { mkdirSync, writeFileSync } from 'node:fs';

export function startGateway(options: Partial<GatewayConfig> = {}): GatewayHandle {
  if (!existsSync(NGINX_BIN)) {
    throw new Error(`缺少真实 Nginx 可执行文件：${NGINX_BIN}。集成测试需要 Nginx 网关。`);
  }

  const config: GatewayConfig = {
    port: options.port ?? PORTS.gateway,
    apiA: options.apiA ?? PORTS.apiA,
    apiB: options.apiB ?? PORTS.apiB,
  };

  const runtime = path.join(NGINX_PREFIX, 'test-runtime');
  for (const dir of ['conf', 'logs', 'temp', 'temp/client_body_temp', 'temp/proxy_temp', 'temp/fastcgi_temp', 'temp/uwsgi_temp', 'temp/scgi_temp']) {
    mkdirSync(path.join(runtime, dir), { recursive: true });
  }
  const confPath = path.join(runtime, 'conf', 'gateway.conf');
  writeFileSync(confPath, renderGatewayConfig(config));

  const proc = startExternal(
    'nginx',
    NGINX_BIN,
    ['-p', runtime, '-c', confPath, '-g', 'daemon off;'],
    NGINX_PREFIX,
  );
  return { ...proc, url: `http://127.0.0.1:${config.port}` };
}

export function stopGateway(): void {
  spawnSync(NGINX_BIN, ['-p', path.join(NGINX_PREFIX, 'test-runtime'), '-s', 'quit'], {
    cwd: NGINX_PREFIX,
    stdio: 'ignore',
  });
}
