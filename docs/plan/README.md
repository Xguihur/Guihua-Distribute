# 演进路线

本文面向学习者，说明每一阶段的顺序、运行组件和学习目标。所有阶段当前均未实现。

| 阶段 | 依赖 | 新增内容 | 需要回答的问题 | 状态 |
| --- | --- | --- | --- | --- |
| [01 最小闭环](01-minimal-registration/README.md) | 无 | Vue、NestJS、PostgreSQL、Prisma、workspace | 一次报名经过哪些层 | 计划中 |
| [02 并发与幂等](02-concurrency-and-idempotency/README.md) | 01 | 数据库约束、条件更新、事务 | 多人同时报名为何仍然正确 | 计划中 |
| [03 多实例](03-multiple-instances/README.md) | 02 | Nginx、第二个 API 实例 | 哪些状态能共享，哪些不能 | 计划中 |
| [04 共享 Session](04-shared-session/README.md) | 03 | Redis Session | 切换实例后为何仍识别用户 | 计划中 |
| [05 缓存](05-cache/README.md) | 04 | 活动详情缓存与失效 | 读到旧名额为何不造成超额报名 | 计划中 |
| [06 消息队列](06-message-queue/README.md) | 05 | RabbitMQ、Worker、通知记录 | 消费失败或重复投递如何处理 | 计划中 |
| [07 Outbox](07-transactional-outbox/README.md) | 06 | 本地消息表与发送任务 | 数据提交后没发出消息如何恢复 | 计划中 |
| [08 Redis 锁，选修](08-redis-locks-optional/README.md) | 07 | 两个发送任务的租约协调 | 锁过期后为什么仍要幂等 | 选修，计划中 |

## 学习方式

1. 阅读当前阶段的问题和前置条件。
2. 运行最小实验，观察已有版本的表现。
3. 阅读关键改动与对应原理。
4. 运行限定用例，回读数据库结果。
5. 记录结论，再进入下一阶段。

每一关只增加该关需要的组件。阶段 01 没有 Redis、Nginx、RabbitMQ 和 Worker。

## 检查点

后续使用一个主线工程和阶段标签保存演进。`stage-01` 到 `stage-07` 仅在实际完成后创建。

阶段 03 明确保留内存 Session 的限制，阶段 04 修复。阶段 06 明确保留数据库与消息发布的故障窗口，阶段 07 修复。阶段检查点会记录这些限制。

## 共同验证约定

所有测试路径、命令和环境入口当前均为计划，实际执行前核对。每关的白名单结合[验证策略](../testing/strategy.md)生效。

当前没有应用测试结果。完成设计不代表任何运行能力通过验证。
