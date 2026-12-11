import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { API_DIR, ROOT, WORKER_DIR } from './env';

export interface ManagedProcess {
  readonly name: string;
  readonly port: number | null;
  logs(): string;
  waitForLog(pattern: RegExp, timeoutMs?: number): Promise<string>;
  stop(): Promise<void>;
  kill(signal?: NodeJS.Signals): Promise<void>;
  isRunning(): boolean;
}

export interface SpawnOptions {
  name: string;
  cwd: string;
  entry: string;
  env: Record<string, string>;
  port?: number;
}

function withNodePath(): string {
  const parts = [path.join(ROOT, 'node_modules', '.bin'), process.env.PATH ?? ''];
  return parts.filter(Boolean).join(path.delimiter);
}

export function spawnManagedProcess(options: SpawnOptions): ManagedProcess {
  const stdout: string[] = [];
  const child: ChildProcess = spawn(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', options.entry],
    {
      cwd: options.cwd,
      env: { ...process.env, ...options.env, PATH: withNodePath() },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );

  const append = (chunk: Buffer, target: string[] = stdout): void => {
    const text = chunk.toString('utf8');
    target.push(text);
    if (process.env.HARNESS_VERBOSE === '1') {
      process.stdout.write(`[${options.name}] ${text}`);
    }
  };

  child.stdout?.on('data', (chunk: Buffer) => append(chunk));
  child.stderr?.on('data', (chunk: Buffer) => append(chunk));

  let exitCode: number | null = null;
  child.on('exit', (code) => {
    exitCode = code ?? 0;
  });

  const logs = (): string => stdout.join('');

  const stop = async (signal: NodeJS.Signals = 'SIGTERM'): Promise<void> => {
    if (exitCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 5000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill(signal);
    });
  };

  return {
    name: options.name,
    port: options.port ?? null,
    logs,
    async waitForLog(pattern: RegExp, timeoutMs = 30000): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const text = logs();
        if (pattern.test(text)) {
          return text;
        }
        if (exitCode !== null) {
          throw new Error(`${options.name} 已退出(${exitCode})，未出现日志 ${pattern}\n${text}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`${options.name} 在 ${timeoutMs}ms 内未出现日志 ${pattern}\n${logs()}`);
    },
    stop,
    kill: (signal: NodeJS.Signals = 'SIGKILL') => stop(signal),
    isRunning: () => exitCode === null,
  };
}

export function spawnCoordinator(name: string, script: string, args: string[]): ManagedProcess {
  const stdout: string[] = [];
  const child = spawn(process.execPath, [script, ...args], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk.toString('utf8')));
  child.stderr?.on('data', (chunk: Buffer) => stdout.push(chunk.toString('utf8')));

  return {
    name,
    port: null,
    logs: () => stdout.join(''),
    async waitForLog(pattern: RegExp, timeoutMs = 30000): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const text = stdout.join('');
        if (pattern.test(text)) {
          return text;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`${name} 未出现日志 ${pattern}\n${stdout.join('')}`);
    },
    async stop(): Promise<void> {
      if (child.exitCode !== null) {
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill('SIGTERM');
      });
    },
    async kill(): Promise<void> {
      child.kill('SIGKILL');
      await new Promise((resolve) => setTimeout(resolve, 200));
    },
    isRunning: () => child.exitCode === null,
  };
}

export function runCommand(
  command: string,
  args: string[],
  env: Record<string, string>,
  cwd = ROOT,
): { status: number; output: string } {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env, PATH: withNodePath() },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  return {
    status: result.status ?? 1,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

export function apiEntry(): { cwd: string; entry: string } {
  return { cwd: API_DIR, entry: 'src/main.ts' };
}

export function workerEntry(): { cwd: string; entry: string } {
  return { cwd: WORKER_DIR, entry: 'src/main.ts' };
}
