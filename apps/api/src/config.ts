import { existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export interface AppConfig {
  instanceId: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  sessionStore: 'redis' | 'memory';
  sessionSecret: string;
  sessionTtlMs: number;
  rabbitUrl: string;
  allowedOrigins: string[];
  cacheEnabled: boolean;
  cacheTtlMs: number;
  publishTimeoutMs: number;
  redisCommandTimeoutMs: number;
  testHooksEnabled: boolean;
  sessionPrefix: string;
  cachePrefix: string;
  queueNamespace: string;
}

const ROOT_ENV = path.resolve(__dirname, '../../../.env');
const LOCAL_ENV = path.resolve(__dirname, '../.env');

export function loadEnv(): void {
  for (const file of [ROOT_ENV, LOCAL_ENV]) {
    if (existsSync(file)) {
      dotenv.config({ path: file, override: false });
    }
  }
}

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`环境变量 ${name} 必须是整数，当前值为 ${raw}`);
  }
  return value;
}

function readBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function readRequired(name: string): string {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') {
    throw new Error(`缺少环境变量 ${name}，请从 .env.example 复制 .env 并完成本地配置`);
  }
  return raw.trim();
}

export function loadConfig(): AppConfig {
  const sessionStore = (process.env.SESSION_STORE ?? 'redis').trim();
  if (sessionStore !== 'redis' && sessionStore !== 'memory') {
    throw new Error('SESSION_STORE 只支持 redis 或 memory');
  }

  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const redisNamespace = (process.env.REDIS_NAMESPACE ?? 'guihua:').trim();
  const queueNamespace = (process.env.QUEUE_NAMESPACE ?? 'guihua.').trim();

  return {
    instanceId: (process.env.INSTANCE_ID ?? 'A').trim(),
    port: readInt('PORT', 3100),
    databaseUrl: readRequired('DATABASE_URL'),
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    sessionStore,
    sessionSecret: readRequired('SESSION_SECRET'),
    sessionTtlMs: readInt('SESSION_TTL_MS', 30 * 60 * 1000),
    rabbitUrl: process.env.RABBITMQ_URL ?? 'amqp://localhost:5672',
    allowedOrigins,
    cacheEnabled: readBool('CACHE_ENABLED', true),
    cacheTtlMs: readInt('CACHE_TTL_MS', 5000),
    publishTimeoutMs: readInt('PUBLISH_TIMEOUT_MS', 2000),
    redisCommandTimeoutMs: readInt('REDIS_COMMAND_TIMEOUT_MS', 1000),
    testHooksEnabled: readBool('TEST_HOOKS_ENABLED', false),
    sessionPrefix: `${redisNamespace}session:`,
    cachePrefix: `${redisNamespace}cache:activity:`,
    queueNamespace,
  };
}
