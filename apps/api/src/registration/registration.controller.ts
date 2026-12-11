import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { MyRegistrationView, RegistrationView } from '@guihua/contracts';
import { AppError } from '../common/errors';
import { DroppedByExperiment } from '../common/dropped-response';
import { createTestHooks } from '../common/test-hooks';
import type { TestHooks } from '../common/test-hooks';
import { requireUuid } from '../common/validation';
import { sessionUser } from '../auth/auth.controller';
import { RegistrationService } from '../registration/registration.service';
import { ActivityService } from '../activity/activity.service';
import { EventPublisher } from '../publisher/event-publisher';
import { APP_CONFIG } from '../tokens';
import type { AppConfig } from '../config';

function assertNoIdentityInBody(body: unknown): void {
  if (body === undefined || body === null) {
    return;
  }
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'INVALID_INPUT', '报名请求不需要业务请求体');
  }
  const keys = Object.keys(body);
  if (keys.includes('userId') || keys.includes('user_id')) {
    throw new AppError(400, 'INVALID_INPUT', '报名身份只能来自 Session，请求体不能指定 userId');
  }
  if (keys.length > 0) {
    throw new AppError(400, 'INVALID_INPUT', '报名请求不需要业务请求体');
  }
}

@Controller('activities')
export class RegistrationController {
  private readonly hooks: TestHooks;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly registrations: RegistrationService,
    private readonly activities: ActivityService,
    private readonly publisher: EventPublisher,
  ) {
    this.hooks = createTestHooks(config.testHooksEnabled);
  }

  @Post(':activityId/registrations')
  async register(
    @Param('activityId') activityIdParam: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegistrationView> {
    const user = sessionUser(req);
    const activityId = requireUuid(activityIdParam, 'activityId');
    assertNoIdentityInBody(body);

    const failpoint = this.hooks.failpoint(req);
    const result = await this.registrations.register({ activityId, userId: user.id, failpoint });

    if (result.created) {
      const invalidateFailed = await this.activities.invalidate(activityId, failpoint === 'cache-delete-fail');
      if (invalidateFailed) {
        console.warn(`[cache] stale snapshot retained activity=${activityId}`);
      }

      const event = this.publisher.buildEvent({
        id: result.registration.id,
        activityId: result.registration.activityId,
        userId: result.registration.userId,
      });
      await this.publisher.publishRegistrationCreated(event, req.requestId);
    }

    res.status(result.created ? 201 : 200);

    if (result.created && failpoint === 'drop-response-after-commit') {
      console.warn(`[experiment] dropping response after commit registration=${result.registration.id}`);
      throw new DroppedByExperiment();
    }

    return {
      id: result.registration.id,
      activityId: result.registration.activityId,
      userId: result.registration.userId,
      createdAt: result.registration.createdAt.toISOString(),
      created: result.created,
    };
  }

  @Get(':activityId/registration')
  async mine(
    @Param('activityId') activityIdParam: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const user = sessionUser(req);
    const activityId = requireUuid(activityIdParam, 'activityId');
    if (!(await this.registrations.activityExists(activityId))) {
      throw new AppError(404, 'ACTIVITY_NOT_FOUND', '活动不存在');
    }
    const registration = await this.registrations.findMine(activityId, user.id);
    // 契约要求显式 null，而不是空响应体。
    const body: MyRegistrationView | null = registration ? { ...registration, created: false } : null;
    res.status(200).json(body);
  }
}
