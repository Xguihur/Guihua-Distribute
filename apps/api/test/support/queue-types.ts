export interface QueueState {
  messages: number;
  consumers: number;
}

export interface QueueSnapshots {
  notifications: QueueState;
  notificationsRetry: QueueState;
  notificationsFailed: QueueState;
}
