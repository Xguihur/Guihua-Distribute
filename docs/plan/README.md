# 演进路线

本文面向学习者，说明每一阶段的顺序、运行组件和学习目标。阶段 01–06 已合并交付并验证；07、08 未实现。

| 阶段 | 依赖 | 新增内容 | 需要回答的问题 | 状态 |
| --- | --- | --- | --- | --- |
| [01 最小闭环](01-minimal-registration/README.md) | 无 | Vue、NestJS、PostgreSQL、Prisma、workspace | 一次报名经过哪些层 | 已实现 |
| [02 并发与幂等](02-concurrency-and-idempotency/README.md) | 01 | 数据库约束、条件更新、事务 | 多人同时报名为何仍然正确 | 已实现 |
| [03 多实例](03-multiple-instances/README.md) | 02 | Nginx、第二个 API 实例 | 哪些状态能共享，哪些不能 | 已实现 |
| [04 共享 Session](04-shared-session/README.md) | 03 | Redis Session | 切换实例后为何仍识别用户 | 已实现 |
| [05 缓存](05-cache/README.md) | 04 | 活动详情缓存与失效 | 读到旧名额为何不造成超额报名 | 已实现 |
| [06 消息队列](06-message-queue/README.md) | 05 | RabbitMQ、Worker、通知记录 | 消费失败或重复投递如何处理 | 已实现 |
| [07 Outbox](07-transactional-outbox/README.md) | 06 | 本地消息表与发送任务 | 数据提交后没发出消息如何恢复 | 计划中 |
| [08 Redis 锁，选修](08-redis-locks-optional/README.md) | 07 | 两个发送任务的租约协调 | 锁过期后为什么仍要幂等 | 选修，计划中 |

## 学习方式

另有一条独立的[工程学习支线：Turborepo](../guide/turborepo.md)。Turborepo 已接入现有三个构建并完成本地缓存验证，记录见[改造 spec](../../spec/2026-12-18-turborepo-adoption-spec.md)。已经能运行项目即可阅读，不要求先完成阶段 07/08。

1. 阅读当前阶段的问题和前置条件。
2. 运行最小实验，观察已有版本的表现。
3. 阅读关键改动与对应原理。
4. 运行限定用例，回读数据库结果。
5. 记录结论，再进入下一阶段。

每一关只增加该关需要的组件。阶段 01 没有 Redis、Nginx、RabbitMQ 和 Worker。

## 检查点

后续使用一个主线工程保存演进。阶段 01–06 的实际验证记录在[交付 spec](../../spec/2026-12-11-stages-01-to-06-delivery-spec.md#10-实施结果2026-12-11)，不补造未单独验证的历史标签。

阶段 03 明确保留内存 Session 的限制，阶段 04 修复。阶段 06 明确保留数据库与消息发布的故障窗口，阶段 07 修复。阶段检查点会记录这些限制。

## 共同验证约定

测试路径、命令与环境入口已实现；每关的白名单结合[验证策略](../testing/strategy.md)生效。

阶段 01–06 的 32 个用例与两条人工链路已通过；阶段 07/08 尚无应用代码与测试结果。
