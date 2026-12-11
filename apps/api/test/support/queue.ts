import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import type { QueueNames } from '@guihua/contracts';
import { queueNames } from '@guihua/contracts';
import { NAMESPACE } from './env';
import type { QueueSnapshots } from './queue-types';

export class QueueInspector {
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;

  constructor(
    private readonly url: string,
    private readonly queues: QueueNames = queueNames(NAMESPACE.queue),
  ) {}

  async connect(): Promise<void> {
    this.connection = await amqp.connect(this.url);
    this.channel = await this.connection.createConfirmChannel();
    await this.channel.assertQueue(this.queues.notifications, { durable: true });
    await this.channel.assertQueue(this.queues.notificationsRetry, {
      durable: true,
      arguments: {
        'x-queue-type': 'classic',
        'x-message-ttl': 1000,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': this.queues.notifications,
      },
    });
    await this.channel.assertQueue(this.queues.notificationsFailed, { durable: true });
  }

  names(): QueueNames {
    return this.queues;
  }

  async snapshot(): Promise<QueueSnapshots> {
    if (!this.channel) {
      throw new Error('QueueInspector 未连接');
    }
    const channel = this.channel;
    const read = async (name: string): Promise<{ messages: number; consumers: number }> => {
      const info = await channel.checkQueue(name);
      return { messages: info.messageCount, consumers: info.consumerCount };
    };
    return {
      notifications: await read(this.queues.notifications),
      notificationsRetry: await read(this.queues.notificationsRetry),
      notificationsFailed: await read(this.queues.notificationsFailed),
    };
  }

  async purge(): Promise<void> {
    if (!this.channel) {
      throw new Error('QueueInspector 未连接');
    }
    for (const name of Object.values(this.queues)) {
      await this.channel.purgeQueue(name);
    }
  }

  async publishRaw(queue: string, payload: unknown, headers: Record<string, unknown> = {}): Promise<void> {
    if (!this.channel) {
      throw new Error('QueueInspector 未连接');
    }
    await new Promise<void>((resolve, reject) => {
      this.channel?.publish(
        '',
        queue,
        Buffer.from(JSON.stringify(payload)),
        { persistent: true, contentType: 'application/json', headers },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  }

  async close(): Promise<void> {
    try {
      await this.channel?.close();
    } catch {
      // 已关闭。
    }
    try {
      await this.connection?.close();
    } catch {
      // 已关闭。
    }
  }
}
