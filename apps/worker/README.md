# Worker

RabbitMQ 通知消费者：写通知事务提交后 ACK，eventId / registrationId 双唯一约束去重，固定延迟重试最多三次，持续失败进入失败队列。集成测试在 `test/integration`。
