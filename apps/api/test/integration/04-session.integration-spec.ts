import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../support/harness';
import type { ApiInstance, SuiteContext } from '../support/harness';
import { countRegistrations, createActivity, readActivity } from '../support/database';
import { login } from '../support/assertions';
import { PORTS } from '../support/env';
import { createFaultRedis } from '../support/fault-redis';
import { waitFor } from '../support/redis';

let suite: SuiteContext;
const faultRedis = createFaultRedis(6380);
let faultlessApi: ApiInstance | undefined;

beforeAll(async () => {
  suite = await startSuite();
  await faultRedis.start();
  faultlessApi = await suite.startApi({
    name: 'api-fault-redis',
    port: PORTS.faultApi,
    instanceId: 'F',
    redisUrl: `redis://127.0.0.1:${faultRedis.port}`,
    extraEnv: { REDIS_NAMESPACE: 'guihua-test:fault:' },
  });
}, 180000);

afterAll(async () => {
  // 恢复本轮改变的组件状态。
  await faultRedis.start();
  await faultlessApi?.process.stop();
  await suite?.teardown();
});

test('S04-C01 A 登录后同一 Cookie 直接访问 B：me 200，用户 id 一致', async () => {
  const user = DEMO_USERS[0];
  await login(suite.apiA.client, user.id);

  const response = await suite.apiB.client.get('/api/me', { cookie: suite.apiA.client.cookieHeader });
  expect(response.status).toBe(200);
  expect((response.body as { id: string }).id).toBe(user.id);
});

test('S04-C02 同一 Cookie 经网关重复提交 10 次报名：一条报名、只扣一次、跨实例 Session 不丢失', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S04-C02');
  const user = DEMO_USERS[1];
  await login(suite.gatewayClient, user.id);

  const instances = new Set<string>();
  const statuses: number[] = [];
  for (let index = 0; index < 10; index += 1) {
    const response = await suite.gatewayClient.post(`/api/activities/${activity.id}/registrations`);
    statuses.push(response.status);
    expect(response.headers.get('X-Instance-Id')).toBeTruthy();
    instances.add(response.headers.get('X-Instance-Id') ?? '');
  }

  expect(statuses.filter((status) => status === 201)).toHaveLength(1);
  expect(statuses.filter((status) => status === 200)).toHaveLength(9);
  expect(instances).toEqual(new Set(['A', 'B']));
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
});

test('S04-C03 停止 A，等待网关失败探测后原 Cookie 由 B 返回成功，身份仍有效', async () => {
  const user = DEMO_USERS[2];
  await login(suite.gatewayClient, user.id);
  const cookie = suite.gatewayClient.cookieHeader;

  const before = await suite.gatewayClient.get('/api/me');
  expect(before.status).toBe(200);

  await suite.apiA.process.stop();

  const recovered = await waitFor(
    '停止 A 后由 B 完成请求',
    async () => {
      try {
        const response = await suite.gatewayClient.get('/api/me', { cookie, timeoutMs: 5000 });
        if (response.status === 200 && response.headers.get('X-Instance-Id') === 'B') {
          return response;
        }
        return null;
      } catch {
        return null;
      }
    },
    { timeoutMs: 30000, intervalMs: 250 },
  );

  expect((recovered.body as { id: string }).id).toBe(user.id);

  const activity = await createActivity(suite.db.prisma, 5, 'S04-C03');
  const registration = await suite.gatewayClient.post(`/api/activities/${activity.id}/registrations`);
  expect(registration.status).toBe(201);
  expect(registration.headers.get('X-Instance-Id')).toBe('B');
});

test('S04-F01 专属短 TTL Session 在真实 Redis 到期：me 与报名均 401，不新增报名', async () => {
  const activity = await createActivity(suite.db.prisma, 5, 'S04-F01');
  const user = DEMO_USERS[3];

  const shortLived = suite.apiB.client;
  const loginResponse = await shortLived.post('/api/demo/login', {
    body: { userId: user.id },
    headers: { 'x-test-session-ttl-ms': '1500' },
  });
  expect(loginResponse.status).toBe(200);

  const me = await shortLived.get('/api/me');
  expect(me.status).toBe(200);

  await new Promise((resolve) => setTimeout(resolve, 2200));

  const expiredMe = await shortLived.get('/api/me');
  expect(expiredMe.status).toBe(401);

  const expiredRegister = await shortLived.post(`/api/activities/${activity.id}/registrations`);
  expect(expiredRegister.status).toBe(401);
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 5 });
});

test('S04-F02 断开真实 Session 存储后报名：有限超时内 503、数据库不变化，持续断连后可恢复登录', async () => {
  expect(faultlessApi).toBeDefined();
  const api = faultlessApi as ApiInstance;
  const activity = await createActivity(suite.db.prisma, 5, 'S04-F02');
  const user = DEMO_USERS[4];

  await faultRedis.start();
  const loginResponse = await api.client.post('/api/demo/login', { body: { userId: user.id } });
  expect(loginResponse.status).toBe(200);

  const cookie = api.client.cookieHeader;
  const logOffset = api.process.logs().length;
  await faultRedis.stop();

  const startedAt = Date.now();
  const response = await api.client.post(`/api/activities/${activity.id}/registrations`, { cookie });
  const elapsedMs = Date.now() - startedAt;

  expect(response.status).toBe(503);
  expect((response.body as { code: string }).code).toBe('DEPENDENCY_UNAVAILABLE');
  // 有界超时：默认 1s 命令超时，留出进程调度余量。
  expect(elapsedMs).toBeLessThan(8000);

  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 5 });

  // 等待真实连接失败超过原来的 20 次上限，覆盖长时间断连后的恢复。
  // 按实际连接错误推进，而不是用固定 sleep 猜测重连时机。
  await waitFor(
    'Session Redis 连续连接失败至少 21 次',
    async () => {
      const failures = api.process.logs().slice(logOffset).match(/\[redis:session\] redis unavailable:/g);
      return (failures?.length ?? 0) >= 21 ? true : null;
    },
    { timeoutMs: 60000, intervalMs: 250 },
  );

  await faultRedis.start();
  await waitFor(
    'Redis 恢复后同一 API 无需重启即可重新登录',
    async () => {
      const result = await api.client.post('/api/demo/login', { body: { userId: user.id } });
      return result.status === 200 ? result : null;
    },
    { timeoutMs: 15000, intervalMs: 250 },
  );

  const me = await api.client.get('/api/me');
  expect(me.status).toBe(200);
  expect((me.body as { id: string }).id).toBe(user.id);
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 5 });
});
