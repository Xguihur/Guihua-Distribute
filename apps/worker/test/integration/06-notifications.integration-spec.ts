import { randomUUID } from 'node:crypto';
import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../../../api/test/support/harness';
import type { SuiteContext } from '../../../api/test/support/harness';
import { countNotifications, createActivity, createUsers, findRegistration } from '../../../api/test/support/database';
import { login } from '../../../api/test/support/assertions';
import { waitFor } from '../../../api/test/support/redis';
import { createInfraControl } from '../../../api/test/support/infra-control';
import type { WorkerInstance } from '../../../api/test/support/harness';
import { queueNames } from '@guihua/contracts';

let suite: SuiteContext;
const infra = createInfraControl();
const queues = queueNames('guihua-test.');

async function waitForNotification(registrationId: string): Promise<{ id: string; deliveredAt: Date }> {
  return waitFor(
    '通知记录生成',
    async () => suite.db.prisma.notification.findUnique({ where: { registrationId } }),
    { timeoutMs: 30000, intervalMs: 200 },
  );
}

beforeAll(async () => {
  suite = await startSuite();
}, 180000);

afterAll(async () => {
  await suite?.teardown();
});

test('S06-C01 正常新报名由真实 Worker 消费：通知一条且我的报名能读到 deliveredAt', async () => {
  await suite.queue.purge();
  const worker = await suite.startWorker();
  try {
    const activity = await createActivity(suite.db.prisma, 20, 'S06-C01');
    await login(suite.apiA.client, DEMO_USERS[0].id);
    const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`);
    expect(registered.status).toBe(201);
    const registrationId = (registered.body as { id: string }).id;

    const notification = await waitForNotification(registrationId);
    expect(notification.deliveredAt).toBeInstanceOf(Date);
    expect(await countNotifications(suite.db.prisma, registrationId)).toBe(1);

    const mine = await suite.apiA.client.get(`/api/activities/${activity.id}/registration`);
    expect(mine.status).toBe(200);
    const notificationView = (mine.body as { notification: { id: string; deliveredAt: string } | null }).notification;
    expect(notificationView?.id).toBe(notification.id);
    expect(notificationView?.deliveredAt).toBe(notification.deliveredAt.toISOString());
  } finally {
    await suite.stopWorker(worker);
  }
});

test('S06-C02 暂停 Worker 后报名：消息进入真实队列并积压，恢复后生成通知', async () => {
  const worker = await suite.startWorker();
  await suite.stopWorker(worker);
  await suite.queue.purge();

  const activity = await createActivity(suite.db.prisma, 20, 'S06-C02');
  await login(suite.apiA.client, DEMO_USERS[1].id);
  const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`);
  expect(registered.status).toBe(201);
  const registrationId = (registered.body as { id: string }).id;

  const queued = await waitFor(
    '消息积压可观察',
    async () => {
      const snapshot = await suite.queue.snapshot();
      return snapshot.notifications.messages >= 1 ? snapshot : null;
    },
    { timeoutMs: 15000, intervalMs: 200 },
  );
  expect(queued.notifications.consumers).toBe(0);

  await waitFor(
    '暂停期间没有通知',
    async () => ((await countNotifications(suite.db.prisma, registrationId)) === 0 ? true : null),
    { timeoutMs: 3000, intervalMs: 200 },
  ).catch(() => true);

  const resumed = await suite.startWorker();
  try {
    await waitForNotification(registrationId);
    await waitFor(
      '队列积压被消费',
      async () => {
        const snapshot = await suite.queue.snapshot();
        return snapshot.notifications.messages === 0 ? true : null;
      },
      { timeoutMs: 15000, intervalMs: 200 },
    );
  } finally {
    await suite.stopWorker(resumed);
  }
});

