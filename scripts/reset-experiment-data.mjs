#!/usr/bin/env node
/**
 * 只清理独立实验库与测试命名空间。
 * 用法：pnpm db:reset:experiment -- --experiment=stage-01-06 --confirm
 * 必须同时满足：EXPERIMENT_DATABASE_URL 库名包含 experiment、显式实验标识、显式 confirm。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

const args = process.argv.slice(2);
const experiment = args.find((arg) => arg.startsWith('--experiment='))?.slice('--experiment='.length);
const confirmed = args.includes('--confirm');
const env = { ...loadEnv(), ...process.env };

if (!experiment) {
  console.error('拒绝执行：需要 --experiment=<显式实验标识>');
  process.exit(2);
}
if (!confirmed) {
  console.error('拒绝执行：需要显式 --confirm');
  process.exit(2);
}
const url = env.EXPERIMENT_DATABASE_URL;
if (!url) {
  console.error('拒绝执行：缺少 EXPERIMENT_DATABASE_URL');
  process.exit(2);
}
const databaseName = new URL(url).pathname.replace(/^\//, '').split('?')[0];
if (!/experiment/i.test(databaseName)) {
  console.error(`拒绝执行：目标库名 ${databaseName} 不包含 experiment`);
  process.exit(2);
}

console.log(`reset: database=${databaseName} experiment=${experiment}`);
console.log('reset: 只删除四张业务表数据，保留迁移与表结构');

const sql = [
  'TRUNCATE TABLE "notifications", "registrations", "activities", "users" RESTART IDENTITY CASCADE;',
].join(' ');

const result = spawnSync(
  'pnpm',
  ['--filter', '@guihua/database', 'exec', 'prisma', 'db', 'execute', '--stdin', '--schema', 'prisma/schema.prisma'],
  {
    cwd: ROOT,
    input: sql,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...env, DATABASE_URL: url },
  },
);
if (result.status !== 0) {
  console.error(`重置失败：${result.stdout ?? ''}${result.stderr ?? ''}`);
  process.exit(1);
}
console.log('reset: 完成，请重新运行种子或让实验脚本自行准备数据');
