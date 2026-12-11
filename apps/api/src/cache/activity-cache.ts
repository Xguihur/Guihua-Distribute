import { Inject, Injectable } from '@nestjs/common';
import type { ActivityView, CacheStatus } from '@guihua/contracts';
import type { AppConfig } from '../config';
import type { RedisClient } from '../redis/redis-client';
import { APP_CONFIG, CACHE_REDIS } from '../tokens';

export interface ActivityLookup {
  activity: ActivityView | null;
  cache: CacheStatus;
}

export interface ActivitySource {
  findActivity(activityId: string): Promise<ActivityView | null>;
}

/**
 * Cache Aside：只缓存公共活动详情，键前缀与 Session 分离。
 * 连接失败时有界回源，返回 BYPASS，不把缓存故障升级为请求失败。
 */
@Injectable()
export class ActivityCache {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CACHE_REDIS) private readonly redis: RedisClient,
  ) {}

  private key(activityId: string): string {
    return `${this.config.cachePrefix}${activityId}`;
  }

  async lookup(activityId: string, source: ActivitySource): Promise<ActivityLookup> {
    if (!this.config.cacheEnabled) {
      return { activity: await source.findActivity(activityId), cache: 'BYPASS' };
    }

    let cached: string | null = null;
    try {
      cached = await this.redis.get(this.key(activityId));
    } catch (error) {
      console.warn(`[cache] read failed, bypass: ${error instanceof Error ? error.message : String(error)}`);
      return { activity: await source.findActivity(activityId), cache: 'BYPASS' };
    }

    if (cached) {
      try {
        return { activity: JSON.parse(cached) as ActivityView, cache: 'HIT' };
      } catch {
        // 损坏条目按未命中处理，下面回源并覆盖。
      }
    }

    const activity = await source.findActivity(activityId);
    if (activity) {
      try {
        await this.redis.set(this.key(activityId), JSON.stringify(activity), 'PX', this.config.cacheTtlMs);
      } catch (error) {
        console.warn(`[cache] write failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { activity, cache: 'MISS' };
  }

  /** 提交后失效；返回是否失效失败。失败只记录，不撤销已提交的报名。 */
  async invalidate(activityId: string, fail: boolean): Promise<boolean> {
    if (fail) {
      console.warn(`[cache] invalidate skipped by experiment hook: activity=${activityId}`);
      return true;
    }
    try {
      await this.redis.del(this.key(activityId));
      return false;
    } catch (error) {
      console.warn(
        `[cache] invalidate failed: activity=${activityId} reason=${error instanceof Error ? error.message : String(error)}`,
      );
      return true;
    }
  }
}
