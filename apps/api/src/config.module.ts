import { Global, Module } from '@nestjs/common';
import type { AppConfig } from './config';
import { APP_CONFIG } from './tokens';

@Global()
@Module({})
export class ConfigModule {
  static register(config: AppConfig) {
    return {
      module: ConfigModule,
      global: true,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
