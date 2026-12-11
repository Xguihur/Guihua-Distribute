import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import type { AppConfig } from './config';
import { ConfigModule } from './config.module';
import { InfrastructureModule } from './infrastructure.module';
import { AuthModule } from './auth/auth.module';
import { ActivityModule } from './activity/activity.module';
import { RegistrationModule } from './registration/registration.module';
import { HealthController } from './health.controller';
import { DebugController } from './debug.controller';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(config),
        InfrastructureModule,
        AuthModule,
        ActivityModule,
        RegistrationModule,
      ],
      controllers: [HealthController, DebugController],
    };
  }
}
