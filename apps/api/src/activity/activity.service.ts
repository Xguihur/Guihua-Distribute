import { Inject, Injectable } from '@nestjs/common';
import type { ActivityView } from '@guihua/contracts';
import type { PrismaClient } from '@guihua/database';
import { ActivityCache } from '../cache/activity-cache';
import type { ActivityLookup, ActivitySource } from '../cache/activity-cache';
import { PRISMA } from '../tokens';

@Injectable()
export class ActivityService implements ActivitySource {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(ActivityCache) private readonly cache: ActivityCache,
  ) {}

  async findActivity(activityId: string): Promise<ActivityView | null> {
    return this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true, title: true, capacity: true, remaining: true },
    });
  }

  async lookup(activityId: string): Promise<ActivityLookup> {
    return this.cache.lookup(activityId, this);
  }

  async invalidate(activityId: string, fail: boolean): Promise<boolean> {
    return this.cache.invalidate(activityId, fail);
  }
}
