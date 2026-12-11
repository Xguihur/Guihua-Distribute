# 基础设施

本目录保存 PostgreSQL、Redis、RabbitMQ 与 Nginx 的版本和运行配置。

## 已验证环境（2026-12-11，本机）

由于开发机没有安装 Docker，本次交付的验证环境是 WSL2 Ubuntu 26.04 中的真实服务 + Windows 主机进程 + Windows 版 Nginx：

| 组件 | 实际版本 | 监听 | 说明 |
| --- | --- | --- | --- |
| PostgreSQL | 18.7 | 0.0.0.0:5432 | 数据库 `guihua`、`guihua_test`、`guihua_experiment` |
| Redis | 7.x（Ubuntu 包） | 0.0.0.0:6379 | Session 与活动缓存共用实例，键前缀分离 |
| RabbitMQ | 4.0.5 + management | 0.0.0.0:5672 / 15672 | 队列 `guihua.notifications*` |
| Nginx | 1.27.5（Windows 版，放在 `.local/nginx`） | 8080 | 轮询 API A/B，不使用粘性会话 |
| Node.js | 20.20.2 | — | pnpm 9.15.9 |

WSL2 服务需要在每次系统重启后启动；`pnpm dev:full` 会尝试启动它们。WSL 进程存活期间，Windows 通过 `localhost` 访问这些端口。

## Docker 替代路径

`infra/docker-compose.yml` 使用以下锁定镜像：

- `postgres:18.1-alpine`
- `redis:7.4.1-alpine`
- `rabbitmq:4.0.5-management`
- `nginx:1.27.5-alpine`（`infra/nginx/docker-nginx.conf`）

该 Compose 文件在本次交付中没有实际执行（本机无 Docker）。使用时先启动中间件，再把 API A/B 在主机上运行；容器网关通过 `host.docker.internal` 访问主机 API。若容器内的 `host.docker.internal` 映射不可用，改用主机 Nginx 配置。

## 数据卷与清理

- Compose 使用命名卷 `guihua-postgres`、`guihua-rabbitmq`，不写主机目录。
- 不提供全局 Docker 清理命令；只允许 `docker compose -p guihua down` 以及项目内重置脚本。
- 数据库重置只作用于名称包含 `experiment` 的独立库；脚本会再次校验库名与显式参数。
