#!/usr/bin/env node
/**
 * E3 缓存对照：连续查询观察 MISS/HIT，报名后观察回源。
 * 只使用公共活动查询与演示身份，不修改缓存 TTL。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function loadEnv() {
  const file = path.join(process.cwd(), '.env');
  const env = {};
  if (!existsSync(file)) {
    return env;
  }
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) {
      env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

const env = { ...loadEnv(), ...process.env };
const baseUrl = env.EXPERIMENT_API_URL ?? `http://127.0.0.1:${env.GATEWAY_PORT ?? 8080}`;
const origin = (env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',')[0];
const activityId = env.DEMO_ACTIVITY_ID ?? '11111111-1111-4111-8111-111111111111';

async function main() {
  const first = await fetch(`${baseUrl}/api/activities/${activityId}`);
  console.log(
    `第一次查询 X-Cache=${first.headers.get('X-Cache')} X-Instance-Id=${first.headers.get('X-Instance-Id')}`,
  );

  const second = await fetch(`${baseUrl}/api/activities/${activityId}`);
  console.log(
    `第二次查询 X-Cache=${second.headers.get('X-Cache')} X-Instance-Id=${second.headers.get('X-Instance-Id')}`,
  );

  if (!env.DEMO_USER_ID) {
    console.log('未设置 DEMO_USER_ID，跳过报名后的缓存失效观察');
    return;
  }

  const login = await fetch(`${baseUrl}/api/demo/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ userId: env.DEMO_USER_ID }),
  });
  if (login.status !== 200) {
    throw new Error(`登录失败 ${login.status}`);
  }
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');

  const registered = await fetch(`${baseUrl}/api/activities/${activityId}/registrations`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie },
  });
  console.log(`报名 ${registered.status}`);

  const after = await fetch(`${baseUrl}/api/activities/${activityId}`);
  console.log(`报名后查询 X-Cache=${after.headers.get('X-Cache')}（应为 MISS，回源到数据库）`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
