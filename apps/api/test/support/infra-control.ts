import { spawnSync } from 'node:child_process';

export interface InfraControl {
  stopRabbit(): void;
  startRabbit(): void;
  stopRedis(): void;
  startRedis(): void;
}

function wsl(command: string): { status: number; output: string } {
  const result = spawnSync('wsl', ['-d', 'Ubuntu', '-u', 'root', '--', 'bash', '-lc', command], {
    encoding: 'utf8',
    timeout: 60000,
  });
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/**
 * 故障实验只能操作本项目自己的本机中间件服务。
 * 当前验证环境是 WSL2 中的 PostgreSQL/Redis/RabbitMQ/Nginx；
 * 其他环境可用 INFRA_* 命令覆盖（例如 docker compose stop rabbitmq）。
 */
export function createInfraControl(): InfraControl {
  const run = (command: string): { status: number; output: string } => {
    if (process.platform === 'win32') {
      return wsl(command);
    }
    const result = spawnSync('bash', ['-lc', command], { encoding: 'utf8', timeout: 60000 });
    return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
  };

  const check = (label: string, result: { status: number; output: string }): void => {
    if (result.status !== 0) {
      throw new Error(`${label} 失败：${result.output}`);
    }
  };

  return {
    stopRabbit(): void {
      check(
        '停止 RabbitMQ',
        run(process.env.INFRA_STOP_RABBIT ?? 'service rabbitmq-server stop'),
      );
    },
    startRabbit(): void {
      check(
        '启动 RabbitMQ',
        run(process.env.INFRA_START_RABBIT ?? 'service rabbitmq-server start'),
      );
      // 服务脚本返回后端口仍需短暂预热。
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        const probe = run('rabbitmq-diagnostics -q ping >/dev/null 2>&1 && echo UP');
        if (probe.output.includes('UP')) {
          return;
        }
        spawnSync('sleep', ['0.5']);
      }
      throw new Error('RabbitMQ 在 60s 内未就绪');
    },
    stopRedis(): void {
      check('停止 Redis', run(process.env.INFRA_STOP_REDIS ?? 'service redis-server stop'));
    },
    startRedis(): void {
      check('启动 Redis', run(process.env.INFRA_START_REDIS ?? 'service redis-server start'));
    },
  };
}
