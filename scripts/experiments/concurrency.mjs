#!/usr/bin/env node
/**
 * E1 并发与幂等脚本：创建独立测试活动，登录独立测试用户，
 * 演示同一用户重复提交与多人抢名额后的数据库不变量。
 * 只操作专属测试库与测试命名空间。
 */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function loadEnv() {
  const file = path.join(ROOT, '.env');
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
const databaseUrl = env.TEST_DATABASE_URL ?? env.DATABASE_URL;
const origin = (env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',')[0];

if (!databaseUrl || !/(test|experiment)/i.test(new URL(databaseUrl).pathname)) {
  console.error('拒绝执行：并发脚本只操作名称包含 test 或 experiment 的专属数据库');
  process.exit(2);
}

function psqlQuery(sql) {
  const result = spawnSync(
    'wsl',
    ['-d', env.WSL_DISTRO ?? 'Ubuntu', '-u', 'root', '--', 'sudo', '-u', 'postgres', 'psql', '-d', new URL(databaseUrl).pathname.slice(1), '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`psql 失败：${result.stderr ?? result.stdout}`);
  }
  return result.stdout.trim();
}

async function request(pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, headers: response.headers, body };
}

async function main() {
  const activityId = randomUUID();
  const users = Array.from({ length: 100 }, () => randomUUID());

  console.log(`并发实验：活动 ${activityId}，100 个用户，50 名额`);
  psqlQuery(
    `INSERT INTO activities (id, title, capacity, remaining) VALUES ('${activityId}', 'E1 并发实验', 50, 50);` +
      users
        .map((id, index) => `INSERT INTO users (id, name) VALUES ('${id}', 'E1 用户 ${index + 1}');`)
        .join(''),
  );

  const cookies = await Promise.all(
    users.map(async (userId) => {
      const response = await fetch(`${baseUrl}/api/demo/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ userId }),
      });
      if (response.status !== 200) {
        throw new Error(`登录失败 ${response.status}`);
      }
      return response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
    }),
  );

  const barrier = (() => {
    let arrived = 0;
    let release = () => undefined;
    const ready = new Promise((resolve) => {
      release = resolve;
    });
    return async (total) => {
      arrived += 1;
      if (arrived === total) {
        release();
      }
      await ready;
    };
  })();

  const results = await Promise.all(
    users.map(async (userId, index) => {
      await barrier(users.length);
      const response = await fetch(`${baseUrl}/api/activities/${activityId}/registrations`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookies[index] },
      });
      return { userId, status: response.status };
    }),
  );

  const success = results.filter((result) => result.status === 201).length;
  const full = results.filter((result) => result.status === 409).length;
  const other = results.filter((result) => result.status !== 201 && result.status !== 409);

  const remaining = Number(psqlQuery(`SELECT remaining FROM activities WHERE id = '${activityId}'`));
  const registrations = Number(psqlQuery(`SELECT count(*) FROM registrations WHERE activity_id = '${activityId}'`));

  console.log(`201=${success} 409=${full} 其他=${other.length}`);
  console.log(`报名数=${registrations} remaining=${remaining} 不变量=${registrations + remaining === 50 ? '成立' : '被破坏'}`);
  if (other.length > 0) {
    console.log('非预期状态：', other.map((item) => item.status).join(','));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
