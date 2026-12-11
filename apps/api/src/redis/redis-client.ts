import Redis from 'ioredis';
import type { AppConfig } from '../../config';

export type RedisClient = Redis;

/**
 * 有界超时与关闭离线队列：存储不可用时命令快速失败，不无限排队。
 */
export function createRedisClient(config: AppConfig, label: string): RedisClient {
  const client = new Redis(config.redisUrl, {
    commandTimeout: config.redisCommandTimeoutMs,
    connectTimeout: Math.max(500, config.redisCommandTimeoutMs),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (times) => (times > 20 ? null : Math.min(200 * times, 2000)),
    connectionName: `guihua-${config.instanceId}-${label}`,
  });

  client.on('error', (error: Error) => {
    console.warn(`[redis:${label}] redis unavailable: ${error.message}`);
  });

  return client;
}