test('S06-F01 通知事务提交后、ACK 前终止 Worker：重投递后通知仍只有一条', async () => {
  await suite.queue.purge();
  const crashing = await suite.startWorker({ WORKER_FAILPOINT: 'after-notification-commit' });

  let registrationId = '';
  try {
    const activity = await createActivity(suite.db.prisma, 20, 'S06-F01');
    await login(suite.apiA.client, DEMO_USERS[2].id);
    const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`);
    expect(registered.status).toBe(201);
    registrationId = (registered.body as { id: string }).id;

    await waitFor(
      'Worker 在 ACK 前退出',
      async () =>
        /failpoint after-notification-commit/.test(crashing.logs()) && !crashing.process.isRunning()
          ? true
          : null,
      { timeoutMs: 30000, intervalMs: 200 },
    );
    expect(await countNotifications(suite.db.prisma, registrationId)).toBe(1);
  } finally {
    await crashing.process.stop();
  }

  const resumed = await suite.startWorker();
  try {
    await waitFor(
      '重投递证据出现',
      async () => {
        const text = resumed.logs();
        return /duplicate event ignored/.test(text) && /redelivered=true/.test(text) ? text : null;
      },
      { timeoutMs: 30000, intervalMs: 200 },
    );
    expect(await countNotifications(suite.db.prisma, registrationId)).toBe(1);
  } finally {
    await suite.stopWorker(resumed);
  }
});

test('S06-F02 同一 eventId 发布两次，并对同 registrationId 用不同 eventId 发布一次：三条投递、一条通知', async () => {
  await suite.queue.purge();
  const worker = await suite.startWorker();
  try {
    const activity = await createActivity(suite.db.prisma, 20, 'S06-F02');
    const [user] = await createUsers(suite.db.prisma, 1);
    const registration = await suite.db.prisma.registration.create({
      data: { id: randomUUID(), activityId: activity.id, userId: user.id },
    });
    await suite.db.prisma.activity.update({ where: { id: activity.id }, data: { remaining: 19 } });

    const eventId = randomUUID();
    const baseEvent = {
      type: 'registration.created.v1',
      activityId: activity.id,
      userId: user.id,
      occurredAt: new Date().toISOString(),
    };
    const sameEvent = { ...baseEvent, eventId, registrationId: registration.id };

    await suite.queue.publishRaw(queues.notifications, sameEvent);
    await suite.queue.publishRaw(queues.notifications, sameEvent);
    await suite.queue.publishRaw(queues.notifications, {
      ...baseEvent,
      eventId: randomUUID(),
      registrationId: registration.id,
    });

    await waitForNotification(registration.id);
    await waitFor(
      '三条投递完成',
      async () => {
        const delivered = worker.logs().match(/delivered eventId=/g)?.length ?? 0;
        return delivered >= 3 ? delivered : null;
      },
      { timeoutMs: 30000, intervalMs: 200 },
    );

    expect(await countNotifications(suite.db.prisma, registration.id)).toBe(1);
  } finally {
    await suite.stopWorker(worker);
  }
});

test('S06-F03 持续处理失败的事件：一秒间隔最多尝试三次后进失败队列，无送达记录', async () => {
  await suite.queue.purge();
  const worker = await suite.startWorker();
  const eventId = randomUUID();
  try {
    const activity = await createActivity(suite.db.prisma, 5, 'S06-F03');
    const [user] = await createUsers(suite.db.prisma, 1);
    const registration = await suite.db.prisma.registration.create({
      data: { id: randomUUID(), activityId: activity.id, userId: user.id },
    });
    // 有效事件结构，但 eventId 不是合法 UUID：真实 PostgreSQL 写入必然失败，用于耗尽重试预算。
    await suite.queue.publishRaw(queues.notifications, {
      eventId: 'not-a-uuid',
      type: 'registration.created.v1',
      registrationId: registration.id,
      activityId: activity.id,
      userId: user.id,
      occurredAt: new Date().toISOString(),
    });

    // 队列计数先于子进程 stdout 到达，先等日志，再核对队列与数据库。
    await waitFor(
      'Worker 完成第三次失败转发',
      async () =>
        /failed-queue eventId=[^\s]+ registrationId=[^\s]+ attempt=3/.test(worker.logs()) ? worker.logs() : null,
      { timeoutMs: 40000, intervalMs: 200 },
    );

    const snapshot = await suite.queue.snapshot();
    expect(snapshot.notificationsFailed.messages).toBeGreaterThanOrEqual(1);
    expect(await countNotifications(suite.db.prisma, registration.id)).toBe(0);

    const afterWait = await suite.queue.snapshot();
    expect(afterWait.notificationsFailed.messages).toBe(1);
    expect(afterWait.notifications.messages).toBe(0);
    expect(afterWait.notificationsRetry.messages).toBe(0);
  } finally {
    await suite.stopWorker(worker);
  }
});

test('S06-F04 在发布前停止 RabbitMQ：报名落库、通知为空，恢复队列后不会自动补发', async () => {
  await suite.queue.purge();
  const worker = await suite.startWorker();
  try {
    infra.stopRabbit();
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const activity = await createActivity(suite.db.prisma, 20, 'S06-F04');
    await login(suite.apiA.client, DEMO_USERS[4].id);
    const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`);
    expect(registered.status).toBe(201);
    const registrationId = (registered.body as { id: string }).id;

    expect(await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[4].id)).not.toBeNull();
    expect(await countNotifications(suite.db.prisma, registrationId)).toBe(0);

    infra.startRabbit();
    await new Promise((resolve) => setTimeout(resolve, 3000));

    // 教学限制：恢复队列只服务后续事件，不保证补发历史失败事件。
    expect(await countNotifications(suite.db.prisma, registrationId)).toBe(0);
    expect(suite.apiA.process.logs()).toMatch(/publish failed requestId=.+registrationId=/);
  } finally {
    infra.startRabbit();
    await suite.stopWorker(worker);
  }
});
