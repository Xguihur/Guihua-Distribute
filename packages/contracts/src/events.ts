export const REGISTRATION_CREATED_V1 = 'registration.created.v1' as const;

export interface RegistrationCreatedEventV1 {
  eventId: string;
  type: typeof REGISTRATION_CREATED_V1;
  registrationId: string;
  activityId: string;
  userId: string;
  occurredAt: string;
}

export type RegistrationCreatedEvent = RegistrationCreatedEventV1;

export const RETRY_DELAY_MS = 1000;
export const MAX_DELIVERY_ATTEMPTS = 3;
export const ATTEMPT_HEADER = 'x-app-attempts';

export const SESSION_PREFIX = 'guihua:session:';
export const SESSION_COOKIE_NAME = 'guihua.sid';
export const ACTIVITY_CACHE_PREFIX = 'guihua:cache:activity:';
