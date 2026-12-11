import { randomUUID } from 'node:crypto';
import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../support/harness';
import type { ApiInstance, SuiteContext } from '../support/harness';
import { countRegistrations, createActivity, createUsers, readActivity } from '../support/database';
import { login } from '../support/assertions';
import { NAMESPACE, PORTS } from '../support/env';
import { createFaultRedis } from '../support/fault-redis';
import { waitFor } from '../support/redis';

let suite: SuiteContext;
const faultRedis = createFaultRedis(6380);
const extraApis: ApiInstance[] = [];

async function startExtraApi(options: Parameters<SuiteContext['startApi']>[0]): Promise<ApiInstance> {
  const api = await suite.startApi(options);
  extraApis.push(api);
  return api;
}

async function stopExtraApis(): Promise<void> {
  while (extraApis.length > 0) {
    const api = extraApis.pop();
    if (api) {
      await api.process.stop();
    }
  }
}

function cacheKey(activityId: string): string {
  return `${NAMESPACE.cache}${activityId}`;
}

async function sqlStats(): Promise<{ total: number; activitySelects: number }> {
  const response = await suite.apiA.client.get('/api/_test/sql-stats');
  expect(response.status).toBe(200);
  return response.body as { total: number; activitySelects: number };
}

beforeAll(async () => {
  suite = await startSuite();
}, 180000);

afterAll(async () => {
  await stopExtraApis();
  await faultRedis.start();
  await suite?.teardown();
});

test('S05-C01 清除缓存后连续查询两次：MISS 后 HIT，第二次没有活动详情 SQL', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S05-C01');
  await suite.redis.client.del(cacheKey(activity.id));

  const before = await sqlStats();
  const first = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(first.status).toBe(200);
  expect(first.headers.get('X-Cache')).toBe('MISS');
  const afterFirst = await sqlStats();
  expect(afterFirst.activitySelects).toBe(before.activitySelects + 1);

  const second = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(second.status).toBe(200);
  expect(second.headers.get('X-Cache')).toBe('HIT');
  expect(JSON.stringify(second.body)).toBe(JSON.stringify(first.body));

  const afterSecond = await sqlStats();
  expect(afterSecond.activitySelects).toBe(afterFirst.activitySelects);
  expect(await suite.redis.client.exists(cacheKey(activity.id))).toBe(1);
});

test('S05-C02 预热缓存后报名，再查询：失效后回源得到数据库当前 remaining', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S05-C02');
  await login(suite.apiA.client, DEMO_USERS[0].id);

  const warm = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(warm.headers.get('X-Cache')).toBe('MISS');
  const hit = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(hit.headers.get('X-Cache')).toBe('HIT');
  expect((hit.body as { remaining: number }).remaining).toBe(50);

  const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`);
  expect(registered.status).toBe(201);

  const after = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(after.headers.get('X-Cache')).toBe('MISS');
  expect((after.body as { remaining: number }).remaining).toBe(49);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
});

test('S05-F01 保持 Redis 可读、注入一次缓存删除失败：报名成功，旧快照到期后回源', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S05-F01');
  await login(suite.apiA.client, DEMO_USERS[1].id);

  const warm = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(warm.headers.get('X-Cache')).toBe('MISS');
  await suite.apiA.client.get(`/api/activities/${activity.id}`);

  const registered = await suite.apiA.client.post(`/api/activities/${activity.id}/registrations`, {
    headers: { 'x-test-failpoint': 'cache-delete-fail' },
  });
  expect(registered.status).toBe(201);

  const stale = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(stale.headers.get('X-Cache')).toBe('HIT');
  expect((stale.body as { remaining: number }).remaining).toBe(50);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });

  // 演示 TTL 为 5 秒；等待原条目到期，不修改正常 TTL。
  await waitFor(
    '缓存条目到期后回源',
    async () => {
      const response = await suite.apiA.client.get(`/api/activities/${activity.id}`);
      const remaining = (response.body as { remaining: number }).remaining;
      return response.headers.get('X-Cache') === 'MISS' && remaining === 49 ? true : null;
    },
    { timeoutMs: 15000, intervalMs: 500 },
  );

  const fresh = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(fresh.headers.get('X-Cache')).toBe('HIT');
  expect((fresh.body as { remaining: number }).remaining).toBe(49);
});

test('S05-F02 Redis 不可用时查询公共活动：有限超时内回源成功，X-Cache=BYPASS', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S05-F02');
  await faultRedis.start();

  const api = await startExtraApi({
    name: 'api-cache-fault',
    port: PORTS.faultApi,
    instanceId: 'CF',
    redisUrl: `redis://127.0.0.1:${faultRedis.port}`,
    extraEnv: { REDIS_NAMESPACE: 'guihua-cache-fault:' },
  });

  try {
    await faultRedis.stop();

    const startedAt = Date.now();
    const response = await api.client.get(`/api/activities/${activity.id}`, { timeoutMs: 10000 });
    const elapsedMs = Date.now() - startedAt;

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Cache')).toBe('BYPASS');
    expect((response.body as { remaining: number }).remaining).toBe(50);
    expect(elapsedMs).toBeLessThan(8000);
  } finally {
    await faultRedis.start();
  }
});

test('S05-C03 缓存仍显示有名额但数据库合法满员：新用户报名 409，数据库不变', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S05-C03');
  const warm = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(warm.headers.get('X-Cache')).toBe('MISS');
  expect((warm.body as { remaining: number }).remaining).toBe(50);

  const users = await createUsers(suite.db.prisma, 50);
  const [extraUser] = await createUsers(suite.db.prisma, 1);
  await suite.db.prisma.registration.createMany({
    data: users.map((user) => ({
      id: randomUUID(),
      activityId: activity.id,
      userId: user.id,
    })),
  });
  await suite.db.prisma.activity.update({ where: { id: activity.id }, data: { remaining: 0 } });

  const hit = await suite.apiA.client.get(`/api/activities/${activity.id}`);
  expect(hit.headers.get('X-Cache')).toBe('HIT');
  expect((hit.body as { remaining: number }).remaining).toBe(50);

  const newcomer = await startExtraApi({
    name: 'api-newcomer',
    port: PORTS.aux,
    instanceId: 'NC',
    extraEnv: { REDIS_NAMESPACE: 'guihua-newcomer:' },
  });

  await login(newcomer.client, extraUser.id);
  const rejection = await newcomer.client.post(`/api/activities/${activity.id}/registrations`);
  expect(rejection.status).toBe(409);
  expect((rejection.body as { code: string }).code).toBe('ACTIVITY_FULL');

  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(50);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 0, capacity: 50 });
});
