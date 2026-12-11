import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, loadEnv } from './config';
import { startConsumer } from './bootstrap';

const PID_FILE = path.resolve(__dirname, '../../../.local/worker.pid');

function writePidFile(): void {
  mkdirSync(path.dirname(PID_FILE), { recursive: true });
  writeFileSync(PID_FILE, String(process.pid));
}

function clearPidFile(): void {
  if (existsSync(PID_FILE)) {
    rmSync(PID_FILE, { force: true });
  }
}

async function main(): Promise<void> {
  loadEnv();
  const config = loadConfig();
  const runtime = await startConsumer(config);
  writePidFile();
  process.on('exit', clearPidFile);

  const shutdown = (signal: string): void => {
    console.log(`[worker] ${signal} received, stopping`);
    runtime
      .stop()
      .catch((error: unknown) => {
        console.error('[worker] stop failed:', error);
      })
      .finally(() => {
        clearPidFile();
        process.exit(0);
      });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[worker] failed to start:', error);
  process.exitCode = 1;
});
