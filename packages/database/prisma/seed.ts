import {
  DEMO_ACTIVITY_CAPACITY,
  DEMO_ACTIVITY_ID,
  DEMO_ACTIVITY_TITLE,
  DEMO_USERS,
} from '@guihua/contracts';
import { createPrismaClient } from '../src';

async function main(): Promise<void> {
  const prisma = createPrismaClient();

  try {
    await prisma.activity.upsert({
      where: { id: DEMO_ACTIVITY_ID },
      create: {
        id: DEMO_ACTIVITY_ID,
        title: DEMO_ACTIVITY_TITLE,
        capacity: DEMO_ACTIVITY_CAPACITY,
        remaining: DEMO_ACTIVITY_CAPACITY,
      },
      update: {},
    });

    for (const user of DEMO_USERS) {
      await prisma.user.upsert({
        where: { id: user.id },
        create: { id: user.id, name: user.name },
        update: { name: user.name },
      });
    }

    const activity = await prisma.activity.findUniqueOrThrow({ where: { id: DEMO_ACTIVITY_ID } });
    const registrations = await prisma.registration.count({ where: { activityId: DEMO_ACTIVITY_ID } });
    console.log(
      `seed: activity=${activity.id} remaining=${activity.remaining} registrations=${registrations} users=${DEMO_USERS.length} (idempotent)`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('seed failed:', error);
  process.exitCode = 1;
});
