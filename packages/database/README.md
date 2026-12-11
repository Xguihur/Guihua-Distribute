# 数据库包，规划目录

本目录供 API 和 Worker 复用数据库设施，目前没有 Prisma schema、迁移或客户端。

规划包名为 `@guihua/database`。计划保存 schema、迁移、种子数据入口和客户端工厂。

数据库客户端生成产物计划放在 `src/generated/`，该目录由 Git 忽略。schema、迁移和种子数据源码需要提交。

具体规则见[数据设计](../../docs/architecture/domain-and-data.md)。
