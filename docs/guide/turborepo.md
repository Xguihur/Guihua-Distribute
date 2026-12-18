# 在报名实验室学习 Turborepo

本文面向已经能本地运行项目、还在熟悉代码的学习者。读完后，你可以解释 Turborepo 的作用，并按步骤观察构建顺序、缓存和打包耗时。

**状态：Turborepo 已接入并完成本地缓存验证（2026-12-18，Turbo 2.11.17）。** 第 1–8 节均可按当前仓库操作。实测环境为 Windows、Node 20.20.2、pnpm 9.15.9；完整证据见[改造 spec 第 8 节](../../spec/2026-12-18-turborepo-adoption-spec.md)。

## 1. 先认识你已经启动的项目

打开根 `package.json`，找到 `dev:full`。它调用 `scripts/dev-full.mjs`，负责中间件检查、迁移、种子、两个 API、网关、Worker 和页面。

再打开以下文件：

| 文件 | 要找的内容 | 能回答的问题 |
| --- | --- | --- |
| `pnpm-workspace.yaml` | `apps/*`、`packages/*` | 仓库包含哪些包 |
| `apps/web/package.json` | `build: vite build` | 前端由谁打包 |
| `packages/contracts/package.json` | `build: tsc -p tsconfig.json` | 公共契约如何生成 JS 与类型声明 |
| `packages/database/package.json` | `build`、`generate`、`migrate:deploy` | 编译、生成客户端、迁移分别做什么 |
| `apps/api/package.json`、`apps/worker/package.json` | `start`，当前没有 `build` | 为什么不能宣称五个包都能打包 |

API A 和 API B 是同一份 API 代码的两个进程。包依赖图描述代码关系，运行架构图描述进程与网络关系。

## 2. Turborepo 是什么，有什么用

