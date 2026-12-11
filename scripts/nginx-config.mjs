import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NGINX_PREFIX = path.join(ROOT, '.local', 'nginx');

export function renderGatewayConfig({ apiA, apiB, gateway }) {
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

  # A/B 使用同一份应用代码，默认轮询，不使用粘性会话。
  upstream guihua_api {
    server 127.0.0.1:${apiA} max_fails=2 fail_timeout=2s;
    server 127.0.0.1:${apiB} max_fails=2 fail_timeout=2s;
  }

  server {
    listen ${gateway};
    server_name localhost;

    location /api/ {
      proxy_pass http://guihua_api;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_connect_timeout 2s;
      proxy_read_timeout 30s;
      proxy_next_upstream error timeout http_502 http_503 http_504;
      proxy_next_upstream_tries 2;
    }

    location = /gateway/health {
      default_type text/plain;
      return 200 "gateway ok\\n";
    }
  }
}
`;
}

export function writeGatewayConfig(config) {
  const dir = path.join(NGINX_PREFIX, 'conf');
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(NGINX_PREFIX, 'logs'), { recursive: true });
  for (const temp of ['client_body_temp', 'proxy_temp', 'fastcgi_temp', 'uwsgi_temp', 'scgi_temp']) {
    mkdirSync(path.join(NGINX_PREFIX, 'temp', temp), { recursive: true });
  }
  const confPath = path.join(dir, 'guihua.conf');
  writeFileSync(confPath, renderGatewayConfig(config));
  return confPath;
}

export { NGINX_PREFIX, ROOT };
