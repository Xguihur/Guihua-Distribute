import { DEMO_USERS } from '@guihua/contracts';
import type { ActivityView, PublicUser } from '@guihua/contracts';
import type { SuiteContext } from './harness';
import type { HttpClient } from './http';
import { expectApiError } from './http';

export const DEMO_USER = DEMO_USERS[0];

export async function login(client: HttpClient, userId: string): Promise<PublicUser> {
  const response = await client.post<PublicUser>('/api/demo/login', { body: { userId } });
  if (response.status !== 200) {
    throw new Error(`演示登录失败：${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body;
}

export function requireUser(index = 0): { id: string; name: string } {
  const user = DEMO_USERS[index];
  if (!user) {
    throw new Error(`不存在第 ${index} 个演示用户`);
  }
  return user;
}

export function activityPath(activityId: string): string {
  return `/api/activities/${activityId}`;
}

export async function readActivity(
  client: HttpClient,
  activityId: string,
): Promise<{ body: ActivityView; cache: string | null; instance: string | null; requestId: string | null }> {
  const response = await client.get<ActivityView>(activityPath(activityId));
  if (response.status !== 200) {
    throw new Error(`活动读取失败：${response.status}`);
  }
  return {
    body: response.body,
    cache: response.headers.get('X-Cache'),
    instance: response.headers.get('X-Instance-Id'),
    requestId: response.headers.get('X-Request-Id'),
  };
}

export function assertUnauthenticated(status: number, body: unknown): void {
  if (status !== 401) {
    throw new Error(`期望 401，实际 ${status}: ${JSON.stringify(body)}`);
  }
  expectApiError(body, 'UNAUTHENTICATED');
}

export async function expectUnauthenticated(
  client: HttpClient,
  requestPath: string,
  method: 'GET' | 'POST' = 'GET',
): Promise<void> {
  const response =
    method === 'GET' ? await client.get(requestPath) : await client.post(requestPath);
  assertUnauthenticated(response.status, response.body);
}

export function suiteFail(message: string): never {
  throw new Error(message);
}

export { expectApiError };
