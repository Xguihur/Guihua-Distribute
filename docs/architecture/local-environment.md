# 本地环境与版本演进

本文面向学习者，定义本地运行拓扑与检查点。以下端口、命令与版本均来自 2026-12-11 的实际实现。

## 分阶段组件

| 阶段 | 启动内容 | 暂定入口 |
| --- | --- | --- |
| 01、02 | Web、API A、PostgreSQL | Web 5173，API A 3000 |
| 03 | 增加 Nginx、API B | 网关 8080，API B 3001 |
| 04、05 | 增加 Redis | Redis 6379 |
| 06、07 | 增加 RabbitMQ、Worker | AMQP 5672，管理界面 15672 |
| 08，选修 | 增加第二个 Worker | 通过日志区分 Worker 实例 |

端口为本项目实际值。`pnpm dev:full` 启动前检查占用并给出明确错误。本机没有 Docker，验证环境使用 WSL2 中的真实服务；`infra/docker-compose.yml` 提供容器替代路径（未在本机实际运行）。

Windows 版 Nginx 由 `scripts/gateway.mjs` 生成配置并启动，上游是 `127.0.0.1:3100/3101`。容器路径使用 `host.docker.internal`（见 `infra/nginx/docker-nginx.conf`）。

不把主机的 3000、3001 误写成容器内部的 localhost。进入全容器拓扑时再调整服务名。

## 同源访问

Vite 始终代理 `/api` 到 Nginx（8080），再由 Nginx 分发到 API A/B。

浏览器始终使用同一个开发页面入口。Cookie 对浏览器保持同源，不依靠跨域配置绕过 Session 问题。

## 数据与配置

PostgreSQL 和 RabbitMQ 使用有名称的持久卷。Redis 的 Session 和缓存共享一个实例，但使用不同键前缀。

真实环境文件（`.env`）不进入 Git。`.env.example` 只含本地占位值。根目录 `scripts/with-env.mjs` 让 Prisma CLI 读取根 `.env`。

实验使用专属数据库。重置脚本验证目标数据库名称和显式实验标识后再运行。重置不作为普通 HTTP 接口暴露。

## 缓存与 Session 故障分开观察

缓存故障实验使用公共活动查询，不依赖 Session。它可以验证 Redis 连接失败后的数据库回源。

Session 故障实验使用需要身份的接口。存储不可用返回 503，身份不存在或过期返回 401。

整个 Redis 停止时，这两类接口表现不同。不能用缓存可回源推断登录也能继续。

## 检查点

阶段 01–06 以真实增量提交交付；检查点记录在交付 spec 第 10 节。不补造未单独验证的历史阶段标签。

阶段切换涉及数据库 schema。迁移与幂等种子为 `pnpm db:migrate`、`pnpm db:seed`；破坏性重置只针对独立实验数据库。

不同时复制维护七套应用源码。通过 Git 对比新增的最小改动。
