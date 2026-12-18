# Monorepo 与 Turborepo

本文面向已经运行过项目的学习者，介绍当前包结构、依赖边界，以及已接入的 Turborepo。阶段 01–06 与 Turborepo 构建接入已实现。

## 当前目录与依赖

```text
Guihua-Distribute/
  apps/
    web/                  Vue 页面，Vite 开发与构建
    api/                  NestJS HTTP 应用，运行时启动两份实例
    worker/               RabbitMQ 通知消费者
  packages/
    contracts/            HTTP 与事件的数据契约、常量
    database/             Prisma schema、迁移、种子和客户端工厂
  infra/                  中间件与 Nginx 配置
  scripts/                完整启动、基础设施与实验入口
  docs/                   架构、学习指南和阶段计划
  spec/                   可执行的改造与交付规格
```

根目录已有 `pnpm-workspace.yaml`、`pnpm-lock.yaml`、`package.json` 和 `tsconfig.base.json`。`packageManager` 固定 pnpm 9.15.9，`engines` 限定 Node 20.11–20.x。本次检查环境为 Node 20.20.2、pnpm 9.15.9。

| 包 | 实际声明的内部依赖 | 当前构建入口 |
| --- | --- | --- |
| `@guihua/web` | `@guihua/contracts` | `vite build` → `apps/web/dist/` |
| `@guihua/api` | `@guihua/contracts`、`@guihua/database` | 没有 `build`，使用 ts-node 启动 |
| `@guihua/worker` | `@guihua/contracts`、`@guihua/database` | 没有 `build`，使用 ts-node 启动 |
| `@guihua/contracts` | 无 | `tsc -p tsconfig.json` → `packages/contracts/dist/` |
| `@guihua/database` | `@guihua/contracts` | `tsc -p tsconfig.json` → `packages/database/dist/` |

依赖以各包 `package.json` 中的 `workspace:*` 为准。API A 和 API B 都运行 `apps/api`，构建时只有一个 API 包。

Web 的 Vite 配置将 `@guihua/contracts` 指向共享包源码。这个别名用于处理现有模块格式，改造时保留。

## Turborepo 放在哪一层

| 工具 | 本项目中的职责 | 学习时观察什么 |
| --- | --- | --- |
| pnpm workspace | 安装依赖、连接本地包、维护锁文件 | 哪个应用依赖哪个包 |
| Turborepo | 调度任务、判断缓存、恢复构建产物 | 哪些任务执行，哪些任务命中缓存 |
| Vite / TypeScript | 执行具体构建 | 编译日志和 `dist/` 产物 |
| `scripts/dev-full.mjs` | 检查中间件、迁移、种子及进程启动 | 应用是否就绪、请求如何经过 A/B |

Turborepo 在现有 workspace 上工作。它读取包清单和任务配置，再调用各包原有脚本。项目可以渐进接入。[官方仓库结构说明](https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository)

本项目的第一步是统一三个现有构建入口。API 与 Worker 的生产编译、持续运行进程的统一编排，留给独立需求。

## 本项目能学到什么

- **依赖顺序**：contracts 先构建，database 与 Web 再按各自依赖执行。
- **构建缓存**：输入相同且缓存有效时，恢复已有 `dist/`，省去重复编译。
- **局部改动**：只修改 Web 源码时，观察共享包构建继续命中缓存。
- **耗时分析**：比较终端总耗时、单任务耗时和并行时间线。

这些收益属于开发与构建流程。报名请求的并发正确性仍由数据库事务与约束保证。Redis 保存 Session 和活动缓存，RabbitMQ 处理消息，Turborepo 缓存构建结果。各自的数据与失效规则不同。

## 改造边界

根 `turbo.json` 将已有三项构建交给 Turbo，根 `package.json` 提供 `build`、`build:packages`、`build:analyze` 与 `dev:web`。Prisma Client 生成作为数据库构建的前置任务，每次执行，不缓存 `node_modules` 中的生成文件。

完整启动继续使用 `pnpm dev:full`。迁移、种子、实验重置和真实集成测试保留独立入口。第一版仅使用本地缓存。

方案与验收证据见 [Turborepo 改造 spec](../../spec/2026-12-18-turborepo-adoption-spec.md)，操作与耗时实验见 [Turborepo 教学](../guide/turborepo.md)。

## 共享包的限制

`contracts` 保存响应类型、错误码、事件类型和演示常量。它不导入 NestJS、Prisma、Redis 或 Node.js 专属实现。前端不直接导入 Prisma 模型。

输入运行时验证由 API 承担。TypeScript 类型不能代替运行时验证。共享包保持当前职责。

`database` 保存 schema、迁移、种子数据入口和数据库客户端工厂。API 与 Worker 分别管理自己的连接生命周期。包内不自动建立全局网络连接。

报名业务留在 API 的报名服务中。Worker 不导入 API 的 Controller 或 NestJS 根模块。

阶段 07 的 Outbox 和阶段 08 的 Redis 锁仍未实现。
