# 运行与实验指南

本指南描述**已经实现并实际验证**的入口。所有命令从仓库根目录运行。

Turborepo 已接入现有三个构建，操作、缓存实验与耗时见 [Turborepo 教学](turborepo.md)。完整启动仍使用本指南的 `pnpm dev:full`。

## 1. 准备环境

| 依赖 | 本次验证版本 | 说明 |
| --- | --- | --- |
| Node.js | 20.20.2 | `engines` 要求 20.11–20.x |
| pnpm | 9.15.9 | 通过 `packageManager` 固定 |
| PostgreSQL | 18.7 | 三个库：`guihua`、`guihua_test`、`guihua_experiment` |
| Redis | 7.x | Session + 活动缓存共用实例，键前缀分离 |
| RabbitMQ | 4.0.5 | 需要 management 插件（15672） |
| Nginx | 1.27.5 | 网关，轮询 API A/B |

本次交付的验证环境是 WSL2 中的真实 PostgreSQL/Redis/RabbitMQ + Windows 主机进程 + Windows 版 Nginx（`.local/nginx`，不进 Git）。仓库没有 Docker 时，`pnpm dev:full` 会尝试通过 WSL 启动中间件。

```powershell
# 1) 依赖
pnpm install

# 2) 环境文件（.env 不进 Git）
Copy-Item .env.example .env

# 3) 数据库迁移（幂等）与种子（幂等，不清空已有报名）
pnpm db:migrate
pnpm db:seed
```

数据库账号、密码与库名在 `.env` 中配置；`.env.example` 只含本地占位值。

## 2. 唯一推荐入口

```powershell
pnpm dev:full
```

该入口依次执行：

1. 检查 3100 / 3101 / 8080 / 5173 端口占用，冲突时给出明确错误；
2. 检查 PostgreSQL / Redis / RabbitMQ，缺失时尝试启动本机服务；
3. 应用迁移并写入幂等种子；
4. 启动 API A（3100）、API B（3101）、Nginx 网关（8080）、Worker、Vite 页面（5173）；
5. 输出可访问地址与组件状态。

停止用 `Ctrl+C`：只关闭本项目创建的进程，中间件保持运行。

| 地址 | 用途 |
| --- | --- |
| http://localhost:5173 | 页面（同源代理 `/api` 到网关） |
| http://localhost:8080/api | 网关，轮询 API A/B |
| http://localhost:15672 | RabbitMQ 管理界面（`guihua` / 本地密码） |

## 3. 演示身份

| 名称 | userId |
| --- | --- |
| 林见山 | `22222222-2222-4222-8222-000000000001` |
| 沈望舒 | `22222222-2222-4222-8222-000000000002` |
| 顾长风 | `22222222-2222-4222-8222-000000000003` |
| 苏晚晴 | `22222222-2222-4222-8222-000000000004` |
| 程遇 | `22222222-2222-4222-8222-000000000005` |

活动固定为 `11111111-1111-4111-8111-111111111111`，50 个名额。

## 4. 实验

### E1 并发与幂等

```powershell
pnpm experiment:concurrency
```

脚本在**专属测试库**中创建一个新活动与 100 个用户，先逐个演示登录，再用启动屏障同时提交，最后回读报名数与 `remaining`，打印不变量是否成立。预期 `201=50 409=50`，`报名数 + remaining = 50`。

### E2 实例与身份

1. 连续刷新活动，观察折叠区的「处理实例」在 A/B 之间轮换。
2. 内存 Session 对照：以 `SESSION_STORE=memory` 启动两个实例（见 `apps/api/test/integration/03-instances.integration-spec.ts`），在 A 登录后把同一 Cookie 发给 B，B 返回 401；A 仍识别原身份。
3. 默认 Redis 模式下，同一 Cookie 在 A/B 都有效。

### E3 缓存

```powershell
pnpm experiment:cache
```

