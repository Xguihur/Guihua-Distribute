import { Controller, Get, Inject } from '@nestjs/common';
import type { AppConfig } from './config';
import { AppError } from './common/errors';
import { APP_CONFIG, QUERY_STATS } from './tokens';
import type { QueryStats } from './infrastructure.module';

/**
 * 仅在 TEST_HOOKS_ENABLED 时存在的测试观察入口。
 * 用于证明缓存命中时没有活动详情 SQL，不承担业务职责。
 */
@Controller('_test')
export class DebugController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(QUERY_STATS) private readonly stats: QueryStats,
  ) {}

  private ensureEnabled(): void {
    if (!this.config.testHooksEnabled) {
      throw new AppError(404, 'INVALID_INPUT', '接口不存在');
    }
  }

  @Get('sql-stats')
  sqlStats(): { total: number; activitySelects: number } {
    this.ensureEnabled();
    return { total: this.stats.total, activitySelects: this.stats.activitySelects };
  }
}
