import { Module } from '@nestjs/common';
import { ActivityCache } from '../cache/activity-cache';
import { ActivityService } from './activity.service';
import { ActivityController } from './activity.controller';

@Module({
  controllers: [ActivityController],
  providers: [ActivityService, ActivityCache],
  exports: [ActivityService],
})
export class ActivityModule {}
