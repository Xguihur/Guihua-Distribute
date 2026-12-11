import { existsSync } from 'node:fs';
import type { QueueSnapshots } from './queue-types';
import type { DatabaseHandle } from './database';
import { migrateTestDatabase, openTestDatabase, resetTestData } from './database';
import type { HttpClient } from './http';
import { HttpClient as HttpClientImpl } from './http';
import type { ManagedProcess } from './processes';
import { apiEntry, spawnManagedProcess, workerEntry } from './processes';
import type { GatewayHandle } from './gateway';
import { startGateway, stopGateway } from './gateway';
import { NAMESPACE, NGINX_BIN, PORTS } from './env';
import type { TestEnvironment } from './env';
import { testEnvironment } from './env';
import type { RedisHandle } from './redis';
import { openTestRedis, waitFor } from './redis';
import { QueueInspector } from './queue';
import { freePorts } from './ports';

export interface ApiInstance {
  name: string;
  baseUrl: string;
  process: ManagedProcess;
  client: HttpClient;
}

export interface StartApiOptions {
  name: string;
  port: number;
  instanceId: string;
  sessionStore?: 'redis' | 'memory';
  redisUrl?: string;
  cacheEnabled?: boolean;
  cacheTtlMs?: number;
  extraEnv?: Record<string, string>;
}

export interface WorkerInstance {
  process: ManagedProcess;
  logs(): string;
}

export interface SuiteContext {
  env: TestEnvironment;
  db: DatabaseHandle;
  redis: RedisHandle;
  queue: QueueInspector;
  apiA: ApiInstance;
  apiB: ApiInstance;
  gateway: GatewayHandle;
  gatewayClient: HttpClient;
  startApi(options: StartApiOptions): Promise<ApiInstance>;
  restartApiA(): Promise<void>;
  startWorker(extraEnv?: Record<string, string>): Promise<WorkerInstance>;
  stopWorker(worker: WorkerInstance): Promise<void>;
  queueSnapshot(): Promise<QueueSnapshots>;
  teardown(): Promise<void>;
}

function baseApiEnv(env: TestEnvironment, options: StartApiOptions): Record<string, string> {
  return {
    NODE_ENV: 'test',
    PORT: String(options.port),
    INSTANCE_ID: options.instanceId,
    DATABASE_URL: env.databaseUrl,
    REDIS_URL: options.redisUrl ?? env.redisUrl,
    SESSION_STORE: options.sessionStore ?? 'redis',
    SESSION_SECRET: env.sessionSecret,
    SESSION_TTL_MS: '1800000',
    RABBITMQ_URL: env.rabbitUrl,
    ALLOWED_ORIGINS: env.allowedOrigin,
    CACHE_ENABLED: String(options.cacheEnabled ?? true),
    CACHE_TTL_MS: String(options.cacheTtlMs ?? 5000),
    PUBLISH_TIMEOUT_MS: '2000',
    REDIS_COMMAND_TIMEOUT_MS: '1000',
    TEST_HOOKS_ENABLED: 'true',
    REDIS_NAMESPACE: NAMESPACE.session.replace(/session:$/, ''),
    QUEUE_NAMESPACE: NAMESPACE.queue,
    ...options.extraEnv,
  };
}

async function waitForHealth(baseUrl: string, timeoutMs = 45000): Promise<void> {
  await waitFor(
    `API 就绪 ${baseUrl}`,
    async () => {
      try {
        const response = await fetch(`${baseUrl}/api/health`);
        return response.ok ? true : null;
      } catch {
        return null;
      }
    },
    { timeoutMs, intervalMs: 200 },
  );
}

