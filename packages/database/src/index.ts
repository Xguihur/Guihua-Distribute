import { PrismaClient } from '@prisma/client';
import type { Activity, Notification, Registration, User } from '@prisma/client';

export { Prisma, PrismaClient } from '@prisma/client';
export type { Activity, Notification, Registration, User };

export interface CreatePrismaClientOptions {
  databaseUrl?: string;
  onQuery?: (sql: string) => void;
}

/**
 * API 与 Worker 各自管理连接生命周期，本包不建立全局连接。
 */
export function createPrismaClient(options: CreatePrismaClientOptions = {}): PrismaClient {
  const datasourceUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (!datasourceUrl) {
    throw new Error('DATABASE_URL is not configured');
  }

  const client = new PrismaClient({
    datasourceUrl,
    log: options.onQuery
      ? [
          { emit: 'event', level: 'query' },
          { emit: 'stdout', level: 'warn' },
          { emit: 'stdout', level: 'error' },
        ]
      : [
          { emit: 'stdout', level: 'warn' },
          { emit: 'stdout', level: 'error' },
        ],
  });

  if (options.onQuery) {
    const onQuery = options.onQuery;
    client.$on('query', (event) => onQuery(event.query));
  }

  return client;
}
