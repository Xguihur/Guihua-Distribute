# 共享契约，规划目录

本目录供前端、API 和 Worker 共享数据契约，目前没有 TypeScript 文件。

规划包名为 `@guihua/contracts`。内容限定为 HTTP 数据类型、错误码和阶段 06 起的事件类型。

本包不依赖 NestJS、Prisma 或 Node.js 专属实现。前端不通过本包访问数据库。

具体边界见[monorepo 设计](../../docs/architecture/monorepo.md)。
