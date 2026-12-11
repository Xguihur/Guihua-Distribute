import { randomUUID } from 'node:crypto';
import { DEMO_USERS } from '@guihua/contracts';
import { startSuite } from '../support/harness';
import type { SuiteContext } from '../support/harness';
import { HttpClient } from '../support/http';
import { expectApiError } from '../support/http';
import { countRegistrations, createActivity, findRegistration, readActivity } from '../support/database';
import { login } from '../support/assertions';

const DEMO_ACTIVITY_ID = '11111111-1111-4111-8111-111111111111';

let suite: SuiteContext;
let api: HttpClient;

beforeAll(async () => {
  suite = await startSuite();
  api = suite.apiA.client;
}, 180000);

afterAll(async () => {
  await suite?.teardown();
});

test('S01-C01 演示登录后查询 50 名额活动，再首次报名', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S01-C01');
  await login(api, DEMO_USERS[0].id);

  const before = await api.get(`/api/activities/${activity.id}`);
  expect(before.status).toBe(200);
  expect(before.body).toMatchObject({ title: 'S01-C01', capacity: 50, remaining: 50 });

  const registered = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(registered.status).toBe(201);
  expect(registered.body).toMatchObject({ created: true, userId: DEMO_USERS[0].id });

  const after = await readActivity(suite.db.prisma, activity.id);
  expect(after?.remaining).toBe(49);
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
  expect(await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[0].id)).not.toBeNull();
});

test('S01-C02 再次查询我的报名：id 与 createdAt 不变，用户归属正确', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S01-C02');
  await login(api, DEMO_USERS[1].id);
  const created = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(created.status).toBe(201);

  const first = await api.get(`/api/activities/${activity.id}/registration`);
  const second = await api.get(`/api/activities/${activity.id}/registration`);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);

  const firstBody = first.body as { id: string; createdAt: string; userId: string };
  const secondBody = second.body as { id: string; createdAt: string; userId: string };
  expect(firstBody.id).toBe((created.body as { id: string }).id);
  expect(secondBody.id).toBe(firstBody.id);
  expect(secondBody.createdAt).toBe(firstBody.createdAt);
  expect(firstBody.userId).toBe(DEMO_USERS[1].id);
});

test('S01-C03 重启 API 后重新登录查询：原报名仍在且不重新扣减', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S01-C03');
  await login(api, DEMO_USERS[2].id);
  const created = await api.post(`/api/activities/${activity.id}/registrations`);
  expect(created.status).toBe(201);
  const registrationId = (created.body as { id: string }).id;

  await suite.restartApiA();

  const freshClient = suite.apiA.client;
  await login(freshClient, DEMO_USERS[2].id);
  const mine = await freshClient.get(`/api/activities/${activity.id}/registration`);
  expect(mine.status).toBe(200);
  expect((mine.body as { id: string }).id).toBe(registrationId);

  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 49 });
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(1);
});

test('S01-C04 无 Session 提交报名：401 且无新增报名或名额变化', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S01-C04');
  const anonymous = new HttpClient(suite.apiA.baseUrl);

  const response = await anonymous.post(`/api/activities/${activity.id}/registrations`);
  expect(response.status).toBe(401);
  expectApiError(response.body, 'UNAUTHENTICATED');

  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 50 });
  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
});

test('S01-C05 合法 UUID 但不存在的活动：404 ACTIVITY_NOT_FOUND', async () => {
  const missingId = randomUUID();
  const response = await api.get(`/api/activities/${missingId}`);
  expect(response.status).toBe(404);
  expectApiError(response.body, 'ACTIVITY_NOT_FOUND');
  expect(await suite.db.prisma.activity.count({ where: { id: missingId } })).toBe(0);
});

test('S01-C06 非法格式 userId 登录：400 INVALID_INPUT，me 仍为 401', async () => {
  const client = new HttpClient(suite.apiA.baseUrl);
  const response = await client.post('/api/demo/login', { body: { userId: 'not-a-uuid' } });
  expect(response.status).toBe(400);
  expectApiError(response.body, 'INVALID_INPUT');

  const me = await client.get('/api/me');
  expect(me.status).toBe(401);
  expectApiError(me.body, 'UNAUTHENTICATED');
});

test('S01-C07 报名 body 携带其他 userId：400 INVALID_INPUT，不创建报名不扣名额', async () => {
  const activity = await createActivity(suite.db.prisma, 50, 'S01-C07');
  await login(api, DEMO_USERS[3].id);

  const response = await api.post(`/api/activities/${activity.id}/registrations`, {
    body: { userId: DEMO_USERS[4].id },
  });
  expect(response.status).toBe(400);
  expectApiError(response.body, 'INVALID_INPUT');

  expect(await countRegistrations(suite.db.prisma, activity.id)).toBe(0);
  expect(await readActivity(suite.db.prisma, activity.id)).toMatchObject({ remaining: 50 });
  expect(await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[3].id)).toBeNull();
  expect(await findRegistration(suite.db.prisma, activity.id, DEMO_USERS[4].id)).toBeNull();
});

test('S01-C08 非允许 Origin 的写请求：400 INVALID_INPUT，不建立身份', async () => {
  const client = new HttpClient(suite.apiA.baseUrl);
  const response = await client.post('/api/demo/login', {
    body: { userId: DEMO_USERS[0].id },
    origin: 'http://evil.example',
  });
  expect(response.status).toBe(400);
  expectApiError(response.body, 'INVALID_INPUT');

  const me = await client.get('/api/me');
  expect(me.status).toBe(401);
  expectApiError(me.body, 'UNAUTHENTICATED');
});
