# 验证策略

本文面向后续实施者，定义各阶段的验证范围与停止条件。阶段 01–06 已实施：六个文件、32 个用例与两条人工链路均已执行，记录见[交付 spec 第 10 节](../../spec/2026-12-11-stages-01-to-06-delivery-spec.md#10-实施结果2026-12-11)。

## 证据选择

数据库事务、并发更新、持久化、Session 共享和消息重投递使用真实组件验证。不用内存数据库或 mock 替代这些行为。

前端首关使用一条人工页面链路。后续只验证新增展示和受影响交互。并发实验由接口测试完成，不依赖浏览器同时点击。

纯函数只有出现独立规则时再补单元测试。不为复述实现建立测试。

## 拟新增的定向入口

| 阶段 | 文件，当前不存在 | 名称过滤 | 环境 |
| --- | --- | --- | --- |
| 01 | `apps/api/test/integration/01-registration.integration-spec.ts` | `^S01-` | API、PostgreSQL（已实施，8 例） |
| 02 | `apps/api/test/integration/02-concurrency.integration-spec.ts` | `^S02-` | API、PostgreSQL（已实施，5 例） |
| 03 | `apps/api/test/integration/03-instances.integration-spec.ts` | `^S03-` | 两个 API、内存模式实例、Nginx、PostgreSQL（已实施，3 例） |
| 04 | `apps/api/test/integration/04-session.integration-spec.ts` | `^S04-` | 上述组件、Redis 与专属故障 Redis（已实施，5 例） |
| 05 | `apps/api/test/integration/05-cache.integration-spec.ts` | `^S05-` | 上述组件（已实施，5 例） |
| 06 | `apps/worker/test/integration/06-notifications.integration-spec.ts` | `^S06-` | API、Worker、PostgreSQL、Redis、RabbitMQ（已实施，6 例） |
| 07 | `apps/worker/test/integration/07-outbox.integration-spec.ts` | `^S07-` | 阶段 06 环境 |
| 08 | `apps/worker/test/integration/08-lock.integration-spec.ts` | `^S08-` | 阶段 07 环境、两个 Worker |

测试名以用例编号开头，例如 `S02-C01`。每关在对应文档中给出具体输入和结果。

## 计划执行方式

实施时为 API 和 Worker 建立 `test:integration` 脚本。命令从仓库根目录运行，包管理器切换到对应包目录。

实际入口：

```powershell
pnpm --filter @guihua/api test:integration --runInBand --runTestsByPath test/integration/01-registration.integration-spec.ts test/integration/02-concurrency.integration-spec.ts test/integration/03-instances.integration-spec.ts test/integration/04-session.integration-spec.ts test/integration/05-cache.integration-spec.ts --testNamePattern '^S0[1-5]-'

pnpm --filter @guihua/worker test:integration --runTestsByPath test/integration/06-notifications.integration-spec.ts --testNamePattern '^S06-'
```

参数通过 pnpm 透传到 Jest。测试进程自行启动固定测试端口上的 API 与 Nginx，结束后停止；上一次被强制退出时遗留的进程由测试端口清理逻辑回收。

同一关的相关用例合并到一个测试进程。不得去掉名称过滤或扩大到整个目录来绕过白名单。

## 验证分类

| 分类 | 执行约定 |
| --- | --- |
| 当关必跑 | 对应阶段表中所有编号用例，以及明确列出的人工链路 |
| 条件触发 | 只运行阶段文档中满足条件的补充用例 |
| 发布前检查 | 实际部署前集中安排构建、启动和主线演示，具体入口按届时脚本核对 |
| 当关不要求 | 无关阶段用例、全仓库回归、全项目类型检查、性能容量结论 |

发布前检查不能替代当关的事务、并发和持久化证据。本次设计交付不涉及应用发布。

## 数据与故障

每个场景使用独立活动或重置后的实验数据。用户种子明确区分单用户与 100 用户场景。测试前后回读数据库，核对报名数、剩余名额和通知数。

并发实验使用请求启动屏障。复现竞态时，可以在测试进程内协调关键操作。不能依赖随机 sleep 碰巧触发错误。

故障点仅在测试环境启用。事务故障、提交后响应丢失和消息确认窗口均需要实际结果回读。

数据库重置只允许专属实验数据库。脚本先验证数据库名称与实验标识，不操作其他环境。

## 成本与停止条件

目前没有运行环境，准备和测试耗时未知。实施时复用已有服务，记录实际耗时，不为估时额外启动全套组件。

只运行当关必跑和已触发的限定用例。最终相关版本已经通过的结果可以复用。仅在修改或失败影响这些结果时重跑。

单项准备或启动超过三分钟时，定位一次卡点。环境条件未变化时不原样重试。关键环境缺失时记录受阻，不用其他测试替代。

当关必跑和已触发用例通过，且没有当关未解决风险时，停止验证并记录结果。已知教学限制必须写入检查点说明。

白名单之外发现具体风险时，先定位影响。补充证据需要说明触发事实、目标用例、成本和范围，不能自动扩大全模块回归。

## 类型检查与基线

全项目、全仓库类型检查默认不执行。限制包括 `type-check`、`tsc --noEmit`、`vue-tsc` 和隐含调用这些检查的脚本。执行前先读取脚本。

用户明确要求或项目另有强制约定时，记录来源。其他例外必须同时满足：存在破坏性的共享类型或编译契约变更，已有证据不足，已记录检查范围与单次上限。

例外检查默认最多 180 秒，覆盖包装脚本和全部子进程。超时标记未完成，不重启、不清缓存、不换命令继续。

基线版本、环境或指纹失配时，停止类型检查扩展。出现未匹配诊断时，只读定位归因。不自动切分支、创建 worktree 或双跑旧版本，也不放宽基线。

没有有效当前报告时标记未执行，不能宣称没有新增类型错误。行为测试和构建通过也不代表类型检查通过。

## 记录格式

每次记录用例编号、提交、环境、实际结果和必要的失败摘要。结果使用通过、失败、未执行或受阻。性能数字必须注明实际条件。

100 个并发请求只用于验证当前业务约束，不构成吞吐量或生产容量结论。
