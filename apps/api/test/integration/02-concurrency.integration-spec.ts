import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../support/harness';
import type { SuiteContext } from '../support/harness';
import { HttpClient } from '../support/http';
import { countRegistrations, createActivity, createUsers, findRegistration, readActivity } from '../support/database';
import { login } from '../support/assertions';

/** 启动屏障：所有参与者准备完成后同一时刻放行，不使用随机 sleep。 */
function gate(count: number): { arrive: () => Promise<void> } {
  let arrived = 0;
  let open = false;
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return {
    async arrive(): Promise<void> {
      arrived += 1;
      if (arrived === count) {
        open = true;
        resolve();
        return;
      }
      if (!open) {
        await promise;
      }
    },
  };
}

let suite: SuiteContext;
let api: HttpClient;

beforeAll(async () => {
  suite = await startSuite();
  api = suite.apiA.client;
}, 180000);

afterAll(async () => {
  await suite?.teardown();
});

test('S02-C01 同一登录用户同时提交 10 次：一 201、九 200、一条报名、remaining=49', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S02-C01');
  await login(api, DEMO_USERS[0].id);

  const barrier = gate(10);
  const results = await Promise.all(
    Array.from({ length: 10 }, async () => {
      const client = new HttpClient(suite.apiA.baseUrl, suite.env.allowedOrigin);
      client.adoptCookies(api);
      await barrier.arrive();
      return client.post(`/api/activities/${activity.id}/registrations`);
    }),
  );

  const statuses = results.map((result) => result.status);
  expect(statuses.filter((status) => status === 201)).toHaveLength(1);
  expect(statuses.filter((status) => status === 200)).toHaveLength(9);
  expect(statuses.some((status) => status >= 500)).toBe(false);

  const ids = new Set(results.map((result) => (result.body as { id: string }).id));
  const createdAt = new Set(results.map((result) => (result.body as { createdAt: string }).createdAt));
  expect(ids.size).toBe(1);
  expect(createdAt.size).toBe(1);

  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
});

test('S02-C02 100 个已登录用户争抢 50 名额：50 次 201、50 次 409，报名 50、remaining=0', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S02-C02');
  const users = await createUsers(suite.db.prisma, 100);

  const clients = await Promise.all(
    users.map(async (user) => {
      const client = new HttpClient(suite.apiA.baseUrl, suite.env.allowedOrigin);
      const response = await client.post('/api/demo/login', { body: { userId: user.id } });
      expect(response.status).toBe(200);
      return client;
    }),
  );

  const barrier = gate(100);
  const results = await Promise.all(
    clients.map(async (client) => {
      await barrier.arrive();
      return client.post(`/api/activities/${activity.id}/registrations`);
    }),
  );

  const statuses = results.map((result) => result.status);
  expect(statuses.filter((status) => status === 201)).toHaveLength(50);
  expect(statuses.filter((status) => status === 409)).toHaveLength(50);
  expect(statuses.some((status) => status >= 500)).toBe(false);
  for (const rejected of results.filter((result) => result.status === 409)) {
    expect((rejected.body as { code: string }).code).toBe('ACTIVITY_FULL');
  }

  const registrations = await countRegistrations(suite.db.prisma, activity.id);
  const after = await readActivity(suite.db.prisma, activity.id);
  expect(registrations).toBe(50);
  expect(after?.remaining).toBe(0);
  expect(registrations + (after?.remaining ?? -1)).toBe(after?.capacity);
});

test('S02-C03 活动满员后已报名用户重试：200/created=false、原 id 与 createdAt，不再次扣减', async () => {
  const activity = await createActivity(suite.db.prisma, 1, 'S02-C03');
  await login(api, DEMO_USERS[1].id);
  const first = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(first.status).toBe(201);

  const second = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(second.status).toBe(200);
  expect((second.body as { created: boolean }).created).toBe(false);
  expect((second.body as { id: string }).id).toBe((first.body as { id: string }).id);
  expect((second.body as { createdAt: string }).createdAt).toBe((first.body as { createdAt: string }).createdAt);

  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 0 });
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
});

test('S02-F01 扣减后、创建报名之前注入一次异常：事务回滚，两项保持原值', async () => {
  const activity = await createActivity(suite.db.prisma, 10, 'S02-F01');
  await login(api, DEMO_USERS[2].id);

  const response = await api.post(`/api/activities/${activity.id}/registrations`, {
    headers: { 'x-test-failpoint': 'after-decrement' },
  });
  expect(response.status).toBeGreaterThanOrEqual(500);

  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 10 });
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
  expect(await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[2].id)).toBeNull();
});

test('S02-F02 事务已提交后断开响应，再重试：200 返回原报名，只扣一次名额', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S02-F02');
  await login(api, DEMO_USERS[3].id);

  let dropped = false;
  try {
    await api.post(`/api/activities/${activity.id}/registrations`, {
      headers: { 'x-test-failpoint': 'drop-response-after-commit' },
      timeoutMs: 4000,
    });
  } catch {
    dropped = true;
  }
  expect(dropped).toBe(true);

  const committed = await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[3].id);
  expect(committed).not.toBeNull();
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });

  const retry = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(retry.status).toBe(200);
  expect((retry.body as { created: boolean }).created).toBe(false);
  expect((retry.body as { id: string }).id).toBe(committed?.id);

  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
});
