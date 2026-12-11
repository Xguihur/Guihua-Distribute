import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config';

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
  }
}

export function requestContextMiddleware(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const requestId = randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Instance-Id', config.instanceId);
    next();
  };
}

export function originGuardMiddleware(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }

    const origin = req.headers.origin;
    if (origin === undefined) {
      // 非浏览器客户端（脚本、集成测试客户端）不携带 Origin；同源校验只拒绝明确的第三方来源。
      next();
      return;
    }

    if (config.allowedOrigins.includes(origin)) {
      next();
      return;
    }

    res.status(400).json({
      code: 'INVALID_INPUT',
      message: '写请求来源不被允许',
      requestId: req.requestId,
    });
  };
}
