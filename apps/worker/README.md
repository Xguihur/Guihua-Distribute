# Worker 应用，规划目录

本目录供阶段 06 及后续的 NestJS 后台应用使用，目前只有职责说明。

阶段 06 实现通知消费。阶段 07 增加 Outbox 发送任务。初期一个进程运行两种职责。

规划包名为 `@guihua/worker`。测试计划放在 `test/integration/`。阶段 01 不创建 Worker 依赖或运行入口。

相关设计见[异步通知计划](../../docs/plan/06-message-queue/README.md)和[Outbox 计划](../../docs/plan/07-transactional-outbox/README.md)。
