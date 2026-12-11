import Redis from 'ioredis';
import { NAMESPACE } from './env';
import { testEnvironment } from './env';

export interface RedisHandle {
  client: Redis;
  flushNamespace(): Promise<void>;
  close(): Promise<void>;
}

export function openTestRedis(): RedisHandle {
  const env = testEnvironment();
  const client = new Redis(env.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: false });
  const prefix = NAMESPACE.session.replace(/:$/, ':');

  return {
    client,
    async flushNamespace(): Promise<void> {
      let cursor = '0';
      do {
        const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500);
        cursor = next;
        if (keys.length > 0) {
          await client.del(...keys);
        }
      } while (cursor !== '0');
    },
    async close(): Promise<void> {
      await client.quit();
    },
  };
}

export async function waitFor<T>(
  label: string,
  check: () => Promise<T | null>,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 20000;
  const intervalMs = options.intervalMs ?? 100;
  const deadline = Date.now() + timeoutMs;
  let last: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value !== null && value !== undefined) {
        return value;
      }
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`${label} 超时（${timeoutMs}ms）${last ? `，最后错误：${String(last)}` : ''}`);
}
