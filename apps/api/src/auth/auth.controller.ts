import { Body, Controller, Get, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { PublicUser } from '@guihua/contracts';
import { AppError } from '../common/errors';
import { createTestHooks } from '../common/test-hooks';
import type { TestHooks } from '../common/test-hooks';
import { requireUuid } from '../common/validation';
import { AuthService } from '../auth/auth.service';
import { APP_CONFIG } from '../tokens';
import type { AppConfig } from '../config';

export function sessionUser(req: Request): PublicUser {
  if (!req.session?.userId) {
    throw new AppError(401, 'UNAUTHENTICATED', '请先完成演示登录');
  }
  return { id: req.session.userId, name: req.session.userName ?? '' };
}

@Controller()
export class AuthController {
  private readonly hooks: TestHooks;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly authService: AuthService,
  ) {
    this.hooks = createTestHooks(config.testHooksEnabled);
  }

  @Post('demo/login')
  async login(
    @Body() body: { userId?: unknown } | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const userId = requireUuid(body?.userId, 'userId');
    const user = await this.authService.findUser(userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', '演示用户不存在');
    }

    const ttlMs = this.hooks.sessionTtlMs(req);
    req.session.userId = user.id;
    req.session.userName = user.name;
    if (ttlMs !== null) {
      req.session.cookie.maxAge = ttlMs;
    }

    await new Promise<void>((resolve, reject) => {
      req.session.save((error) => (error ? reject(error) : resolve()));
    }).catch((error: unknown) => {
      console.warn(`[session-store] save failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Session 存储暂时不可用', error);
    });

    res.status(200);
    return user;
  }

  @Get('me')
  me(@Req() req: Request): PublicUser {
    return sessionUser(req);
  }
}
