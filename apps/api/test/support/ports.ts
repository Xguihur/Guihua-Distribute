import { spawnSync } from 'node:child_process';

/** 只清理本项目专属测试端口上的残留进程，避免上一次被强制退出的测试影响下一次。 */
export function freePortWindows(port: number): void {
  if (process.platform !== 'win32') {
    return;
  }
  const netstat = spawnSync('netstat', ['-ano'], { encoding: 'utf8' });
  const lines = (netstat.stdout ?? '').split(/\r?\n/);
  const pids = new Set<string>();
  for (const line of lines) {
    if (!line.includes(`:${port} `) || !line.includes('LISTENING')) {
      continue;
    }
    const parts = line.trim().split(/\s+/);
    const pid = parts[parts.length - 1];
    if (pid && /^\d+$/.test(pid)) {
      pids.add(pid);
    }
  }
  for (const pid of pids) {
    spawnSync('taskkill', ['/F', '/PID', pid], { stdio: 'ignore' });
  }
  if (pids.size > 0) {
    spawnSync('sleep', ['0.3']);
  }
}

export function freePorts(ports: number[]): void {
  for (const port of ports) {
    freePortWindows(port);
  }
}
