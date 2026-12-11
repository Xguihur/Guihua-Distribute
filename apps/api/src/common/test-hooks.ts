import type { Request } from 'express';
import { AppError } from './errors';

export type Failpoint =
  | 'after-decrement'
  | 'drop-response-after-commit'
  | 'cache-delete-fail';

const FAILPOINTS: readonly Failpoint[] = [
  'after-decrement',
  'drop-response-after-commit',
  'cache-delete-fail',
];

export interface TestHooks {
  enabled: boolean;
  failpoint(req: Request): Failpoint | null;
  sessionTtlMs(req: Request): number | null;
}

/**
 * 故障钩子只在显式本地实验或集成测试进程启用，不作为普通业务接口暴露。
 */
export function createTestHooks(enabled: boolean): TestHooks {
  return {
    enabled,
    failpoint(req) {
      if (!enabled) {
        return null;
      }
      const raw = req.headers['x-test-failpoint'];
      const value = Array.isArray(raw) ? raw[0] : raw;
      if (value === undefined) {
        return null;
      }
      return FAILPOINTS.includes(value as Failpoint) ? (value as Failpoint) : null;
    },
    sessionTtlMs(req) {
      if (!enabled) {
        return null;
      }
      const raw = req.headers['x-test-session-ttl-ms'];
      const value = Array.isArray(raw) ? raw[0] : raw;
      if (value === undefined) {
        return null;
      }
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new AppError(400, 'INVALID_INPUT', 'x-test-session-ttl-ms 必须是正整数');
      }
      return parsed;
    },
  };
}
