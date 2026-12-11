# Scripts

- `dev-full.mjs`：统一启动入口。
- `infra.mjs`：中间件启停状态。
- `gateway.mjs` + `nginx-config.mjs`：生成并启动 Nginx。
- `reset-experiment-data.mjs`：受保护的实验库重置。
- `experiments/`：并发、缓存、Worker 实验。
- `with-env.mjs`：加载根 `.env` 后执行子命令。
