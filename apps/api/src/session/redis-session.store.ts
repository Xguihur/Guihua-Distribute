import session from 'express-session';
import type { RedisClient } from '../redis/redis-client';

type Callback = (error?: unknown) => void;

function ttlMsFor(sessionData: session.SessionData, fallbackTtlMs: number): number {
  const expires = sessionData.cookie?.expires;
  if (!expires) {
    return fallbackTtlMs;
  }
  const expiresAt = expires instanceof Date ? expires.getTime() : Date.parse(String(expires));
  if (!Number.isFinite(expiresAt)) {
    return fallbackTtlMs;
  }
  return Math.max(1, expiresAt - Date.now());
}

/**
 * 共享 Redis Session：A/B 使用相同签名配置与键前缀。
 * 存储读写失败直接向上抛错，由调用方映射为 503，不降级为内存身份。
 */
export class RedisSessionStore extends session.Store {
  constructor(
    private readonly client: RedisClient,
    private readonly prefix: string,
    private readonly fallbackTtlMs: number,
  ) {
    super();
  }

  private key(sid: string): string {
    return `${this.prefix}${sid}`;
  }

  override get(sid: string, callback: (error: unknown, sessionData?: session.SessionData | null) => void): void {
    this.client
      .get(this.key(sid))
      .then((raw) => {
        if (!raw) {
          callback(null, null);
          return;
        }
        try {
          callback(null, JSON.parse(raw) as session.SessionData);
        } catch {
          callback(null, null);
        }
      })
      .catch((error: unknown) => callback(error));
  }

  override set(sid: string, sessionData: session.SessionData, callback?: Callback): void {
    const ttl = ttlMsFor(sessionData, this.fallbackTtlMs);
    this.client
      .set(this.key(sid), JSON.stringify(sessionData), 'PX', ttl)
      .then(() => callback?.())
      .catch((error: unknown) => callback?.(error));
  }

  override touch(sid: string, sessionData: session.SessionData, callback?: Callback): void {
    const ttl = ttlMsFor(sessionData, this.fallbackTtlMs);
    this.client
      .pexpire(this.key(sid), ttl)
      .then(() => callback?.())
      .catch((error: unknown) => callback?.(error));
  }

  override destroy(sid: string, callback?: Callback): void {
    this.client
      .del(this.key(sid))
      .then(() => callback?.())
      .catch((error: unknown) => callback?.(error));
  }
}
