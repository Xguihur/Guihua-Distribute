import { spawnSync } from 'node:child_process';
import net from 'node:net';

export interface FaultRedis {
  url: string;
  port: number;
  start(): Promise<void>;
  stop(): Promise<void>;
  isReachable(): Promise<boolean>;
}

/**
 * 专属故障 Redis：真实 Redis 实例，独立端口与命名空间，只用于 Session 存储故障实验。
 * Windows 开发机通过 WSL 启动；Linux/macOS 直接使用 PATH 中的 redis-server。
 */
export function createFaultRedis(port = 6380): FaultRedis {
  const isWindows = process.platform === 'win32';

  const run = (args: string[]): { status: number; output: string } => {
    if (isWindows) {
      const result = spawnSync('wsl', ['-d', 'Ubuntu', '-u', 'root', '--', ...args], { encoding: 'utf8' });
      return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
    }
    const result = spawnSync(args[0], args.slice(1), { encoding: 'utf8' });
    return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
  };

  const reachable = async (): Promise<boolean> => {
    return new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.setTimeout(1000);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
      socket.once('error', () => resolve(false));
    });
  };

  const start = async (): Promise<void> => {
    if (await reachable()) {
      return;
    }
    const args = [
      'redis-server',
      '--port',
      String(port),
      '--bind',
      '0.0.0.0',
      '--save',
      '',
      '--appendonly',
      'no',
      '--daemonize',
      'yes',
    ];
    const result = run(args);
    if (result.status !== 0) {
      throw new Error(`无法启动故障 Redis（端口 ${port}）：${result.output}`);
    }
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await reachable()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`故障 Redis 在 15s 内未就绪（端口 ${port}）`);
  };

  const stop = async (): Promise<void> => {
    if (!(await reachable())) {
      return;
    }
    run(['redis-cli', '-p', String(port), 'shutdown', 'nosave']);
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (!(await reachable())) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`故障 Redis 在 10s 内未停止（端口 ${port}）`);
  };

  return {
    url: `redis://127.0.0.1:${port}`,
    port,
    start,
    stop,
    isReachable: reachable,
  };
}
