#!/usr/bin/env node
/**
 * 启动本仓库的 Nginx 网关（默认 8080），代理到 API A(3100) 与 API B(3101)。
 * 使用 .local/nginx 下的 nginx（不进 Git）；找不到时给出明确安装提示。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NGINX_PREFIX, ROOT, writeGatewayConfig } from './nginx-config.mjs';

const nginxBin = process.env.NGINX_BIN ?? path.join(NGINX_PREFIX, 'nginx.exe');
const conf = writeGatewayConfig({
  apiA: Number(process.env.API_A_PORT ?? 3100),
  apiB: Number(process.env.API_B_PORT ?? 3101),
  gateway: Number(process.env.GATEWAY_PORT ?? 8080),
});

if (!existsSync(nginxBin)) {
  console.error(`找不到 Nginx 可执行文件：${nginxBin}`);
  console.error('把 nginx 1.27.x 解压到 .local/nginx，或通过 NGINX_BIN 指定路径；也可使用 infra/docker-compose.yml。');
  process.exit(1);
}

const child = spawn(nginxBin, ['-p', NGINX_PREFIX, '-c', conf, '-g', 'daemon off;'], {
  stdio: 'inherit',
  cwd: NGINX_PREFIX,
});

const stop = () => {
  spawnSync(nginxBin, ['-p', NGINX_PREFIX, '-c', conf, '-s', 'quit'], {
    stdio: 'ignore',
    cwd: NGINX_PREFIX,
  });
  child.kill();
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));

console.log(`gateway listening on ${process.env.GATEWAY_PORT ?? 8080} -> api a/b (${ROOT})`);
