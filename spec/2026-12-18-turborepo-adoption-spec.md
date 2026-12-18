---
title: Turborepo 接入与构建教学
date: 2026-12-18
project: Guihua-Distribute
status: 已实施并验证
tags:
  - spec
  - turborepo
---

# Turborepo 接入与构建教学 spec

本文说明如何将 Turborepo 增量接入现有项目，方案包含构建缓存与耗时实验。读者无需先完成 Outbox 或 Redis 锁阶段。

**实施状态（2026-12-18）：已安装 Turbo 2.11.17、写入任务配置并完成 B1–B4 验证。** 实际命令、命中状态、耗时与产物摘要见第 8 节；实施提交与工作区记录见第 7 节。

## 1. 问题、需求与当前事实

用户已成功运行项目并完成基础操作，希望加入 Turborepo，同时理解它在项目中的用途、使用方法和打包时间。

| 需求 | 目标 | 当前代码依据 | 本次设计 |
| --- | --- | --- | --- |
| R1 | 解释 Turborepo 的作用 | 已有 pnpm workspace，包含五个包 | README 介绍、Monorepo 定位与独立教学 |
| R2 | 项目采用 Turborepo | 根 `build:packages` 串行构建两个共享包 | 接管三个现有构建，统一根入口 |
| R3 | 学会日常使用 | Web 有 `build` / `dev`，API / Worker 只有 `start` | 全构建、共享包构建、Web 过滤、单独 Vite |
| R4 | 查看打包耗时 | 尚无 Turbo 摘要与时间线 | 冷构建、命中缓存、局部改动、summary / profile |
| R5 | 保持已有分布式实验 | `dev-full.mjs` 管理真实组件与双 API | 保留启动、迁移、种子和实验入口 |

核查基于 `a79361b`。该提交保存了用户原有的 Redis 重连修改，不属于本 spec 的实现。当前 Node 20.20.2、pnpm 9.15.9 已只读核对。

### 已核实的工程事实

- `pnpm-workspace.yaml` 已包含 `apps/*`、`packages/*`，无需重建仓库。
- Web、contracts、database 已有构建，产物均为各自的 `dist/`。
- database 实际依赖 contracts，Web 也依赖 contracts。
- API 和 Worker 没有 `build`，通过 `ts-node/register/transpile-only` 启动。
- API 和 Worker 的现有 tsconfig 包含 `src` 和 `test`，不能直接冒充生产构建配置。
- Web 的 Vite 配置通过别名读取 contracts 源码，并读取根 `.env` 的 `WEB_PORT`。
- Prisma 使用默认 `prisma-client-js` 输出，生成文件在依赖目录。`database/dist` 不包含它们。
- `scripts/with-env.mjs` 已提供根 `.env` 加载，环境变量优先于文件值。
- `.gitignore` 已忽略 `.turbo/`、`dist/`、`artifacts/`、环境文件和报告。

## 2. 范围与设计选择

第一版只接管三个现有构建，不新增后端生产构建，不改变 Web 的 contracts 源码别名。

| 范围 | 文件或调用方 |
| --- | --- |
| 实施时修改 | 根 `package.json`、`pnpm-lock.yaml`、新增 `turbo.json`，以及 `packages/database/package.json` 的 `generate` |
| 文档维护 | README、Monorepo、架构决策、路线索引、运行指南、本 spec、`docs/guide/turborepo.md` |
| 可能受影响 | `build:packages` 使用者、Prisma 生成入口、Web 单独开发入口 |
| 必验范围 | 三个构建与一个生成任务的图、产物恢复、缓存失效、入口兼容、耗时证据 |

保留完整启动、数据库迁移、种子、数据重置、业务源码和现有集成测试入口。迁移、种子、重置与集成测试均不注册为 Turbo 任务。

第一版只启用本地缓存，不要求 Vercel 账号或远程缓存。暂不引入 Docker 裁剪、部署流水线、Nx、依赖升级或新的测试框架。

API A/B 继续是同一包的两个进程，不新增两个 workspace。分布式主线仍保持阶段 01–06 以及已记录的教学边界。