export async function startSuite(): Promise<SuiteContext> {
  if (!existsSync(NGINX_BIN)) {
    throw new Error(`集成测试需要真实 Nginx：${NGINX_BIN}`);
  }

  // 上一次被强制退出的测试可能遗留子进程；只清理本项目专属测试端口。
  freePorts([PORTS.apiA, PORTS.apiB, PORTS.faultApi, PORTS.memoryA, PORTS.memoryB, PORTS.gateway, PORTS.aux]);

  const env = testEnvironment();
  await migrateTestDatabase();
  const db = openTestDatabase();
  await resetTestData(db.prisma);

  const redis = openTestRedis();
  await redis.flushNamespace();

  const queue = new QueueInspector(env.rabbitUrl);
  await queue.connect();
  await queue.purge();

  // 清理可能残留的上一次 nginx（同一前缀）。
  stopGateway();
  await new Promise((resolve) => setTimeout(resolve, 300));

  const startApi = async (options: StartApiOptions): Promise<ApiInstance> => {
    const entry = apiEntry();
    const process = spawnManagedProcess({
      name: options.name,
      cwd: entry.cwd,
      entry: entry.entry,
      env: baseApiEnv(env, options),
      port: options.port,
    });
    const baseUrl = `http://127.0.0.1:${options.port}`;
    await waitForHealth(baseUrl);
    const health = await fetch(`${baseUrl}/api/health`);
    const healthBody = (await health.json()) as { instanceId?: string };
    if (healthBody.instanceId !== options.instanceId) {
      throw new Error(
        `端口 ${options.port} 被其他进程占用：期望实例 ${options.instanceId}，实际 ${String(healthBody.instanceId)}`,
      );
    }
    return {
      name: options.name,
      baseUrl,
      process,
      client: new HttpClientImpl(baseUrl, env.allowedOrigin),
    };
  };

  const apiA = await startApi({
    name: 'api-a',
    port: PORTS.apiA,
    instanceId: 'A',
  });
  const apiB = await startApi({
    name: 'api-b',
    port: PORTS.apiB,
    instanceId: 'B',
  });

  const gateway = startGateway({ port: PORTS.gateway, apiA: PORTS.apiA, apiB: PORTS.apiB });
  await waitFor(
    'Nginx 网关就绪',
    async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${PORTS.gateway}/api/health`);
        return response.ok ? true : null;
      } catch {
        return null;
      }
    },
    { timeoutMs: 30000, intervalMs: 200 },
  );

  const workers: WorkerInstance[] = [];

  const context: SuiteContext = {
    env,
    db,
    redis,
    queue,
    apiA,
    apiB,
    gateway,
    gatewayClient: new HttpClientImpl(`http://127.0.0.1:${PORTS.gateway}`, env.allowedOrigin),
    startApi,
    async restartApiA(): Promise<void> {
      await apiA.process.stop();
      await startApi({ name: 'api-a-restart', port: PORTS.apiA, instanceId: 'A' });
    },
    async startWorker(extraEnv: Record<string, string> = {}): Promise<WorkerInstance> {
      const entry = workerEntry();
      const workerProcess = spawnManagedProcess({
        name: 'worker',
        cwd: entry.cwd,
        entry: entry.entry,
        env: {
          NODE_ENV: 'test',
          DATABASE_URL: env.databaseUrl,
          WORKER_DATABASE_URL: env.databaseUrl,
          RABBITMQ_URL: env.rabbitUrl,
          QUEUE_NAMESPACE: NAMESPACE.queue,
          WORKER_PREFETCH: '1',
          RETRY_DELAY_MS: '1000',
          MAX_DELIVERY_ATTEMPTS: '3',
          ...extraEnv,
        },
      });
      await workerProcess.waitForLog(/consuming/, 45000);
      const worker: WorkerInstance = {
        process: workerProcess,
        logs: () => workerProcess.logs(),
      };
      workers.push(worker);
      return worker;
    },
    async stopWorker(worker: WorkerInstance): Promise<void> {
      await worker.process.stop();
      const index = workers.indexOf(worker);
      if (index >= 0) {
        workers.splice(index, 1);
      }
    },
    async queueSnapshot(): Promise<QueueSnapshots> {
      const snapshot = await queue.snapshot();
      return snapshot as QueueSnapshots;
    },
    async teardown(): Promise<void> {
      for (const worker of [...workers]) {
        await worker.process.stop();
      }
      await gateway.stop();
      await apiA.process.stop();
      await apiB.process.stop();
      await queue.close();
      await redis.close();
      await db.close();
      freePorts([PORTS.apiA, PORTS.apiB, PORTS.faultApi, PORTS.memoryA, PORTS.memoryB, PORTS.gateway, PORTS.aux]);
    },
  };

  return context;
}
