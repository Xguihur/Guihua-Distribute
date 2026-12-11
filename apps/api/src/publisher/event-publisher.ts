import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import { RETRY_DELAY_MS, queueNames } from '@guihua/contracts';
import type { RegistrationCreatedEvent } from '@guihua/contracts';
import type { AppConfig } from '../config';
import { APP_CONFIG } from '../tokens';

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 报名提交后直接发布，没有 Outbox。
 * 发布失败只记录并保留漏发窗口，不重试、不补发、不回滚已提交的报名。
 */
@Injectable()
export class EventPublisher implements OnApplicationShutdown {
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private connecting: Promise<ConfirmChannel | null> | null = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private queues() {
    return queueNames(this.config.queueNamespace);
  }

  private async ensureChannel(): Promise<ConfirmChannel | null> {
    if (this.channel) {
      return this.channel;
    }
    if (this.connecting) {
      return this.connecting;
    }

    this.connecting = (async () => {
      try {
        const connection = await withTimeout(
          amqp.connect(this.config.rabbitUrl),
          this.config.publishTimeoutMs,
          'rabbitmq connect',
        );
        connection.on('error', (error: Error) => {
          console.warn(`[publisher] connection error: ${error.message}`);
        });
        connection.on('close', () => {
          this.connection = null;
          this.channel = null;
        });
        const channel = await withTimeout(
          connection.createConfirmChannel(),
          this.config.publishTimeoutMs,
          'rabbitmq confirm channel',
        );
        channel.on('error', (error: Error) => {
          console.warn(`[publisher] channel error: ${error.message}`);
        });
        channel.on('close', () => {
          this.channel = null;
        });

        const names = this.queues();
        await channel.assertQueue(names.notifications, { durable: true });
        await channel.assertQueue(names.notificationsRetry, {
          durable: true,
          arguments: {
            'x-queue-type': 'classic',
            'x-message-ttl': RETRY_DELAY_MS,
            'x-dead-letter-exchange': '',
            'x-dead-letter-routing-key': names.notifications,
          },
        });
        await channel.assertQueue(names.notificationsFailed, { durable: true });

        this.connection = connection;
        this.channel = channel;
        return channel;
      } catch (error) {
        console.warn(
          `[publisher] unavailable: ${error instanceof Error ? error.message : String(error)}`,
        );
        this.channel = null;
        this.connection = null;
        return null;
      } finally {
        this.connecting = null;
      }
    })();

    return this.connecting;
  }

  buildEvent(registration: { id: string; activityId: string; userId: string }): RegistrationCreatedEvent {
    return {
      eventId: randomUUID(),
      type: 'registration.created.v1',
      registrationId: registration.id,
      activityId: registration.activityId,
      userId: registration.userId,
      occurredAt: new Date().toISOString(),
    };
  }

  async publishRegistrationCreated(
    event: RegistrationCreatedEvent,
    requestId: string,
  ): Promise<boolean> {
    const names = this.queues();
    const channel = await this.ensureChannel();
    if (!channel) {
      console.error(
        `[publisher] publish failed requestId=${requestId} registrationId=${event.registrationId} eventId=${event.eventId} reason=queue unavailable`,
      );
      return false;
    }

    const confirmed = new Promise<boolean>((resolve) => {
      try {
        channel.publish(
          '',
          names.notifications,
          Buffer.from(JSON.stringify(event)),
          {
            persistent: true,
            contentType: 'application/json',
            messageId: event.eventId,
            timestamp: Date.now(),
            type: event.type,
          },
          (error) => resolve(!error),
        );
      } catch (error) {
        console.warn(`[publisher] publish threw: ${error instanceof Error ? error.message : String(error)}`);
        resolve(false);
      }
    });

    try {
      const ok = await withTimeout(confirmed, this.config.publishTimeoutMs, 'rabbitmq publish confirm');
      if (!ok) {
        console.error(
          `[publisher] publish nacked requestId=${requestId} registrationId=${event.registrationId} eventId=${event.eventId}`,
        );
      }
      return ok;
    } catch (error) {
      console.error(
        `[publisher] publish failed requestId=${requestId} registrationId=${event.registrationId} eventId=${event.eventId} reason=${error instanceof Error ? error.message : String(error)}`,
      );
      this.channel = null;
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const channel = this.channel;
    const connection = this.connection;
    this.channel = null;
    this.connection = null;
    if (channel) {
      try {
        await withTimeout(channel.close(), 1000, 'channel close');
      } catch {
        // 关闭失败不影响进程退出。
      }
    }
    if (connection) {
      try {
        await withTimeout(connection.close(), 1000, 'connection close');
      } catch {
        // 同目录说明：发布失败后连接可能已不可用。
      }
    }
  }
}