## 3. 契约与验收

| 契约 | 关联需求 | 输入或动作 | 可观察结果 | 验收 |
| --- | --- | --- | --- | --- |
| C1 | R2 / R3 | 根运行 `pnpm build` | 三个已有构建被纳入任务图，contracts 是 Web / database 的前置任务，API / Worker 无构建任务 | A1 |
| C2 | R2 | 输入不变，重复构建 | 三个 `build` 命中本地缓存，恢复声明的产物 | A2 |
| C3 | R2 | database 构建进入任务图 | 同包 `generate` 每次执行，成功后才能运行或恢复 database 构建，不缓存生成的依赖目录 | A3 |
| C4 | R2 / R4 | 修改 Web、contracts、共享配置或构建环境输入 | 失效范围符合第 5 节，未变化的独立任务可复用 | A4 |
| C5 | R3 / R5 | 运行原有入口 | `build:packages` 仍只构建共享包，`dev:full` 保持原脚本和双实例职责 | A5 |
| C6 | R4 | 执行分析命令 | 终端有总耗时，生成摘要与可打开的时间线，记录真实版本和结果 | A6 |
| C7 | R1 / R3 | 从 README 进入教学 | 读者能区分已实现与待实施，并找到作用、命令、实验和故障排查 | A7 |

本次没有 HTTP 接口、数据库 schema、业务权限或消息契约变更。

## 4. 实施方案

### 4.1 固定依赖

