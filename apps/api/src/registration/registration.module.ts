import { Module } from '@nestjs/common';
import { ActivityModule } from '../activity/activity.module';
import { RegistrationService } from './registration.service';
import { RegistrationController } from './registration.controller';
import { EventPublisher } from '../publisher/event-publisher';

@Module({
  imports: [ActivityModule],
  controllers: [RegistrationController],
  providers: [RegistrationService, EventPublisher],
})
export class RegistrationModule {}
