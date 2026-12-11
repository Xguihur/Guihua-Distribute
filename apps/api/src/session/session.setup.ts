import type { NextFunction, Request, RequestHandler, Response } from 'express';
import session from 'express-session';

export interface SessionSetup {
  middleware: RequestHandler;
  errorMiddleware: RequestHandler;
}

/**
 * Cookie 固定为 guihua.sid、HttpOnly、SameSite=Lax、根路径、30 分钟有效期。
 * 两个实例共用签名密钥与 Redis 键前缀；内存对照模式用于演示跨实例失效。
 */
export function createSessionSetup(options: {
  store: session.Store;
  secret: string;
  ttlMs: number;
  isProduction: boolean;
}): SessionSetup {
  const middleware = session({
    name: 'guihua.sid',
    secret: options.secret,
    store: options.store,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: options.isProduction,
      path: '/',
      maxAge: options.ttlMs,
    },
  });

  const errorMiddleware = (error: unknown, req: Request, res: Response, next: NextFunction): void => {
    const isSessionError = req.session !== undefined || typeof error === 'object';
    if (!isSessionError) {
      next(error);
      return;
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    console.warn(`[session-store] unavailable: ${error instanceof Error ? error.message : String(error)}`);
    res.status(503).json({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Session 存储暂时不可用',
      requestId: req.requestId ?? 'unknown',
    });
  };

  return { middleware, errorMiddleware };
}
