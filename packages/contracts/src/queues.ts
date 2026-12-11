export const DEFAULT_QUEUE_NAMESPACE = 'guihua.';

export interface QueueNames {
  notifications: string;
  notificationsRetry: string;
  notificationsFailed: string;
}

export function queueNames(namespace: string = DEFAULT_QUEUE_NAMESPACE): QueueNames {
  const normalized = namespace.endsWith('.') ? namespace : `${namespace}.`;
  return {
    notifications: `${normalized}notifications`,
    notificationsRetry: `${normalized}notifications.retry`,
    notificationsFailed: `${normalized}notifications.failed`,
  };
}
