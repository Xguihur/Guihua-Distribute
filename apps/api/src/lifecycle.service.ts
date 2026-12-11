import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import type { PrismaClient } from '@guihua/database';
import type { RedisClient } from './redis/redis-client';
import { CACHE_REDIS, PRISMA, SESSION_REDIS } from './tokens';

@Injectable()
export class LifecycleService implements OnApplicationShutdown {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(SESSION_REDIS) private readonly sessionRedis: RedisClient,
    @Inject(CACHE_REDIS) private readonly cacheRedis: RedisClient,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([
      this.prisma.$disconnect(),
      this.sessionRedis.quit(),
      this.cacheRedis.quit(),
    ]);
  }
}
