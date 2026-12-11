# 架构图资料

本目录供维护者保存目标架构图及其描述数据。图示描述设计目标，不是运行证据。

- [目标架构描述](target.architecture.json)：Archify 格式的组件、关系和说明。
- [目标架构 SVG](target-architecture.svg)：供 GitHub README 与设计文档直接展示。

交互预览与本机验证报告保存在被忽略的 `.archify/` 目录，不提交浏览器路径或本机报告。

修改组件后，使用本地 Archify 的 `finalize architecture` 验证描述并生成预览，再使用 `export-svg.mjs` 导出新的 SVG。导出前保留现有图，不覆盖未知文件。

导出后清理 SVG 的行尾空白，再运行 Git 空白字符检查。该整理不改变图的内容或几何。

图中发送与消费是两个逻辑职责，初期由一个 Worker 进程运行。Redis 锁选修不属于此图的主线目标。
