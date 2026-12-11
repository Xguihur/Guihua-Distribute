import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { queueNames } from '@guihua/contracts';
import { createPrismaClient } from '@guihua/database';
import type { PrismaClient } from '@guihua/database';
import type { WorkerConfig } from './config';
import { NotificationConsumer } from './notification.consumer';
import type { NotificationConsumer } from './notification.consumer';

export interface ConsumerRuntime {
  consumer: NotificationConsumer;
  stop(): Promise<void>;
}

async function closeQuietly(closer: () => Promise<void>): Promise<void> {
  try {
    await closer();
  } catch {
    // 关闭失败不影响退出语义。
  }
}

export async function startConsumer(config: WorkerConfig): Promise<ConsumerRuntime> {
  const queues = queueNames(config.queueNamespace);
  const prisma: PrismaClient = createPrismaClient({ databaseUrl: config.databaseUrl });

  const connection: ChannelModel = await amqp.connect(config.rabbitUrl);
  connection.on('error', (error: Error) => {
    console.error(`[worker] connection error: ${error.message}`);
  });

  const channel: ConfirmChannel = await connection.createConfirmChannel();
  channel.on('error', (error: Error) => {
    console.error(`[worker] channel error: ${error.message}`);
  });

  await channel.assertQueue(queues.notifications, { durable: true });
  await channel.assertQueue(queues.notificationsRetry, {
    durable: true,
    arguments: {
      'x-queue-type': 'classic',
      'x-message-ttl': config.retryDelayMs,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': queues.notifications,
    },
  });
  await channel.assertQueue(queues.notificationsFailed, { durable: true });
  await channel.prefetch(config.prefetch);

  const consumer = new NotificationConsumer({ channel, queues, config, prisma });

  const onMessage = (message: ConsumeMessage | null): void => {
    if (!message) {
      return;
    }
    consumer.handle(message).catch((error: unknown) => {
      console.error(
        `[worker] handler crashed eventId=${String(message.properties.messageId)} reason=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      try {
        channel.nack(message, false, true);
      } catch {
        // 通道已关闭时交给连接重建。
      }
    });
  };

  await channel.consume(queues.notifications, onMessage, { noAck: false });

  console.log(
    `[worker] consuming instance=${config.instanceId} queue=${queues.notifications} prefetch=${config.prefetch}`,
  );

  const stop = async (): Promise<void> => {
    await closeQuietly(async () => {
      await channel.close();
    });
    await closeQuietly(async () => {
      await connection.close();
    });
    await closeQuietly(async () => {
      await prisma.$disconnect();
    });
  };

  return { consumer, stop };
}
