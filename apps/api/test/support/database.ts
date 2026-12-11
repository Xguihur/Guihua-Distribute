import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DEMO_ACTIVITY_CAPACITY, DEMO_ACTIVITY_ID, DEMO_ACTIVITY_TITLE, DEMO_USERS } from '@guihua/contracts';
import { createPrismaClient } from '@guihua/database';
import type { PrismaClient } from '@guihua/database';
import { runCommand } from './processes';
import { ROOT, assertTestDatabase, testEnvironment } from './env';

export interface DatabaseHandle {
  prisma: PrismaClient;
  url: string;
  close(): Promise<void>;
}

const DATABASE_DIR = path.join(ROOT, 'packages', 'database');

export function assertExperimentDatabase(url: string): void {
  assertTestDatabase(url);
}

export async function migrateTestDatabase(): Promise<void> {
  const env = testEnvironment();
  assertExperimentDatabase(env.databaseUrl);
  const result = runCommand(
    'pnpm',
    ['exec', 'prisma', 'migrate', 'deploy'],
    { DATABASE_URL: env.databaseUrl },
    DATABASE_DIR,
  );
  if (result.status !== 0) {
    throw new Error(`测试库迁移失败:\n${result.output}`);
  }
}

export function openTestDatabase(): DatabaseHandle {
  const env = testEnvironment();
  assertExperimentDatabase(env.databaseUrl);
  const prisma = createPrismaClient({ databaseUrl: env.databaseUrl });
  return {
    prisma,
    url: env.databaseUrl,
    close: () => prisma.$disconnect(),
  };
}

export async function resetTestData(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "notifications", "registrations", "activities", "users" RESTART IDENTITY CASCADE',
  );
  await prisma.activity.create({
    data: {
      id: DEMO_ACTIVITY_ID,
      title: DEMO_ACTIVITY_TITLE,
      capacity: DEMO_ACTIVITY_CAPACITY,
      remaining: DEMO_ACTIVITY_CAPACITY,
    },
  });
  for (const user of DEMO_USERS) {
    await prisma.user.create({ data: { id: user.id, name: user.name } });
  }
}

export interface ActivityRow {
  id: string;
  title: string;
  capacity: number;
  remaining: number;
}

export async function createActivity(prisma: PrismaClient, capacity: number, title?: string): Promise<ActivityRow> {
  return prisma.activity.create({
    data: {
      id: randomUUID(),
      title: title ?? `测试活动 ${capacity}`,
      capacity,
      remaining: capacity,
    },
    select: { id: true, title: true, capacity: true, remaining: true },
  });
}

export async function createUsers(prisma: PrismaClient, count: number): Promise<{ id: string; name: string }[]> {
  const users = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    name: `测试用户 ${index + 1}`,
  }));
  await prisma.user.createMany({ data: users });
  return users;
}

export async function readActivity(prisma: PrismaClient, activityId: string): Promise<ActivityRow | null> {
  return prisma.activity.findUnique({
    where: { id: activityId },
    select: { id: true, title: true, capacity: true, remaining: true },
  });
}

export async function countRegistrations(prisma: PrismaClient, activityId: string): Promise<number> {
  return prisma.registration.count({ where: { activityId } });
}

export async function findRegistration(
  prisma: PrismaClient,
  activityId: string,
  userId: string,
): Promise<{ id: string; createdAt: Date } | null> {
  return prisma.registration.findUnique({
    where: { activityId_userId: { activityId, userId } },
    select: { id: true, createdAt: true },
  });
}

export async function countNotifications(prisma: PrismaClient, registrationId?: string): Promise<number> {
  return prisma.notification.count({
    where: registrationId ? { registrationId } : undefined,
  });
}
