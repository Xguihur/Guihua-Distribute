import { Controller, Get, Inject } from '@nestjs/common';
import type { PrismaClient } from '@guihua/database';
import type { AppConfig } from './config';
import { isPrismaConnectionError } from './common/errors';
import { APP_CONFIG, PRISMA } from './tokens';

@Controller()
export class HealthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  @Get('health')
  async health(): Promise<{ status: string; instanceId: string; sessionStore: string }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      if (isPrismaConnectionError(error)) {
        throw new Error('database unavailable');
      }
      throw error;
    }
    return {
      status: 'ok',
      instanceId: this.config.instanceId,
      sessionStore: this.config.sessionStore,
    };
  }
}
