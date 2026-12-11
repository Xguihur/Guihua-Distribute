# HTTP 与事件契约

本文面向前后端实施者，定义最小接口。接口已实现，验证记录见[交付 spec 第 10 节](../../spec/2026-12-11-stages-01-to-06-delivery-spec.md#10-实施结果2026-12-11)。

## 约定

HTTP 前缀为 `/api`。标识使用 UUID 字符串。时间使用 UTC ISO 8601 字符串。业务错误响应包含 `code`、`message` 和 `requestId`。

前端通过同源入口访问 API。阶段 01 使用 Vite 开发代理，阶段 03 起使用 Nginx 分发 API 请求。代理保留 `/api` 前缀。

## 接口

| 方法与路径 | 输入 | 成功结果 | 首次阶段 |
| --- | --- | --- | --- |
| `POST /api/demo/login` | body：userId | 200，用户 id、name，并设置 Session Cookie | 01 |
| `GET /api/me` | Session Cookie | 200，用户 id、name | 01 |
| `GET /api/activities/:activityId` | activityId | 200，id、title、capacity、remaining | 01 |
| `POST /api/activities/:activityId/registrations` | Session Cookie，无业务请求体 | 新报名 201，重复报名 200 | 01，重复契约从 02 起 |
| `GET /api/activities/:activityId/registration` | Session Cookie | 200，registration 对象或 null（显式 JSON null） | 01 |

报名响应包含 id、activityId、userId、createdAt 和 `created`。首次报名的 `created` 为 true，重复请求为 false。重复请求返回相同报名 id 和 createdAt。

阶段 06 为“我的报名结果”增加 `notification`。未产生通知时为 null，已送达时包含 id 和 deliveredAt。此字段从该阶段起成为显式契约。

页面测试身份来自种子数据说明。演示登录只接受预置用户，定位为本地学习入口，不承担真实账号认证职责。

## 错误结果

| 条件 | HTTP 状态 | code |
| --- | --- | --- |
| 标识格式或输入错误 | 400 | INVALID_INPUT |
| 未登录或 Session 过期 | 401 | UNAUTHENTICATED |
| 演示用户不存在 | 404 | USER_NOT_FOUND |
| 活动不存在 | 404 | ACTIVITY_NOT_FOUND |
| 未报名用户遇到满员活动 | 409 | ACTIVITY_FULL |
| 数据库或 Session 存储不可用 | 503 | DEPENDENCY_UNAVAILABLE |

活动存在但当前用户未报名时，查询报名返回 200 和显式 JSON `null`（Nest 返回 `undefined` 会得到空响应体，已改为直接写响应）。数据库内部错误不直接暴露给前端。

## 重复与超时

幂等范围是 `(activityId, session.userId)`。本项目不增加通用请求幂等表。刷新页面或重试请求不会生成第二条报名。

写入已经提交但响应丢失时，重试返回原报名。客户端超时不能推断服务端已经回滚。

## Session

Cookie 名称规划为 `guihua.sid`，使用 HttpOnly、SameSite=Lax 和根路径。Session 有效期规划为 30 分钟。HTTP 本地环境不设置 Secure，HTTPS 环境启用 Secure。

所有 API 实例使用相同的 Session 签名密钥。阶段 04 起使用同一个 Redis 存储，键前缀为 `guihua:session:`。

写请求验证同源 Origin：显式携带且不在 `ALLOWED_ORIGINS` 中返回 400 `INVALID_INPUT`，不建立 Session、不修改报名；无 Origin 的非浏览器客户端放行。测试客户端设置已配置的本地 Origin。

## 实验观察

API 返回 `X-Request-Id` 和 `X-Instance-Id`。阶段 05 的公共活动详情增加 `X-Cache`，取值为 HIT、MISS 或 BYPASS。

这些字段放在前端折叠观察区。正常报名流程不依赖这些字段。

## 事件

RabbitMQ 的事件类型固定为 `registration.created.v1`。同一事件在重发和重投递时保留 eventId。事件契约由 `packages/contracts` 管理。

消息内容仅承载通知所需标识和时间，不传递整个数据库实体。消费者通过数据库唯一约束处理重复事件。
