# 架构决策

本文面向维护者，记录设计选择及其边界。阶段 01–06 与 Turborepo 构建接入已实现，Outbox 与 Redis 锁仍为计划。

| 编号 | 选择 | 原因与边界 |
| --- | --- | --- |
| ADR-01 | pnpm workspace monorepo | 同时管理前端、API 与 Worker，首版无需额外任务编排框架 |
| ADR-02 | PostgreSQL 与 Prisma | 常规数据访问保持简洁，并显式学习 SQL 约束、条件更新和事务 |
| ADR-03 | 从数据库保证名额正确 | 同一个数据库能够覆盖当前业务，不将 Redis 锁作为报名正确性的前提 |
| ADR-04 | 服务端 Session | 通过内存到 Redis 的迁移观察多实例共享状态，账号体系保持演示规模 |
| ADR-05 | Cache Aside | 先查缓存，未命中查数据库，提交写事务后失效缓存，接受展示快照的短暂滞后 |
| ADR-06 | RabbitMQ | 聚焦确认、重试、重复消费和失败队列，主线只学习一种队列 |
| ADR-07 | 数据库通知模拟外部副作用 | 可以通过事务和唯一约束精确观察消费幂等，不接入短信或邮件平台 |
| ADR-08 | Outbox | 在本地事务中保存业务结果和发送意图，后台重试允许重复投递 |
| ADR-09 | 一个 Worker 应用 | 发送与消费是两个职责，初期无需拆成两个独立工程 |
| ADR-10 | Redis 锁选修 | 学习租约与任务协调，不扩大报名业务，不代替数据库约束与消费幂等 |
| ADR-11 | Element Plus 单色主题、Tailwind CSS 与 Inter | 交互组件沿用 Element Plus，以黑白灰主题、大量留白和字重组织信息。Tailwind CSS 辅助布局与响应式，中文采用字体回退，不引入第二套组件体系。 |
| ADR-12 | 在 pnpm workspace 上增量加入 Turborepo | 统一 Web、contracts 与 database 的已有构建，学习任务依赖、本地缓存与耗时观察。保留完整启动和真实实验入口；Prisma 生成每次执行，仅启用本地缓存。见[改造 spec](../../spec/2026-12-18-turborepo-adoption-spec.md)。 |

ADR-01 记录首版选择。ADR-12 是后续工程学习支线，保持原有 workspace 和包边界。

## 版本策略

阶段 01 实施时核对 Node.js、pnpm、NestJS、Prisma、Vue 和 Vite 的兼容版本。依赖使用锁文件固定，容器镜像选择明确版本。

后续阶段只引入本阶段需要的依赖。升级作为单独变更说明，不能在调试业务问题时顺便全量升级。

## 参考资料

- [pnpm workspace](https://pnpm.io/workspaces)
- [NestJS Session](https://docs.nestjs.com/techniques/session)
- [NestJS Redis 缓存](https://docs.nestjs.com/techniques/caching)
- [NestJS RabbitMQ](https://docs.nestjs.com/microservices/rabbitmq)
- [Prisma 事务](https://www.prisma.io/docs/orm/prisma-client/queries/transactions)
- [PostgreSQL 约束](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [Redis 分布式锁](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)
- [RabbitMQ 发布确认与消费确认](https://www.rabbitmq.com/docs/confirms)

这些链接作为后续核对入口。具体 API 以实施时锁定版本的文档为准。
