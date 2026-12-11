# Monorepo 设计

本文面向实施者，定义 pnpm workspace 中的目录职责与依赖边界。当前目录只有文档，尚未创建 workspace 配置和包清单。

## 规划目录

```text
Guihua-Distribute/
  apps/
    web/                  Vue 页面
    api/                  NestJS HTTP 应用
    worker/               阶段 06 起的后台应用
  packages/
    contracts/            HTTP 与事件的数据契约
    database/             Prisma schema、迁移和数据库客户端
  infra/                  分阶段容器与 Nginx 配置
  scripts/                数据重置和实验操作
  docs/
    plan/                 总体规格和各关任务
    architecture/         架构、接口、数据与决策
    testing/              验证边界
```

每个应用和共享包目前用 README 记录职责。上图中的源码、配置和测试目录会在对应阶段创建。

## Workspace 设计

| 包名，规划值 | 允许依赖的内部包 | 开始实现 |
| --- | --- | --- |
| `@guihua/web` | `@guihua/contracts` | 01 |
| `@guihua/api` | `@guihua/contracts`、`@guihua/database` | 01 |
| `@guihua/worker` | `@guihua/contracts`、`@guihua/database` | 06 |
| `@guihua/contracts` | 无 | 01 |
| `@guihua/database` | 无 | 01 |

使用 pnpm 的 workspace 依赖连接这些包。根目录保存一份锁文件。具体 pnpm 与 Node.js 版本在首关核对并固定。

## 共享包的限制

`contracts` 只保存 HTTP 响应类型、业务错误码和事件数据类型。它不导入 NestJS、Prisma、Redis 或 Node.js 专属实现。前端不直接导入 Prisma 模型。

输入运行时验证由 API 承担。TypeScript 类型不能代替运行时验证。共享包不扩张成通用 SDK。

`database` 保存 schema、迁移、种子数据入口和数据库客户端工厂。API 与 Worker 分别管理自己的连接生命周期。包内不自动建立全局网络连接。

报名业务留在 API 的报名服务中。Worker 不导入 API 的 Controller 或 NestJS 根模块。

## 应用内部结构

API 初期只需要演示身份、活动、报名三个业务模块。缓存是活动查询的依赖。通知查询在阶段 06 加入。

Worker 在阶段 06 只有通知消费者，在阶段 07 增加 Outbox 发送任务。两种职责共享进程，后续无需为了演示再拆成多个项目。

## 工程规模

首关不增加 Nx、Turborepo、通用仓储层或插件系统。pnpm workspace 承担依赖组织。各应用使用自己的运行与测试入口。

共享 TypeScript 配置只有发生实际重复时再提取。目录预留不构成提前安装后续中间件的理由。
