# 协作约定

本文件供后续在仓库中工作的开发者和代理阅读。

- 阶段 01–06 已合并交付并验证，阶段 07/08 未实现。业务只保持一场活动的报名。
- 先读 `README.md`、[交付 spec](spec/2026-12-11-stages-01-to-06-delivery-spec.md) 的验证章节和 `docs/guide/running-and-experiments.md`。
- 使用 pnpm workspace。前端、API、Worker 分开运行，`packages/contracts` 与 `packages/database` 只承担既有复用职责。
- Web 遵循 `docs/architecture/frontend.md`：大量留白、黑白灰、Inter 首选字体与加粗重点；Element Plus 提供交互组件，Tailwind CSS 负责布局与样式工具。
- 保持既有数据约束与教学边界：内存 Session 不跨实例、提交后直接发布存在漏发窗口。修复它们属于阶段 07 及以后，需显式提出。
- 只运行当关必跑用例及满足触发条件的限定用例。测试白名单是六个具名文件、32 个用例；不自动追加全仓库测试、类型检查或依赖升级。
- 事务、并发、持久化、多实例、Session TTL、缓存回源与消息重投递必须使用真实 PostgreSQL、Redis、RabbitMQ、Nginx、API 与 Worker 验证，不用 SQLite 或 mock 替代。
- 集成测试只操作 `guihua_test` 库与 `guihua-test.*` 键/队列命名空间；故障实验串行执行并在退出时恢复组件状态。
- 不提交本地密钥、`.env`、数据库卷、缓存或测试报告；保留锁文件与 Prisma 迁移。
- 不把尚未实现的目录、命令或测试写成可运行事实。文档中的版本与结果必须来自实际执行。
- Git 检查点只标记实际验证的阶段，不补造历史标签。提交、推送和部署遵从用户当次及会话中已有授权。
