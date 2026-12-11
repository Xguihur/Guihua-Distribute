import { randomUUID } from 'node:crypto';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import type { PrismaClient } from '@guihua/database';
import type { QueueNames, RegistrationCreatedEvent } from '@guihua/contracts';
import { ATTEMPT_HEADER, MAX_DELIVERY_ATTEMPTS } from '@guihua/contracts';
import type { WorkerConfig } from './config';

export interface DeliveryContext {
  channel: ConfirmChannel;
  queues: QueueNames;
  config: WorkerConfig;
  prisma: PrismaClient;
}

function parseEvent(message: ConsumeMessage): RegistrationCreatedEvent | null {
  try {
    const value = JSON.parse(message.content.toString('utf8')) as Partial<RegistrationCreatedEvent>;
    if (
      typeof value.eventId === 'string' &&
      typeof value.registrationId === 'string' &&
      typeof value.activityId === 'string' &&
      typeof value.userId === 'string' &&
      value.type === 'registration.created.v1'
    ) {
      return value as RegistrationCreatedEvent;
    }
    return null;
  } catch {
    return null;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

/**
 * 通知事务提交后才 ACK；event_id 与 registration_id 唯一约束共同去重。
 * 失败消息先转发到固定延迟重试队列，转发确认后才 ACK 原消息；超过预算进失败队列。
 */
export class NotificationConsumer {
  constructor(private readonly ctx: DeliveryContext) {}

  async handle(message: ConsumeMessage): Promise<void> {
    const { channel, queues, config, prisma } = this.ctx;
    const event = parseEvent(message);
    const rawAttempts = message.properties.headers?.[ATTEMPT_HEADER];
    const attempts = typeof rawAttempts === 'number' && Number.isFinite(rawAttempts) ? rawAttempts : 0;

    if (!event) {
      channel.publish(
        '',
        queues.notificationsFailed,
        message.content,
        { persistent: true, contentType: 'application/json' },
        (error) => {
          if (error) {
            channel.nack(message, false, true);
            return;
          }
          channel.ack(message);
          console.warn('[worker] malformed message moved to failed queue');
        },
      );
      return;
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.notification.create({
          data: {
            id: randomUUID(),
            eventId: event.eventId,
            registrationId: event.registrationId,
            deliveredAt: new Date(),
          },
        });
      });
    } catch (error) {
      if (!isUniqueViolation(error)) {
        this.retryOrFail(message, event, attempts, error);
        return;
      }
      console.log(
        `[worker] duplicate event ignored eventId=${event.eventId} registrationId=${event.registrationId}`,
      );
    }

    if (config.failpoint === 'after-notification-commit') {
      console.warn(
        `[worker] failpoint after-notification-commit eventId=${event.eventId} registrationId=${event.registrationId} redelivered=${message.fields.redelivered}`,
      );
      process.exit(75);
    }

    channel.ack(message);
    console.log(
      `[worker] delivered eventId=${event.eventId} registrationId=${event.registrationId} redelivered=${message.fields.redelivered} attempts=${attempts}`,
    );
  }

  private retryOrFail(
    message: ConsumeMessage,
    event: RegistrationCreatedEvent,
    attempts: number,
    error: unknown,
  ): void {
    const { channel, queues, config } = this.ctx;
    const reason = error instanceof Error ? error.message : String(error);
    const nextAttempts = attempts + 1;
    const budget = Math.max(config.maxAttempts, MAX_DELIVERY_ATTEMPTS);
    const exhausted = nextAttempts >= budget;
    const target = exhausted ? queues.notificationsFailed : queues.notificationsRetry;

    channel.publish(
      '',
      target,
      message.content,
      {
        persistent: true,
        contentType: 'application/json',
        messageId: event.eventId,
        headers: { ...message.properties.headers, [ATTEMPT_HEADER]: nextAttempts },
      },
      (publishError) => {
        if (publishError) {
          console.error(
            `[worker] retry-publish failed eventId=${event.eventId} registrationId=${event.registrationId} redelivered=${message.fields.redelivered}`,
          );
          channel.nack(message, false, true);
          return;
        }
        channel.ack(message);
        console.warn(
          `[worker] ${exhausted ? 'failed-queue' : 'retry'} eventId=${event.eventId} registrationId=${event.registrationId} attempt=${nextAttempts} redelivered=${message.fields.redelivered} reason=${reason}`,
        );
      },
    );
  }
}
