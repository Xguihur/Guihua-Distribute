# Guihua Distribute · 报名系统演进实验室

一场 50 名额活动的报名演示，用真实组件学习数据库并发、多实例、共享 Session、Redis 缓存与消息队列。默认运行阶段 01–06 的完整版本：两个相同 API、Nginx 轮询、Redis Session 与缓存、RabbitMQ + Worker 异步通知。

**当前状态：阶段 01–06 已实现并验证。** 32 个集成用例通过，两条人工链路（完整体验、实验恢复）已在真实浏览器与真实 PostgreSQL / Redis / RabbitMQ / Nginx / API / Worker 上完成。记录见[交付 spec 第 10 节](spec/2026-12-11-stages-01-to-06-delivery-spec.md#10-实施结果2026-12-11)。

## 快速开始

```powershell
pnpm install
Copy-Item .env.example .env      # 按本地中间件修改账号口令
pnpm dev:full
```

`pnpm dev:full` 检查端口与中间件，应用迁移与幂等种子，然后启动 API A(3100)、API B(3101)、Nginx 网关(8080)、Worker、Vite 页面(5173)。打开 http://localhost:5173。

完整准备、实验步骤与恢复方式见[运行与实验指南](docs/guide/running-and-experiments.md)。

## 固定业务

- 预置一场活动，初始总名额 50；5 个演示身份，通过演示登录切换。
- 查看活动、报名、查看我的报名与模拟通知。
- 同一用户每个活动最多一条报名；重复请求返回原记录。名额不为负，成功报名数 + 剩余名额 = 总名额由事务与数据库约束共同保证。

## 技术选择

| 部分 | 技术 | 版本 |
| --- | --- | --- |
| 前端 | Vue 3、TypeScript、Vite、Element Plus、Tailwind CSS | 3.5.13 / 5.4.11 / 2.9.11 / 3.4.17 |
| API | NestJS | 10.4.22 |
| 数据库 | PostgreSQL、Prisma | 18.7 / 6.19.3 |
| monorepo | pnpm workspace | pnpm 9.15.9，Node 20.20.2 |
| 构建编排与缓存 | Turborepo | 2.11.17 |
| 负载均衡 | Nginx、两份相同 API | Nginx 1.27.5 |
| 共享状态 | Redis Session | Redis 7.x |
| 缓存 | Redis（Cache Aside） | 同上 |
| 消息队列 | RabbitMQ + Worker | 4.0.5 |
| 可靠投递 | PostgreSQL Outbox | 阶段 07，未实现 |

前端为大量留白的黑白灰界面，Inter 为首选字体（本地 `@fontsource/inter`），Element Plus 承担交互组件，Tailwind CSS 负责布局与响应式。

## Turborepo 学习支线

Turborepo 可以根据包依赖安排构建顺序，并复用相同输入产生的构建结果。本项目用它管理 Web、contracts 与 database 的现有构建。pnpm 继续管理依赖，Vite 与 TypeScript 继续执行编译。[官方介绍](https://turborepo.dev/docs/getting-started/add-to-existing-repository)

这条支线适合已经能启动项目、准备学习工程工具的读者。通过它可以观察：修改 Web 后哪些任务重跑、共享包如何影响下游，以及缓存命中节省了多少构建时间。

**当前已接入并完成本地构建验证（2026-12-18，Turbo 2.11.17）。** 日常构建使用 `pnpm build`，耗时分析与时间线使用 `pnpm build:analyze`，只构建共享包仍用 `pnpm build:packages`，完整实验继续使用 `pnpm dev:full`。先读 [Turborepo 教学](docs/guide/turborepo.md)，验收证据见[改造 spec](spec/2026-12-18-turborepo-adoption-spec.md)。

## 演进路线

| 阶段 | 核心问题 | 状态 |
| --- | --- | --- |
| [01 最小报名闭环](docs/plan/01-minimal-registration/README.md) | 单用户如何完成报名 | 已实现 |
| [02 并发与幂等](docs/plan/02-concurrency-and-idempotency/README.md) | 重复请求和并发如何保持数据正确 | 已实现 |
| [03 多实例与负载均衡](docs/plan/03-multiple-instances/README.md) | 同一应用运行两份会发生什么 | 已实现 |
| [04 共享 Session](docs/plan/04-shared-session/README.md) | 请求换实例后如何保持身份 | 已实现 |
| [05 缓存](docs/plan/05-cache/README.md) | 如何减少查询并面对旧数据 | 已实现 |
| [06 异步通知](docs/plan/06-message-queue/README.md) | 如何处理消费失败和重复消息 | 已实现 |
| [07 可靠投递](docs/plan/07-transactional-outbox/README.md) | 数据库提交后消息没发出去怎么办 | 计划中 |
| [08 Redis 锁，选修](docs/plan/08-redis-locks-optional/README.md) | 多个后台任务如何协调 | 选修，计划中 |

阶段 03 的内存 Session 跨实例失效，以及阶段 06 的数据库提交与消息发布之间的故障窗口，是**明确保留的教学边界**，由实验稳定复现；不是未修复缺陷。

## 架构（阶段 06）

```mermaid
flowchart LR
  Web[Vue 单页] -->|同源 /api| Nginx[Nginx 网关]
  Nginx --> A[API A]
  Nginx --> B[API B]
  A --> PG[(PostgreSQL)]
  B --> PG
  A --> Redis[(Redis Session 缓存)]
  B --> Redis
  A -->|提交后直接发布| MQ[RabbitMQ]
  B -->|提交后直接发布| MQ
  MQ --> W[通知 Worker]
  W --> PG
```

数据库与队列之间没有 Outbox：进程停止或发布失败时消息可能丢失，报名仍然成功，通知为空。

## 验证

```powershell
# API：26 例
pnpm --filter @guihua/api test:integration --runInBand --runTestsByPath test/integration/01-registration.integration-spec.ts test/integration/02-concurrency.integration-spec.ts test/integration/03-instances.integration-spec.ts test/integration/04-session.integration-spec.ts test/integration/05-cache.integration-spec.ts --testNamePattern '^S0[1-5]-'

# Worker：6 例
pnpm --filter @guihua/worker test:integration --runTestsByPath test/integration/06-notifications.integration-spec.ts --testNamePattern '^S06-'
```

测试需要真实中间件（PostgreSQL、Redis、RabbitMQ、Nginx），只操作 `guihua_test` 库与 `guihua-test.*` 命名空间，会自行启动测试端口上的 API、内存模式对照实例与 Nginx。

## 仓库导航

- [运行与实验指南](docs/guide/running-and-experiments.md)
- [Turborepo 教学：作用、构建缓存与耗时观察](docs/guide/turborepo.md)
- [Turborepo 改造 spec（已实施）](spec/2026-12-18-turborepo-adoption-spec.md)
- [Monorepo 现状与 Turborepo 定位](docs/architecture/monorepo.md)
- [本次交付 spec 与验证记录](spec/2026-12-11-stages-01-to-06-delivery-spec.md)
- [业务规则与数据设计](docs/architecture/domain-and-data.md)
- [接口契约](docs/architecture/api-contract.md)
- [前端设计](docs/architecture/frontend.md)
- [本地环境与版本](docs/architecture/local-environment.md)
- [基础设施与 Compose](infra/README.md)
- [架构决策](docs/architecture/decisions.md)
- [验证策略](docs/testing/strategy.md)

## 范围

不包含阶段 07 Outbox、阶段 08 Redis 锁、真实短信/邮件、账号注册与密码体系、支付、取消报名、候补、活动 CRUD、微服务拆分、Kubernetes 与集群高可用。演示登录只接受预置身份，定位为本地学习入口。
