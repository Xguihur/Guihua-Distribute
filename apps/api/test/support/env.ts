import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '../../../..');
export const API_DIR = path.join(ROOT, 'apps', 'api');
export const WORKER_DIR = path.join(ROOT, 'apps', 'worker');
export const NGINX_PREFIX = path.join(ROOT, '.local', 'nginx');
export const NGINX_BIN = process.env.NGINX_BIN ?? path.join(NGINX_PREFIX, 'nginx.exe');

export const PORTS = {
  apiA: 4100,
  apiB: 4101,
  faultApi: 4102,
  memoryA: 4200,
  memoryB: 4201,
  gateway: 8180,
  aux: 4300,
} as const;

export const NAMESPACE = {
  session: 'guihua-test:',
  cache: 'guihua-test:cache:activity:',
  queue: 'guihua-test.',
} as const;

const ENV_FILE = path.join(ROOT, '.env');

export function loadRootEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(ENV_FILE)) {
    return env;
  }
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) {
      env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

export interface TestEnvironment {
  databaseUrl: string;
  redisUrl: string;
  faultRedisUrl: string;
  rabbitUrl: string;
  sessionSecret: string;
  allowedOrigin: string;
  managementUrl: string;
}

export function testEnvironment(): TestEnvironment {
  const fileEnv = loadRootEnv();
  const pick = (key: string, fallback?: string): string => {
    const value = process.env[key] ?? fileEnv[key] ?? fallback;
    if (value === undefined) {
      throw new Error(`测试环境缺少 ${key}`);
    }
    return value;
  };

  return {
    // 集成测试只操作专属测试库与专属实验命名空间。
    databaseUrl: pick('TEST_DATABASE_URL', pick('DATABASE_URL')),
    redisUrl: pick('REDIS_URL', 'redis://127.0.0.1:6379'),
    faultRedisUrl: pick('FAULT_REDIS_URL', 'redis://127.0.0.1:6380'),
    rabbitUrl: pick('RABBITMQ_URL', 'amqp://127.0.0.1:5672'),
    sessionSecret: pick('SESSION_SECRET', 'local-dev-session-secret-change-me'),
    allowedOrigin: pick('ALLOWED_ORIGINS', 'http://localhost:5173').split(',')[0] ?? 'http://localhost:5173',
    managementUrl: pick('RABBITMQ_MANAGEMENT_URL', 'http://127.0.0.1:15672'),
  };
}

export function assertTestDatabase(databaseUrl: string): void {
  const name = new URL(databaseUrl).pathname.replace(/^\//, '').split('?')[0];
  if (!name || !/(test|experiment)/i.test(name)) {
    throw new Error(`拒绝在非实验数据库上运行：${name}。要求库名包含 test 或 experiment。`);
  }
}
