import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { ActivityView } from '@guihua/contracts';
import { AppError } from '../common/errors';
import { requireUuid } from '../common/validation';
import { ActivityService } from '../activity/activity.service';

@Controller('activities')
export class ActivityController {
  constructor(@Inject(ActivityService) private readonly activities: ActivityService) {}

  @Get(':activityId')
  async detail(
    @Param('activityId') activityId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ActivityView> {
    const id = requireUuid(activityId, 'activityId');
    const lookup = await this.activities.lookup(id);
    res.setHeader('X-Cache', lookup.cache);
    if (!lookup.activity) {
      throw new AppError(404, 'ACTIVITY_NOT_FOUND', '活动不存在');
    }
    return lookup.activity;
  }
}
