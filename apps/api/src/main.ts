import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import session from 'express-session';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { loadConfig, loadEnv } from './config';
import type { AppConfig } from './config';
import { AllExceptionsFilter } from './common/exception.filter';
import { originGuardMiddleware, requestContextMiddleware } from './common/middleware';
import { createSessionSetup } from './session/session.setup';
import { RedisSessionStore } from './session/redis-session.store';
import type { RedisClient } from './redis/redis-client';
import { SESSION_REDIS } from './tokens';

export async function createApplication(config: AppConfig): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: ['error', 'warn', 'log'],
  });

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(requestContextMiddleware(config));
  app.use(originGuardMiddleware(config));

  // 写请求入口的 JSON 解析；格式错误直接映射为 400 INVALID_INPUT。
  const jsonParser = express.json({ limit: '64kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    jsonParser(req, res, (error?: unknown) => {
      if (error) {
        res.status(400).json({
          code: 'INVALID_INPUT',
          message: '请求体不是合法 JSON',
          requestId: req.requestId ?? 'unknown',
        });
        return;
      }
      next();
    });
  });

  const store: session.Store =
    config.sessionStore === 'redis'
      ? new RedisSessionStore(
          app.get<RedisClient>(SESSION_REDIS),
          config.sessionPrefix,
          config.sessionTtlMs,
        )
      : new session.MemoryStore();

  const sessionSetup = createSessionSetup({
    store,
    secret: config.sessionSecret,
    ttlMs: config.sessionTtlMs,
    isProduction: process.env.NODE_ENV === 'production',
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    sessionSetup.middleware(req, res, (error?: unknown) => {
      if (error) {
        sessionSetup.errorMiddleware(error, req, res, next);
        return;
      }
      next();
    });
  });

  app.enableShutdownHooks();
  return app;
}

async function bootstrap(): Promise<void> {
  loadEnv();
  const config = loadConfig();
  const app = await createApplication(config);
  await app.listen(config.port, '0.0.0.0');
  console.log(
    `api ready: instance=${config.instanceId} port=${config.port} sessionStore=${config.sessionStore} cache=${config.cacheEnabled ? 'on' : 'off'} testHooks=${config.testHooksEnabled}`,
  );
}

if (require.main === module) {
  bootstrap().catch((error) => {
    console.error('api failed to start:', error);
    process.exitCode = 1;
  });
}