2026-12-18 只读查询 npm registry 的 `turbo/latest` 得到 `2.11.17`，并在本机安装验证通过。[查询来源](https://registry.npmjs.org/turbo/latest)

从仓库根目录执行了以下命令，使用精确版本并更新锁文件：

```powershell
pnpm add -Dw -E turbo@2.11.17
pnpm exec turbo --version
# 输出：2.11.17
```

保留现有 `packageManager` 和 Node / pnpm 约束。若该候选无法在既有环境运行，停止依赖变更，记录原因并修订候选，不自动升级 Node、pnpm 或业务依赖。

### 4.2 根脚本

只在根脚本调用 `turbo`，子包继续使用 Vite / tsc，避免递归调度。

以下内容已写入根 `package.json`，保留其他现有脚本：

```json
{
  "scripts": {
    "build": "turbo run build --cache=local:rw",
    "build:packages": "turbo run build --filter=@guihua/contracts --filter=@guihua/database --cache=local:rw",
    "build:analyze": "turbo run build --cache=local:rw --summarize --profile=.turbo/build-profile",
    "dev:web": "turbo run dev --filter=@guihua/web --cache=local:rw"
  }
}
```

`build:analyze` 的实际文件后缀以安装版本的输出为准。结果保持在已忽略的 `.turbo/` 中。保留 `dev:full` 和所有数据库、实验、测试脚本的现有命令。

### 4.3 任务配置

新增根 `turbo.json`，以下为完整实际配置。采用 Turbo 2 的 `tasks`，不使用旧版 `pipeline`。

```json
{
  "$schema": "https://turborepo.dev/schema.json",
  "globalDependencies": ["tsconfig.base.json"],
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "inputs": ["$TURBO_DEFAULT$"],
      "outputs": ["dist/**"],
      "env": ["NODE_ENV"]
    },
    "@guihua/database#build": {
      "dependsOn": ["^build", "generate"],
      "inputs": ["$TURBO_DEFAULT$"],
      "outputs": ["dist/**"],
      "env": ["NODE_ENV"]
    },
    "@guihua/web#build": {
      "dependsOn": ["^build"],
      "inputs": ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env"],
      "outputs": ["dist/**"],
      "env": ["NODE_ENV", "VITE_*"]
    },
    "generate": {
      "cache": false,
      "inputs": ["$TURBO_DEFAULT$", "$TURBO_ROOT$/scripts/with-env.mjs"],
      "passThroughEnv": ["DATABASE_URL"]
    },
    "dev": {
      "dependsOn": ["^build"],
      "cache": false,
      "persistent": true,
      "passThroughEnv": ["WEB_PORT"]
    }
  }
}
```

`^build` 沿包依赖寻找前置任务，`generate` 指当前包任务。输出路径相对各包，因此同一个 `dist/**` 分别覆盖三个包的产物。[官方任务配置](https://turborepo.dev/docs/crafting-your-repository/configuring-tasks)

`$TURBO_DEFAULT$` 保留默认输入规则。根 TypeScript 配置作为全局依赖。Web 明确纳入自身环境文件和当前 Vite 配置读取的根 `.env`。[官方配置参考](https://turborepo.dev/docs/reference/configuration)

保持默认 strict 环境模式。`NODE_ENV`、`VITE_*` 的变化参与相应构建哈希。数据库连接值只供不可缓存的生成过程透传，不能作为“生成结果来自数据库”的假设。[官方环境变量说明](https://turborepo.dev/docs/crafting-your-repository/using-environment-variables)

### 4.4 Prisma Client 生成

将 `packages/database/package.json` 的 `generate` 改为：

```json
{
  "scripts": {
    "generate": "node ../../scripts/with-env.mjs prisma generate"
  }
}
```

复用既有环境加载器，不添加第二套环境加载逻辑。`generate` 读取 schema 并生成客户端，不运行迁移、种子或数据库查询。

`database#build` 依赖本包 `generate`。生成失败时构建返回非零，不能把旧 `dist` 当作本次成功。即使 database 构建命中缓存，生成任务也仍执行。

第一版不缓存 `node_modules/.prisma` 或整个 `node_modules`。本地缓存与当前工具链配套使用。后续若迁移生成路径或共享远程缓存，需要重新设计生成任务和跨平台约束。

### 4.5 兼容与任务边界

- `pnpm build` 只代表三个现有构建完成，不代表 API / Worker 已生产打包。
- `pnpm build:packages` 保持原有范围，并补齐 Prisma 生成前置条件。
- `pnpm dev:web` 启动单独 Vite，不能与 `dev:full` 中的 Vite 占用相同端口。
- 有限构建任务不得依赖常驻进程。`dev` 使用 `persistent: true`、`cache: false`。
- 集成测试保留 pnpm + Jest 白名单，不能改成 `turbo run test:integration` 并发执行。
- 不用 Turbo 缓存命中代替迁移、真实故障实验或数据约束证据。

## 5. 预期任务图与失效规则

```mermaid
flowchart LR
  C[contracts#build] --> W[web#build]
  C --> D[database#build]
  G[database#generate cache false] --> D
```

`pnpm build` 预期包含三个构建和一个生成任务。Web 与 database 满足依赖后可以并行。API / Worker 的包可被发现，但不会凭空产生构建任务。

| 改动或条件 | 预期构建影响 |
| --- | --- |
| 输入与工具链不变 | 三个 build 命中，generate 每次执行 |
| 仅 Web 源码变化 | Web 未命中，contracts / database 构建命中 |
| contracts 源码变化 | contracts 及其两个构建下游失效 |
| database schema 或源码变化 | database 构建失效，Web / contracts 构建不因此失效 |
| 根 `tsconfig.base.json` 变化 | 三个构建失效 |
| 根 `.env` 文件变化 | Web 构建至少失效，其他任务视实际输入变化判断 |
| Shell 的 `VITE_*` 变化 | Web 构建失效，两个共享包构建哈希不变 |
| 相关依赖或锁文件变化 | 按 Turbo 解析的依赖影响计算，不承诺固定失效数量 |

第一版保留默认包输入。修改包内 README 也可能使该包任务失效，暂不为极小优化缩窄输入。

## 6. 验证计划与白名单

### 6.1 文档交付检查

规划阶段执行了 D1：检查七份文档的相对链接、JSON 代码块、状态与入口说明、空白字符，并静态解析 PowerShell 片段；当时未执行构建、安装、服务启动和业务测试。实施完成后再次检查文档链接、状态同步与实际命令片段。

### 6.2 后续实施必跑项

实施工作目录均为仓库根目录。以下验证项已在实施后全部执行，结果见第 8 节。复用既有依赖与本地环境，实际耗时约 25 分钟。

本次限定为四组工程验证 B1–B4，无新增 Jest 文件。B3 的临时改动只涉及列出的输入文件，并逐项恢复。原有 32 例业务证据不自动转为本次必跑。

| 分类 / 编号 | 具体动作与预期结果 | 验收 | 入口、环境与成本 |
| --- | --- | --- | --- |
| 必跑 B1：任务与边界 | 核对版本，dry-run 全构建、共享包构建与 Web 构建。全构建只有三个 build 和一个 generate；过滤结果符合图。核对未注册迁移、种子、重置和集成测试，dev 为常驻且不可缓存 | A1 / A3 / A5 | 三条 dry-run，第 6.3 节；无需中间件，耗时未知 |
| 必跑 B2：冷构建与恢复 | 使用全新专属缓存目录构建一次，三个 build 未命中。记录 Web `dist/index.html` 的 SHA256，删除这一个生成文件。第二次构建时三个 build 命中，文件恢复且 SHA256 一致，两次 generate 都执行 | A2 / A3 / A6 | 两次使用相同任务与缓存设置，分别保存 summary / profile；依赖已安装，Prisma 引擎可用，无需启动数据库 |
| 必跑 B3a：局部重建 | B2 后仅给 `apps/web/src/api.ts` 追加说明注释，真实构建一次。Web 未命中，两个共享包 build 命中，generate 仍执行。恢复原始字节 | A4 | 第三次构建沿用 B2 缓存目录；不修改业务逻辑，耗时未知 |
| 必跑 B3b：共享与环境输入 | 保存 dry-run 基线。分别给 `packages/contracts/src/http.ts` 追加注释、给 `tsconfig.base.json` 追加空白、将 shell `VITE_TURBO_LESSON` 从 `one` 改成 `two`。每项单独比较任务哈希并恢复。前两项改变三个 build 哈希，最后一项只改变 Web build 哈希。核对 Web 的根 `.env` 文件已列入解析输入，不输出内容 | A4 | 只运行 dry-run，不编译；临时文件逐项恢复，环境变量也恢复原值；耗时未知 |
| 必跑 B4：入口与教学证据 | 运行一次 `pnpm build:packages`，只覆盖共享包构建与生成。核对 `dev:full` 命令和脚本无差异。打开 B2 的摘要与时间线，按教学步骤读取总耗时、任务耗时与命中状态。核对七份文档链接和最终状态 | A5 / A6 / A7 | 优先复用 B2 分析证据，不另跑全构建；仅需本地文件，耗时未知 |
| 条件 X1：运行链路变更 | 只有实际修改 `dev-full.mjs`、应用启动或运行环境加载行为时触发。串行运行 `S03-C01` 和 `S06-C01`，验证 A/B 网关标识及真实通知消费。若范围扩展，先修订方案 | A5 | 限两个现有文件、各一个具名用例，第 6.3 节；真实 PostgreSQL / Redis / RabbitMQ / Nginx，耗时未知 |
| 发布前检查 | 真正发布工程改造前，复用可用环境完成一次 `dev:full` 启动和演示登录、报名、通知查询，记录观察。缺环境时保留待验证，不宣称运行发布验收完成 | A5 | 不为文档交付启动服务，不重跑故障矩阵 |
| 本次不要求 | API / Worker 生产构建、全仓库回归、全项目类型检查、容量压测、远程缓存、部署 | 无 | 不执行，不为估时试跑 |

B2 的首次构建可以同时证明前置生成任务可用，但不为此清空依赖目录。对恢复只删除一个已核对路径的生成文件，不递归删除任何目录。

临时输入修改前保存文件原始字节。使用 `finally` 恢复本次实验改动，禁止用 `git checkout` 覆盖其他工作区改动。出现并发编辑时停止该项，不覆盖用户内容。

### 6.3 命令白名单

以下命令为实施白名单；实际执行记录见第 8 节。

```powershell
# B1：dry-run 不执行任务
pnpm exec turbo run build --cache=local:rw --dry=json
pnpm exec turbo run build --filter=@guihua/contracts --filter=@guihua/database --cache=local:rw --dry=json
pnpm exec turbo run build --filter=@guihua/web --cache=local:rw --dry=json

# B2 / B3：三次真实构建，共享缓存目录，分别保留时间线
$specCache = "artifacts/turbo-adoption-$(Get-Date -Format 'yyyyMMdd-HHmmss-fff')"
New-Item -ItemType Directory -Force -Path .turbo/profiles | Out-Null

# B2 第一次：冷构建
pnpm exec turbo run build --cache=local:rw --cache-dir=$specCache --summarize --profile=.turbo/profiles/adoption-cold
# B2 第二次：先按用例表记录并删除单个生成文件，再运行
pnpm exec turbo run build --cache=local:rw --cache-dir=$specCache --summarize --profile=.turbo/profiles/adoption-warm
# B3a：仅追加 Web 注释后运行，完成后恢复源码
pnpm exec turbo run build --cache=local:rw --cache-dir=$specCache --summarize --profile=.turbo/profiles/adoption-web

# B4：兼容入口，仅执行一次
pnpm build:packages
```

B3b 沿用 B1 的全构建 dry-run，每次只改一个输入。保存基线和结果到已忽略的 `artifacts/`，避免在控制台打印环境文件内容。

只有触发 X1 时才执行以下串行命令，不得去掉文件与名称过滤：

```powershell
pnpm --filter @guihua/api test:integration --runInBand --runTestsByPath test/integration/03-instances.integration-spec.ts --testNamePattern '^S03-C01 '
pnpm --filter @guihua/worker test:integration --runInBand --runTestsByPath test/integration/06-notifications.integration-spec.ts --testNamePattern '^S06-C01 '
```

X1 只操作 `guihua_test` 和 `guihua-test.*`，不得改为 SQLite 或 mock，不增加其他阶段故障用例。

### 6.4 类型检查、基线和停止条件

规划阶段不运行任何构建。实施时 B2 / B3 / B4 允许执行 contracts 与 database 原有 `tsc` 编译，以及 Web 的 `vite build`。它们用于验证本次构建接入。Web 构建没有自动执行 `vue-tsc`。

全项目、全仓库类型检查默认关闭，包括 `type-check`、`tsc --noEmit`、`vue-tsc` 及隐含调用它们的脚本。不得因新增根构建入口而追加 API / Worker 检查。

例外必须同时满足以下条件：

- 存在破坏性共享类型或广泛编译不兼容证据。
- 现有证据无法覆盖必要的静态契约。
- 已记录检查范围与时间上限。

默认只允许当前版本一次、最多 180 秒，覆盖全部子进程。超时记录未完成，不重启或换命令续跑。

没有当前有效类型报告时记录未执行。基线版本、环境、指纹失配或诊断未匹配时，停止类型检查扩展，只读核查已有日志。不得切分支、检出旧版本、创建 worktree 对照重跑或自动放宽基线。

任务失败时先保留日志，确定工具链、配置或输入问题。未改变相关条件时不原样重试。编译错误归因不足时记为未确定，不凭文件是否在修改范围内判定历史问题。

单项安装、引擎准备或任务启动超过三分钟时，定位一次卡点并说明剩余证据。超预算不省略关键缓存与恢复证据，也不扩大到整套业务测试。

只因相关新改动或定向失败重跑受影响项。白名单外风险先只读定位，未约定的独立回归记为后续工作。所有必跑和已触发项通过后停止验证，不为最终确认重复全构建。

## 7. 证据与交接状态

| 项目 | 当前证据 | 状态 |
| --- | --- | --- |
| 仓库与版本 | 基线 `a79361b`；工作区含本次接入与先前文档改动；Node 20.20.2、pnpm 9.15.9、Turbo 2.11.17（`pnpm exec turbo --version` 输出 `2.11.17`） | 已核查 |
| Turbo 版本 | 根 `package.json` 的 `devDependencies.turbo` 固定 `2.11.17`，`pnpm-lock.yaml` 已更新 | 通过 |
| 文档 D1 | 2026-12-18 实施前：七份文档、41 个相对链接、三个 JSON 代码块、10 个 PowerShell 代码块通过检查；实施后再次检查更新后的链接、JSON 代码块与空白字符通过 | 通过 |
| 配置与根脚本 | `turbo.json`、根 `package.json` 四个脚本、`packages/database/package.json` 的 `generate` 已写入 | 已实施 |
| B1–B4 | 2026-12-18 在本机真实依赖与 Prisma 引擎上全部通过，命令、耗时、命中状态和摘要见第 8 节 | 通过 |
| X1 | 未修改 `dev-full.mjs`、应用启动或运行环境加载行为 | 未触发 |
| 发布前检查 | 本次未改运行链路，未启动 `dev:full`；发布前按 6.2 执行 | 未执行 |
| 实施提交 | `main` 上本次 Turborepo 接入提交（中文提交说明，已推送 `origin`） | 已记录 |

完成条件：A1–A7 的工程与文档证据齐备。教学读取脚本已核对真实 summary。所有临时修改已恢复，README 与本 spec 状态同步。

若只完成配置而环境阻塞构建，记录“已实施，关键验证待完成”。文档完成、dry-run 成功与缓存日志都不能单独证明完整验收。

## 8. 实施结果（2026-12-18）

### 8.1 环境、文件与基线

- 工作区：`main`，基线 `a79361b`，包含既有未提交的 Turborepo 教学与文档改动。
- 环境：Windows 10.0.26200 x64，Node v20.20.2，pnpm 9.15.9，Turbo 2.11.17。
- 变更文件：根 `package.json`、`pnpm-lock.yaml`、新增 `turbo.json`、`packages/database/package.json`；文档与教学文件同步更新。
- 专属缓存目录：`artifacts/turbo-adoption-20261218-180359-786333700`（已忽略）。
- 过程证据：`artifacts/turbo-adoption-evidence/` 保存冷/暖/局部构建日志、summary JSON、profile 原始请求；`.turbo/runs/` 与 `.turbo/profiles/` 保存运行时摘要和时间线（均已忽略）。

### 8.2 B1：任务图与边界

- 三条 dry-run 退出码均为 0。全构建 dry-run 覆盖 5 个包，任务记录包含 3 个 `build`、1 个 `generate`，以及 `@guihua/api#build`、`@guihua/worker#build` 两个 `<NONEXISTENT>` 条目；真实全构建只执行 4 个任务（3 个 `build` 与 1 个 `generate`），API / Worker 被跳过。
- `--filter=@guihua/contracts --filter=@guihua/database` dry-run：`@guihua/contracts#build`、`@guihua/database#generate`、`@guihua/database#build`。
- `--filter=@guihua/web` dry-run：`@guihua/contracts#build`、`@guihua/web#build`。
- `turbo.json` 仅注册 `build`、`@guihua/database#build`、`@guihua/web#build`、`generate`、`dev`；迁移、种子、重置与集成测试未注册。
- `dev` dry-run：`@guihua/web#dev` 为 `persistent: true`、`cache: false`，依赖 `@guihua/contracts#build`。

### 8.3 B2 / B3a：冷构建、缓存恢复与局部重建

| 运行 | 命令（均沿用专属缓存目录） | 任务结果 | 终端 Time |
| --- | --- | --- | --- |
| B2 冷构建 | `pnpm exec turbo run build --cache=local:rw --cache-dir=$specCache --summarize --profile=.turbo/profiles/adoption-cold` | 4 successful / 0 cached；三个 build 均 miss，generate 执行 | 1m7.669s |
| B2 暖构建 | 同上，先删除 `apps/web/dist/index.html` | 4 successful / 3 cached；三个 build 全部 hit，generate 仍执行 | 12.357s |
| B3a 局部重建 | 给 `apps/web/src/api.ts` 追加注释后同上 | 4 successful / 2 cached；web miss，contracts 与 database build hit，generate 执行 | 51.617s |

- 冷构建任务耗时：contracts 7918ms，database generate 27413ms，web 58710ms，database build 6265ms。
- 暖构建任务耗时：contracts 41ms（HIT），database 22ms（HIT），web 348ms（HIT），generate 11382ms（MISS）。暖构建 `generate` 缓存状态为 `MISS`，日志为 `cache bypass, force executing`。
- 删除前与恢复后 `apps/web/dist/index.html` 的 SHA256 均为 `09668e6aec4beaa39549391541c38406b1c47618dab4ab7044aa2c7734bda0dd`。
- B3a 中 `apps/web/src/api.ts` 原始字节已通过 `cmp` 恢复一致。

### 8.4 B3b：输入哈希与失效范围

基线（`VITE_TURBO_LESSON=one`）与单项临时改动后的 task hash：

| 输入改动 | `@guihua/contracts#build` | `@guihua/database#build` | `@guihua/web#build` |
| --- | --- | --- | --- |
| 基线 | `5c93840cd6940c96` | `83f0615695781012` | `b4249a185a97bfc4` |
| `VITE_TURBO_LESSON=two` | 不变 | 不变 | `d444eb5b2d16286a` |
| `packages/contracts/src/http.ts` 追加注释 | `25d479af46986dc5` | `ffac3a95adaf8f8a` | `47d4a70b89d06302` |
| 根 `tsconfig.base.json` 追加空白 | `79e22ee6af75d3ec` | `2a5e4d520b6c7bcc` | `8e75a50e2d7eaa66` |

- Web dry-run 的 `inputs` 包含 `../../.env`，确认根 `.env` 进入 Web 哈希。
- 三种临时改动均已按原始字节恢复（`cmp` 通过），环境变量仅在对应命令中临时设置。
- 补充核对：`@guihua/api` 与 `@guihua/worker` 无 `build` 脚本；`generate` 的 `passThroughEnv` 为 `DATABASE_URL`，`cache: false`。

### 8.5 B4：入口兼容与教学证据

- `pnpm build:packages` 退出码 0：覆盖 `@guihua/contracts#build`、`@guihua/database#generate`、`@guihua/database#build`，3 successful，Time 18.97s；由于使用默认缓存目录（未复用 B2 的专属缓存目录），此次三个任务均为 miss。
- `dev:full` 根脚本保持 `node scripts/dev-full.mjs`；`git diff -- scripts/dev-full.mjs` 为空，启动、迁移、种子、重置与测试脚本未改。
- 教学第 6.2 节 PowerShell 摘要读取片段已对 `.turbo/runs/` 暖构建真实 summary 执行：输出 `@guihua/contracts#build HIT 41`、`@guihua/database#build HIT 22`、`@guihua/database#generate MISS 11382`、`@guihua/web#build HIT 348`（时间列为毫秒）。该版本 summary 使用 `execution.startTime` / `execution.endTime`，无 `duration` 字段。
- 时间线文件：`.turbo/profiles/adoption-cold`（231169 bytes，Chrome Trace JSON 数组）与 `adoption-cold.md`（4425 bytes CPU 报告）；暖构建同名 `adoption-warm` / `adoption-warm.md` 及局部构建 `adoption-web` / `adoption-web.md` 均已生成。`build:analyze` 使用相同 `--summarize --profile=.turbo/build-profile` 参数，按该版本命名规则预期生成 `.turbo/build-profile` 与 `.turbo/build-profile.md`；本轮按 B4 复用 B2 证据，未另跑全构建。
- 文档检查：七份文档（README、Monorepo、架构决策、路线索引、运行指南、教学文档、本 spec）相对链接、JSON 代码块、状态说明与空白字符检查通过；文档已区分已实现与仍为计划的阶段 07/08、Redis 锁。

### 8.6 未执行项与边界

- X1 未触发：未修改启动脚本或运行环境加载行为。
- 未启动 `dev:full`，未运行集成测试、全项目类型检查、API / Worker 生产构建或远程缓存；原 32 例业务证据不转用于本次。
- 构建时间均为本机单次实测，不外推到其他机器或作为稳定基准。
