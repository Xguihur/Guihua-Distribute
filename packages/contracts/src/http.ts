export const ERROR_CODES = {
  INVALID_INPUT: 'INVALID_INPUT',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  ACTIVITY_NOT_FOUND: 'ACTIVITY_NOT_FOUND',
  ACTIVITY_FULL: 'ACTIVITY_FULL',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  requestId: string;
}

export interface DemoLoginRequest {
  userId: string;
}

export interface PublicUser {
  id: string;
  name: string;
}

export interface ActivityView {
  id: string;
  title: string;
  capacity: number;
  remaining: number;
}

export interface RegistrationView {
  id: string;
  activityId: string;
  userId: string;
  createdAt: string;
  created: boolean;
}

export interface NotificationView {
  id: string;
  deliveredAt: string;
}

export interface MyRegistrationView extends RegistrationView {
  notification: NotificationView | null;
}

export const OBSERVATION_HEADERS = {
  requestId: 'X-Request-Id',
  instanceId: 'X-Instance-Id',
  cache: 'X-Cache',
} as const;

export type CacheStatus = 'HIT' | 'MISS' | 'BYPASS';
