import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../support/harness';
import type { ApiInstance, SuiteContext } from '../support/harness';
import { HttpClient } from '../support/http';
import { countRegistrations, createActivity, readActivity } from '../support/database';
import { login } from '../support/assertions';
import { PORTS } from '../support/env';

let suite: SuiteContext;
let memoryA: ApiInstance | undefined;
let memoryB: ApiInstance | undefined;

beforeAll(async () => {
  suite = await startSuite();
  memoryA = await suite.startApi({
    name: 'memory-a',
    port: PORTS.memoryA,
    instanceId: 'M-A',
    sessionStore: 'memory',
  });
  memoryB = await suite.startApi({
    name: 'memory-b',
    port: PORTS.memoryB,
    instanceId: 'M-B',
    sessionStore: 'memory',
  });
}, 180000);

afterAll(async () => {
  await memoryA?.process.stop();
  await memoryB?.process.stop();
  await suite?.teardown();
});

test('S03-C01 通过真实 Nginx 连续查询公共活动：观察到 A/B 标识，内容一致，请求 id 可追踪', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S03-C01');
  const instances = new Set<string>();
  const bodies = new Set<string>();
  let traced = 0;

  for (let index = 0; index < 10; index += 1) {
    const response = await suite.gatewayClient.get(`/api/activities/${activity.id}`);
    expect(response.status).toBe(200);
    const instance = response.headers.get('X-Instance-Id');
    const requestId = response.headers.get('X-Request-Id');
    expect(instance).toBeTruthy();
    expect(requestId).toBeTruthy();
    if (requestId) {
      traced += 1;
    }
    instances.add(instance ?? '');
    bodies.add(JSON.stringify(response.body));
  }

  expect(instances).toEqual(new Set(['A', 'B']));
  expect(bodies.size).toBe(1);
  expect(traced).toBe(10);
});

test('S03-C02 内存模式：A/B 分别登录同一用户各提交五次，合计一 201、九 200，只扣一个名额', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S03-C02');
  const user = DEMO_USERS[2];

  const clientA = memoryA?.client;
  const clientB = memoryB?.client;
  expect(clientA).toBeDefined();
  expect(clientB).toBeDefined();

  await login(clientA as HttpClient, user.id);
  await login(clientB as HttpClient, user.id);

  // 每个实例的 Cookie 都只对自己的内存 Session 有效。
  const submissions: number[] = [];
  for (let index = 0; index < 5; index += 1) {
    const fromA = await (clientA as HttpClient).post(`/api/activities/${activity.id}/registrations`);
    const fromB = await (clientB as HttpClient).post(`/api/activities/${activity.id}/registrations`);
    submissions.push(fromA.status, fromB.status);
  }

  expect(submissions.filter((status) => status === 201)).toHaveLength(1);
  expect(submissions.filter((status) => status === 200)).toHaveLength(9);
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
});

test('S03-F01 内存模式：A 登录后把同一 Cookie 直接发给 B，B 返回 401，A 仍识别原身份', async () => {
  expect(memoryA).toBeDefined();
  expect(memoryB).toBeDefined();

  const user = DEMO_USERS[3];
  await login((memoryA as ApiInstance).client, user.id);
  const cookie = (memoryA as ApiInstance).client.cookieHeader;
  expect(cookie).toContain('guihua.sid=');

  const viaB = await (memoryB as ApiInstance).client.get('/api/me', { cookie });
  expect(viaB.status).toBe(401);
  expect((viaB.body as { code: string }).code).toBe('UNAUTHENTICATED');

  const viaA = await (memoryA as ApiInstance).client.get('/api/me', { cookie });
  expect(viaA.status).toBe(200);
  expect((viaA.body as { id: string }).id).toBe(user.id);
});
