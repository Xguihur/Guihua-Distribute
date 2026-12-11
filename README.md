# Guihua Distribute · 报名系统演进实验室

这是面向前端转全栈开发者的分布式技术学习项目。项目围绕一场活动的报名功能，逐步学习数据库并发、多实例、Redis、消息队列和可靠投递。

**当前状态：架构设计与阶段计划已编写，业务尚未实现。** 仓库没有应用源码、依赖清单、数据库迁移或可运行的容器配置。目录中的 README 用于说明后续职责。

## 从哪里开始

1. 阅读[项目范围与完成条件](docs/plan/00-project-spec.md)。
2. 阅读[演进路线](docs/plan/README.md)。
3. 阅读[架构设计](docs/architecture/overview.md)和[monorepo 设计](docs/architecture/monorepo.md)。
4. 本轮按[前六阶段一次性交付 spec](spec/2026-12-11-stages-01-to-06-delivery-spec.md)推进，阶段计划用于回看各项技术的学习目标。

## 固定业务

- 预置一场活动，初始总名额为 50。
- 预置演示用户，通过演示登录切换身份。
- 查看活动、报名、查看自己的报名结果。
- 后期增加报名成功通知，用数据库记录模拟通知送达。

从阶段 02 起，报名必须满足：同一用户最多报名一次，名额不为负，成功报名人数加剩余名额等于总名额。

## 技术选择

| 部分 | 技术 | 首次使用 |
| --- | --- | --- |
| 前端 | Vue 3、TypeScript、Vite、Element Plus、Tailwind CSS | 阶段 01 |
| API | NestJS、TypeScript | 阶段 01 |
| 数据库 | PostgreSQL、Prisma | 阶段 01 |
| monorepo | pnpm workspace | 阶段 01 |
| 负载均衡 | Nginx、两份相同 API | 阶段 03 |
| 共享状态 | Redis Session | 阶段 04 |
| 缓存 | Redis | 阶段 05 |
| 消息队列 | RabbitMQ、NestJS Worker | 阶段 06 |
| 可靠投递 | PostgreSQL Outbox | 阶段 07 |

具体依赖版本会在阶段 01 实施时核对兼容性并锁定。阶段 01 只启动 API、前端和 PostgreSQL。

前端采用大量留白的黑白灰界面，以 Inter 为首选字体，通过加粗突出重点。Element Plus 承担组件交互，Tailwind CSS 辅助布局、间距与响应式。详细约定见[前端视觉规范](docs/architecture/frontend.md#视觉规范)。当前仅为设计要求，尚未安装相关依赖或实现主题。

## 演进路线

| 阶段 | 核心问题 | 状态 |
| --- | --- | --- |
| [01 最小报名闭环](docs/plan/01-minimal-registration/README.md) | 单用户如何完成报名 | 计划中 |
| [02 并发与幂等](docs/plan/02-concurrency-and-idempotency/README.md) | 重复请求和并发如何保持数据正确 | 计划中 |
| [03 多实例与负载均衡](docs/plan/03-multiple-instances/README.md) | 同一应用运行两份会发生什么 | 计划中 |
| [04 共享 Session](docs/plan/04-shared-session/README.md) | 请求换实例后如何保持身份 | 计划中 |
| [05 缓存](docs/plan/05-cache/README.md) | 如何减少查询并面对旧数据 | 计划中 |
| [06 异步通知](docs/plan/06-message-queue/README.md) | 如何处理消费失败和重复消息 | 计划中 |
| [07 可靠投递](docs/plan/07-transactional-outbox/README.md) | 数据库提交后消息没发出去怎么办 | 计划中 |
| [08 Redis 锁，选修](docs/plan/08-redis-locks-optional/README.md) | 多个后台任务如何协调 | 选修，计划中 |

阶段 03 会保留内存 Session 无法跨实例共享的已知问题。阶段 06 会保留数据库写入与消息发布之间的故障窗口。这些是下一阶段的学习输入，不能当作完整能力验收通过。

## 目标架构

![阶段 07 目标架构](docs/architecture/diagrams/target-architecture.svg)

图中展示阶段 07 的设计目标，当前组件均未实现。两个后台任务属于同一个 Worker 应用。API 在本地事务中写报名和 Outbox，发送任务再将事件交给 RabbitMQ。

## 仓库导航

- [业务规则与数据设计](docs/architecture/domain-and-data.md)
- [接口契约](docs/architecture/api-contract.md)
- [前端设计](docs/architecture/frontend.md)
- [本地环境与演进版本](docs/architecture/local-environment.md)
- [架构决策](docs/architecture/decisions.md)
- [验证策略](docs/testing/strategy.md)
- [本次设计检查记录](docs/testing/design-review.md)
- [文档维护约定](CONTRIBUTING.md)

本次只验证文档、目录和 Git 忽略规则。应用测试、性能结论和故障恢复能力均尚未验证。