连续两次查询同一活动：第一次 `X-Cache: MISS`，第二次 `HIT`（TTL 5 秒）。设置 `DEMO_USER_ID` 后脚本会报名并观察提交后的失效回源。

### E4 通知与积压

```powershell
pnpm experiment:worker status   # 进程 + 三个队列的 ready/unacked/consumers
pnpm experiment:worker pause    # 停止本项目 Worker，消息开始积压
pnpm experiment:worker resume   # 恢复，积压被消费
```

暂停期间报名：报名 201、`notification=null`、队列 `ready` 增长；恢复后刷新我的报名即可看到送达时间。

### E5 漏发窗口（已知教学限制）

在发布前停止 RabbitMQ（`service rabbitmq-server stop` / `docker compose -p guihua stop rabbitmq`），然后报名：

- 报名仍然 201 并已落库；
- API 日志出现 `publish failed requestId=... registrationId=... eventId=...`；
- `notification` 保持 `null`；
- 恢复队列只服务后续新事件，**不保证补发历史失败事件**。

这是阶段 06 明确保留的边界，阶段 07 的 Outbox 才会消除它。对应用例 S06-F04 通过即为「准确复现并说明限制」。

## 5. 集成测试

真实 PostgreSQL、Redis、RabbitMQ、Nginx、API 与 Worker，不使用 SQLite 或 mock。测试只操作 `guihua_test` 库与 `guihua-test` 命名空间。

```powershell
# API 五个文件，26 个用例
pnpm --filter @guihua/api test:integration --runInBand --runTestsByPath test/integration/01-registration.integration-spec.ts test/integration/02-concurrency.integration-spec.ts test/integration/03-instances.integration-spec.ts test/integration/04-session.integration-spec.ts test/integration/05-cache.integration-spec.ts --testNamePattern '^S0[1-5]-'

# Worker 一个文件，6 个用例
pnpm --filter @guihua/worker test:integration --runTestsByPath test/integration/06-notifications.integration-spec.ts --testNamePattern '^S06-'
```

测试会自行启动固定端口（4100/4101/4102/4200/4201/4300/8180）的 API、内存模式对照实例与 Nginx，并在 `afterAll` 停止。被测故障钩子仅在这些进程的 `TEST_HOOKS_ENABLED=true` 下存在。

测试库迁移使用 `TEST_DATABASE_URL`；`startSuite()` 启动前会 `TRUNCATE` 四张业务表，因此不要把它指向演示库。

## 6. 数据重置

```powershell
pnpm db:reset:experiment -- --experiment=stage-01-06 --confirm
```

脚本要求：`EXPERIMENT_DATABASE_URL` 的库名包含 `experiment`、显式实验标识、显式 `--confirm`。只 TRUNCATE 四张业务表，保留迁移与表结构；不提供 HTTP 重置入口，不使用全局 Docker 清理。

## 7. 恢复清单

| 改动 | 恢复方式 |
| --- | --- |
| `SESSION_STORE=memory` 对照实例 | 停止该实例，回到默认 `redis` |
| 暂停 Worker | `pnpm experiment:worker resume` |
| 停止 RabbitMQ | `service rabbitmq-server start`（或 `docker compose -p guihua start rabbitmq`） |
| 停止 Redis | `service redis-server start` |
| 专属故障 Redis（6380） | 测试退出时自动再次启动；手动 `redis-cli -p 6380 shutdown nosave` |
| 实验数据 | 重置脚本或 `TRUNCATE` 专属测试库 |

## 8. 端口

| 端口 | 用途 |
| --- | --- |
| 3100 / 3101 | API A / API B |
| 8080 | Nginx 网关 |
| 5173 | Vite 页面 |
| 5432 | PostgreSQL |
| 6379 | Redis |
| 6380 | 专属故障 Redis（仅测试/实验） |
| 5672 / 15672 | RabbitMQ AMQP / 管理界面 |
