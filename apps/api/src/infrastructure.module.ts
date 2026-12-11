import { Global, Module } from '@nestjs/common';
import { createPrismaClient } from '@guihua/database';
import type { PrismaClient } from '@guihua/database';
import type { AppConfig } from './config';
import { APP_CONFIG, CACHE_REDIS, PRISMA, QUERY_STATS, SESSION_REDIS } from './tokens';
import { createRedisClient } from './redis/redis-client';
import { LifecycleService } from './lifecycle.service';

export interface QueryStats {
  total: number;
  activitySelects: number;
}

@Global()
@Module({
  providers: [
    LifecycleService,
    { provide: QUERY_STATS, useFactory: (): QueryStats => ({ total: 0, activitySelects: 0 }) },
    {
      provide: PRISMA,
      inject: [APP_CONFIG, QUERY_STATS],
      useFactory: (config: AppConfig, stats: QueryStats): PrismaClient =>
        createPrismaClient({
          databaseUrl: config.databaseUrl,
          onQuery: (sql) => {
            stats.total += 1;
            if (/^\s*SELECT/i.test(sql) && /FROM\s+"(?:public"\.")?activities"/.test(sql)) {
              stats.activitySelects += 1;
            }
          },
        }),
    },
    {
      provide: SESSION_REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createRedisClient(config, 'session'),
    },
    {
      provide: CACHE_REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createRedisClient(config, 'cache'),
    },
  ],
  exports: [PRISMA, SESSION_REDIS, CACHE_REDIS, QUERY_STATS],
})
export class InfrastructureModule {}