Turborepo 根据任务依赖安排执行，并复用相同输入对应的构建结果。pnpm 管理包依赖，Vite 与 TypeScript 负责具体编译。[官方接入指南](https://turborepo.dev/docs/getting-started/add-to-existing-repository)

当前 `build:packages` 用串行命令构建 contracts 和 database。Web 有自己的构建入口。接入后，可以用一个命令构建这三部分，并观察哪些任务需要重跑。

本项目计划采用下图。箭头表示前置任务，框中的内容是包内脚本。

```mermaid
flowchart LR
  C[contracts#build] --> D[database#build]
  C --> W[web#build]
  G[database#generate 每次执行] --> D
```

`dependsOn: ["^build"]` 表示先构建当前包依赖的内部包。`dependsOn` 中的 `generate` 表示同包的生成任务。依赖满足后，独立任务可以并行。[官方任务配置说明](https://turborepo.dev/docs/crafting-your-repository/configuring-tasks)

| 场景 | 接入后的预期观察 | 学习价值 |
| --- | --- | --- |
| 第一次构建 | 三个构建任务未命中，执行编译 | 看清完整工作量 |
| 同样输入再次构建 | 三个构建任务命中，Prisma 生成仍执行 | 理解缓存复用与必要前置动作 |
| 只改 Web 源码 | Web 重建，共享包构建命中 | 理解局部改动的影响 |
| 改 contracts 源码 | 三个构建任务都受影响 | 理解依赖如何传播 |

项目规模较小，调度和 Prisma 生成仍有成本。实际提速比例要靠测量判断。

Turborepo 的缓存保存构建结果。Redis 的缓存保存活动查询结果。前者影响开发效率，后者影响请求链路。事务、共享 Session 和消息投递仍按原实验学习。

## 3. 现在可以做的操作

在仓库根目录运行：

```powershell
node --version
pnpm --version
pnpm run
```

核对 Node 20.11–20.x、pnpm 9.15.9，以及当前已有脚本。现在继续使用 `pnpm dev:full` 启动完整系统。

当前仓库已有根 `build`、`build:analyze`、`dev:web`、`turbo.json` 和固定版本 `turbo@2.11.17`。完整启动仍使用 `pnpm dev:full`，需要查看构建入口时运行 `pnpm run`。

## 4. 改造后怎样使用

以下入口均已写入根 `package.json` 并完成验证：

| 命令 | 作用 |
| --- | --- |
| `pnpm build` | 构建 Web、contracts、database，包含 Prisma 生成前置任务 |
| `pnpm build:packages` | 只构建两个共享包，保持原入口含义 |
| `pnpm build:analyze` | 构建并生成运行摘要与时间线 |
| `pnpm dev:web` | 只启动 Vite，前置构建 contracts |
| `pnpm dev:full` | 启动完整实验环境，继续沿用现有脚本 |

完整系统只需运行 `pnpm dev:full`。它已经启动 Vite。单独调试页面且没有其他 Vite 进程时，再使用 `pnpm dev:web`。页面访问 `/api` 仍需网关和 API。

需要只构建 Web 时，运行：

```powershell
pnpm exec turbo run build --filter=@guihua/web --cache=local:rw
```

该命令仍包含 contracts 的前置构建。过滤选择入口，任务依赖补齐前置工作。它不启动 API，也不构建 database。[官方运行任务说明](https://turborepo.dev/docs/crafting-your-repository/running-tasks)

## 5. 实验：比较冷构建与缓存命中

本节的“冷”指这个目录没有 Turbo 缓存。它不代表重新安装依赖、清空操作系统文件缓存或重启机器。

1. 核对改造已完成，依赖已安装。
2. 在仓库根目录创建本次专属缓存目录变量。
3. 运行两次构建，分别保存时间线。
4. 记录每次终端末尾的 `Tasks`、`Cached`、`Time`。

```powershell
$lessonCache = "artifacts/turbo-lesson-$(Get-Date -Format 'yyyyMMdd-HHmmss-fff')"
New-Item -ItemType Directory -Force -Path .turbo/profiles | Out-Null

# 第一次：这个专属目录没有 Turbo 缓存
pnpm exec turbo run build --cache=local:rw --cache-dir=$lessonCache --summarize --profile=.turbo/profiles/lesson-cold
# 确认退出码为 0 后，再运行第二次
pnpm exec turbo run build --cache=local:rw --cache-dir=$lessonCache --summarize --profile=.turbo/profiles/lesson-warm
```

保留同一个终端中的 `$lessonCache`。换目录会重新开始冷构建。两个时间线文件分别保留冷构建和缓存命中的结果。`artifacts/` 和 `.turbo/` 已被 Git 忽略，无需清理现有缓存。

| 次数 | 三个 `build` 的结果 | `database#generate` | 终端 `Time` |
| --- | --- | --- | --- |
| 第一次（冷缓存） | 全部未命中，执行编译 | 执行 | 1m7.669s |
| 第二次（命中缓存） | 全部命中，复用产物 | 仍执行 | 12.357s |

以上为 2026-12-18 在本机 Windows、Node 20.20.2、pnpm 9.15.9、Turbo 2.11.17 的实测结果，专属缓存目录位于 `artifacts/turbo-adoption-20261218-180359-786333700`。冷构建各任务耗时约 7.9s（contracts）、27.4s（generate）、58.7s（web）、6.3s（database）；命中时三个 `build` 恢复产物分别约 41ms、22ms、348ms，`generate` 仍约 11.4s。页面产物 `apps/web/dist/index.html` 在删除前与缓存恢复后 SHA256 一致（`09668e6aec4beaa39549391541c38406b1c47618dab4ab7044aa2c7734bda0dd`）。

日志中的 `cache hit` 表示复用结果，`cache miss` 表示执行任务。缓存可以重放旧编译日志，因此看到旧日志不等于重新编译。[官方缓存说明](https://turborepo.dev/docs/crafting-your-repository/caching)

Prisma Client 位于依赖安装目录，第一版每次生成。即使三个构建全部命中，整次运行也会包含未缓存的生成任务。先看具体任务，再看 `Cached` 总数。

## 6. 怎样查看打包时间

### 6.1 终端总耗时

查看 Turbo 末尾的 `Time`。它表示这次任务运行的总耗时，包含调度、生成、编译或缓存恢复。

如果还要测量外层 pnpm 进程耗时，运行：

```powershell
$lessonTimer = [System.Diagnostics.Stopwatch]::StartNew()
pnpm exec turbo run build --cache=local:rw --cache-dir=$lessonCache --summarize
$lessonExitCode = $LASTEXITCODE
$lessonTimer.Stop()
"外层耗时：{0:N3} 秒，退出码：{1}" -f $lessonTimer.Elapsed.TotalSeconds, $lessonExitCode
```

只有退出码为 0 的结果才记为成功构建。外层耗时还包含 pnpm 启动成本，不能与 Turbo 的 `Time` 混为同一指标。

### 6.2 每个任务的耗时

`--summarize` 在 `.turbo/runs/` 生成 JSON 摘要，其中包括任务、缓存和时间信息。`--profile` 生成时间线文件，可用 Perfetto 查看。[官方 CLI 说明](https://turborepo.dev/docs/reference/run)

完成一轮构建后，运行：

```powershell
$lessonSummaryFile = Get-ChildItem .turbo/runs -Filter *.json |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$lessonSummary = Get-Content -LiteralPath $lessonSummaryFile.FullName -Raw | ConvertFrom-Json

$lessonSummary.tasks | ForEach-Object {
  $lessonDurationMs = $null
  if ($null -ne $_.execution.startTime -and $null -ne $_.execution.endTime) {
    $lessonDurationMs = $_.execution.endTime - $_.execution.startTime
  }
  [pscustomobject]@{
    Task = $_.taskId
    Cache = $_.cache.status
    DurationMs = $lessonDurationMs
  }
} | Format-Table -AutoSize
```

以上读取片段已用 2026-12-18 的 2.11.17 真实摘要核对通过。该版本摘要中 `execution` 提供 `startTime` 与 `endTime`，没有 `duration` 字段，因此片段用结束减开始计算毫秒，并在字段缺失时保持 `$null`。字段缺失时，先打开该 JSON，不把空值当作 0 毫秒。避免在测量期间并发运行其他 Turbo 命令，以免选错摘要。

并行任务的耗时不能直接相加作为总耗时。缓存命中任务的时间也不能作为该任务重新编译的时间。

### 6.3 查看并行时间线

1. 运行 `pnpm build:analyze`（等价于带 `--summarize` 与 `--profile` 的构建）。
2. 查看 `.turbo/profiles/`（耗时实验目录）或 `.turbo/build-profile`（`build:analyze` 的默认路径）。
3. 在 [Perfetto](https://ui.perfetto.dev/) 打开生成的 Chrome Trace JSON 文件。
4. 观察 contracts 完成后，Web 与 database 的任务位置。

```powershell
Get-ChildItem .turbo/profiles | Sort-Object LastWriteTime -Descending
Get-ChildItem .turbo | Where-Object Name -like 'build-profile*'
```

2.11.17 的实际输出为无扩展名的 Chrome Trace JSON（例如 `.turbo/profiles/adoption-cold`）以及同名 `.md` CPU 报告（例如 `adoption-cold.md`）；`build:analyze` 同样会生成 `.turbo/build-profile` 时间线与 `.turbo/build-profile.md`。文件名与扩展名以锁定版本的实际输出为准。优先查看冷构建时间线，缓存恢复时间线只能反映复用成本。

本次实测的冷构建时间线 `adoption-cold` 约 68s，CPU 报告显示大部分时间在等待子进程输出；缓存命中时间线 `adoption-warm` 约 12.6s。

### 6.4 保持比较条件一致

记录提交号、工作区改动、Node / pnpm / Turbo 版本、缓存目录、缓存状态和命令。对比同一机器、同一源码和同一环境的结果。

节省时间 = 冷构建耗时 − 缓存命中耗时。提速倍数 = 冷构建耗时 ÷ 缓存命中耗时。只解释本次测量，不外推到所有机器。

如果要比较接入前后的调度开销，先确认两边包含相同工作。原来的 `build:packages` 没有 Web 构建，不能直接拿它与新的全构建比较。

## 7. 实验：局部改动和缓存失效

先保留第 5 节的缓存目录。在自己的可恢复工作区修改文件，完成观察后恢复本次实验改动。

| 动作 | 再运行的入口 | 预期观察 |
| --- | --- | --- |
| 只改 `apps/web/src/api.ts`，例如加入说明注释 | 第 5 节构建命令，profile 改名为 `lesson-web` | Web 构建未命中，两个共享包构建命中 |
| 改 `packages/contracts/src/http.ts` | 先用下面的 dry-run | 三个构建的任务哈希改变 |
| 改根 `tsconfig.base.json` | 先用 dry-run | 三个构建的任务哈希改变 |
| 改根 `.env` | 先用 dry-run | Web 哈希改变，因为 Vite 配置读取该文件 |

```powershell
pnpm exec turbo run build --cache=local:rw --cache-dir=$lessonCache --dry=json
```

dry-run 展示任务、依赖和哈希，不执行编译。比较改动前后的同一任务哈希，理解影响范围。它无法证明真实编译成功。

2026-12-18 实测：给 `apps/web/src/api.ts` 追加注释后，Web 构建未命中、contracts 与 database 构建命中、`generate` 仍执行；给 `packages/contracts/src/http.ts` 追加注释或给根 `tsconfig.base.json` 追加空白都会改变三个 `build` 的任务哈希；把 `VITE_TURBO_LESSON` 从 `one` 改为 `two` 只改变 Web 哈希。dry-run 的 Web 解析输入中可见 `../../.env`，确认根 `.env` 已参与 Web 哈希。实验改动已全部按原始字节恢复。

`inputs` 控制参与任务哈希的文件，`outputs` 控制恢复哪些构建产物。根 TypeScript 配置纳入全局依赖，Web 的环境文件单独纳入 Web 输入。[官方配置参考](https://turborepo.dev/docs/reference/configuration)

Turbo 不自动加载 `.env`。本项目继续由 Vite 配置和已有环境加载脚本读取文件。影响构建的环境变量通过 `env` 纳入哈希，`passThroughEnv` 只透传值。[官方环境变量说明](https://turborepo.dev/docs/crafting-your-repository/using-environment-variables)

## 8. 常见疑问

**为什么第二次没有全部命中？**

先区分 Prisma 生成与三个构建任务。生成任务按方案每次执行。如果构建也未命中，再比较源码、环境变量、锁文件、命令参数和缓存目录。

**为什么只过滤 API 没有打包任务？**

API 和 Worker 当前没有 `build`。第一版保留这个事实。以后要学习后端生产构建，再增加独立编译配置和运行验证。Turbo 2.11.17 的 dry-run JSON 会把缺少该脚本的包列成 `<NONEXISTENT>` 条目，真实运行会跳过它们；全构建实际只执行三个 `build` 与一个 `generate`。

**可以缓存数据库迁移和集成测试吗？**

第一版保持这些独立入口。迁移、种子和重置会改变外部数据，真实集成测试依赖组件状态。这些操作不能靠构建缓存命中证明已执行。

**Turborepo 能替换 `dev:full` 吗？**

完整启动包含中间件检查、就绪等待和两份 API 的环境配置。第一版继续由现有脚本负责。Turbo 的开发任务只覆盖单独的 Vite。

**下一步读什么代码？**

先从根脚本读到 `turbo.json`，再读三个包的 `build`。能解释任务图后，回到 `scripts/dev-full.mjs` 和 API 的报名服务，继续学习请求与事务链路。
