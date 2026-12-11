import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { MyRegistrationView, RegistrationView } from '@guihua/contracts';
import type { PrismaClient, Registration } from '@guihua/database';
import { AppError, isPrismaConnectionError, isUniqueConstraintError } from '../common/errors';
import type { Failpoint } from '../common/test-hooks';
import { PRISMA } from '../tokens';

class DuplicateRegistration extends Error {
  constructor(readonly activityId: string, readonly userId: string) {
    super('registration already exists');
    this.name = 'DuplicateRegistration';
  }
}

export interface RegisterResult {
  registration: Registration;
  created: boolean;
}

function toView(registration: Registration): RegistrationView {
  return {
    id: registration.id,
    activityId: registration.activityId,
    userId: registration.userId,
    createdAt: registration.createdAt.toISOString(),
    created: false,
  };
}

function toMyView(registration: Registration, notification: { id: string; deliveredAt: Date } | null): MyRegistrationView {
  return {
    ...toView(registration),
    notification: notification
      ? { id: notification.id, deliveredAt: notification.deliveredAt.toISOString() }
      : null,
  };
}

/**
 * 条件扣减 + 创建报名位于同一个本地事务，唯一约束冲突回滚本次扣减。
 * 不依赖内存锁或 Redis 锁；并发正确性来自 PostgreSQL 行锁与唯一约束。
 */
@Injectable()
export class RegistrationService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async register(options: {
    activityId: string;
    userId: string;
    failpoint: Failpoint | null;
  }): Promise<RegisterResult> {
    const { activityId, userId, failpoint } = options;

    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.registration.findUnique({
            where: { activityId_userId: { activityId, userId } },
          });
          if (existing) {
            return { registration: existing, created: false };
          }

          const affected = await tx.$executeRaw`
            UPDATE "activities"
               SET "remaining" = "remaining" - 1
             WHERE "id" = ${activityId}::uuid
               AND "remaining" > 0
          `;

          if (affected === 0) {
            const activity = await tx.activity.findUnique({ where: { id: activityId } });
            if (!activity) {
              throw new AppError(404, 'ACTIVITY_NOT_FOUND', '活动不存在');
            }
            const raced = await tx.registration.findUnique({
              where: { activityId_userId: { activityId, userId } },
            });
            if (raced) {
              return { registration: raced, created: false };
            }
            throw new AppError(409, 'ACTIVITY_FULL', '名额已满');
          }

          if (failpoint === 'after-decrement') {
            throw new Error('injected failure between decrement and registration insert');
          }

          try {
            const created = await tx.registration.create({
              data: { id: randomUUID(), activityId, userId },
            });
            return { registration: created, created: true };
          } catch (error) {
            if (isUniqueConstraintError(error)) {
              throw new DuplicateRegistration(activityId, userId);
            }
            throw error;
          }
        },
        { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 30000 },
      );

      return result;
    } catch (error) {
      if (error instanceof DuplicateRegistration) {
        const existing = await this.prisma.registration.findUnique({
          where: { activityId_userId: { activityId: error.activityId, userId: error.userId } },
        });
        if (existing) {
          return { registration: existing, created: false };
        }
        throw error;
      }
      if (error instanceof AppError) {
        throw error;
      }
      if (isPrismaConnectionError(error)) {
        throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', '数据库暂时不可用', error);
      }
      throw error;
    }
  }

  async findMine(activityId: string, userId: string): Promise<MyRegistrationView | null> {
    const registration = await this.prisma.registration.findUnique({
      where: { activityId_userId: { activityId, userId } },
      include: { notification: { select: { id: true, deliveredAt: true } } },
    });
    if (!registration) {
      return null;
    }
    return toMyView(registration, registration.notification);
  }

  async activityExists(activityId: string): Promise<boolean> {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true },
    });
    return activity !== null;
  }
}
