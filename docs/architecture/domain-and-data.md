# 业务规则与数据设计

本文面向实施者，定义最小报名业务的数据与一致性边界。四张表、约束与迁移已实现（`packages/database/prisma`）。

## 固定规则

演示活动初始总名额为 50。每个用户最多报名一次。报名成功后不提供取消与删除入口。

活动的 `capacity` 和 `remaining` 初始相等。总名额在实验过程中不动态修改。数据重置仅用于清空独立实验环境。

重复报名返回已有记录。即使剩余名额已经为零，也不把已报名用户的重试当作新报名失败。

## 数据表

### activities，阶段 01

| 字段 | 规划类型 | 含义 |
| --- | --- | --- |
| id | UUID，主键 | 活动标识 |
| title | text，非空 | 活动名称 |
| capacity | integer，非空 | 总名额 |
| remaining | integer，非空 | 剩余名额 |
| created_at | timestamptz，非空 | 创建时间 |

阶段 02 增加数据库约束：总名额大于零，剩余名额大于等于零且不超过总名额。

### users，阶段 01

| 字段 | 规划类型 | 含义 |
| --- | --- | --- |
| id | UUID，主键 | 预置演示用户 |
| name | text，非空 | 展示名称 |
| created_at | timestamptz，非空 | 创建时间 |

测试可以创建独立的 100 个用户。页面使用少量预置用户，不需要账号管理页面。

### registrations，阶段 01

| 字段 | 规划类型 | 含义 |
| --- | --- | --- |
| id | UUID，主键 | 报名标识 |
| activity_id | UUID，外键 | 关联活动 |
| user_id | UUID，外键 | 关联用户 |
| created_at | timestamptz，非空 | 报名时间 |

阶段 02 增加 `(activity_id, user_id)` 唯一约束。成功报名只有存在和不存在两种状态，不引入订单状态机。

### notifications，阶段 06

| 字段 | 规划类型 | 含义 |
| --- | --- | --- |
| id | UUID，主键 | 模拟通知标识 |
| event_id | UUID，唯一 | 消费幂等键 |
| registration_id | UUID，外键且唯一 | 对应的报名成功通知 |
| delivered_at | timestamptz，非空 | 模拟送达时间 |

每条通知记录代表一次已完成的模拟副作用。失败状态由队列和失败队列展示，不提前创建“已送达”记录。

### outbox_events，阶段 07

| 字段 | 规划类型 | 含义 |
| --- | --- | --- |
| id | UUID，主键 | 同时用作 eventId |
| registration_id | UUID，外键 | 对应报名 |
| event_type | text，非空 | `registration.created.v1` |
| payload | jsonb，非空 | 事件数据 |
| status | text，非空 | pending、published、failed |
| attempts | integer，非空 | 发布尝试次数 |
| next_attempt_at | timestamptz，非空 | 下次尝试时间 |
| last_error | text，可空 | 最近一次发布失败摘要 |
| created_at | timestamptz，非空 | 事件创建时间 |
| published_at | timestamptz，可空 | 发布确认时间 |

`(registration_id, event_type)` 唯一。扫描索引覆盖 `status` 和 `next_attempt_at`。发布重试复用原 eventId，不生成新事件。

## 报名事务，阶段 02 起

同一事务包含条件扣减和创建报名。条件扣减仅在剩余名额大于零时成功。受影响行数决定是否取得名额。

唯一约束冲突必须回滚本次扣减。随后读取已有报名，返回原结果。仅在 HTTP 请求前查询一次是否重复，无法替代唯一约束。

数据库使用 PostgreSQL 默认的 Read Committed 作为首个实现方案。实施时用真实并发用例验证条件更新、唯一约束和事务行为。

`成功报名人数 + remaining = capacity` 是跨表业务不变量。它由事务逻辑维护，并由测试回读验证，不能伪装成单行 CHECK 约束。

## 事件与通知，阶段 06 起

事件包含 eventId、固定事件类型、registrationId、activityId、userId 和 occurredAt。所有 ID 均以字符串通过接口传输。

阶段 06 直接在报名提交后发布事件，因此存在漏发窗口。重复报名不重新生成事件。阶段 07 使用 Outbox 消除这项已知限制。

阶段 07 的本地事务同时写入报名和 Outbox。消费者写通知事务提交后再确认消息。重复消息命中唯一约束时视为已经处理。

主线只证明数据库通知记录的去重。真实邮件、短信等外部副作用需要另外的服务端幂等契约。
