import { existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export interface WorkerConfig {
  instanceId: string;
  databaseUrl: string;
  rabbitUrl: string;
  queueNamespace: string;
  prefetch: number;
  retryDelayMs: number;
  maxAttempts: number;
  failpoint: 'after-notification-commit' | null;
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
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`环境变量 ${name} 必须是正整数`);
  }
  return parsed;
}

export function loadConfig(): WorkerConfig {
  const rawFailpoint = (process.env.WORKER_FAILPOINT ?? '').trim();
  if (rawFailpoint !== '' && rawFailpoint !== 'after-notification-commit') {
    throw new Error('WORKER_FAILPOINT 只支持 after-notification-commit');
  }

  return {
    instanceId: (process.env.INSTANCE_ID ?? 'worker-1').trim(),
    databaseUrl: (() => {
      const url = process.env.WORKER_DATABASE_URL ?? process.env.DATABASE_URL;
      if (!url) {
        throw new Error('缺少 DATABASE_URL 或 WORKER_DATABASE_URL');
      }
      return url;
    })(),
    rabbitUrl: process.env.RABBITMQ_URL ?? 'amqp://localhost:5672',
    queueNamespace: (process.env.QUEUE_NAMESPACE ?? 'guihua.').trim(),
    prefetch: readInt('WORKER_PREFETCH', 1),
    retryDelayMs: readInt('RETRY_DELAY_MS', 1000),
    maxAttempts: readInt('MAX_DELIVERY_ATTEMPTS', 3),
    failpoint: rawFailpoint === 'after-notification-commit' ? 'after-notification-commit' : null,
  };
}
