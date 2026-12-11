import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

function readEnvPort(): number {
  const file = path.resolve(__dirname, '../../.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = /^\s*WEB_PORT\s*=\s*(\d+)\s*$/.exec(line);
      if (match) {
        return Number(match[1]);
      }
    }
  }
  return 5173;
}

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      // contracts 是纯类型与常量包，直接引用源码可避免 CJS → ESM 具名导出问题。
      '@guihua/contracts': path.resolve(__dirname, '../../packages/contracts/src/index.ts'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: readEnvPort(),
    strictPort: true,
    proxy: {
      // 浏览器始终访问同源页面入口；/api 由 Vite 交给 Nginx，再分发到 API A/B。
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: false,
        ws: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
