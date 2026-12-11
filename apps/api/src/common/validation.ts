import { AppError } from './errors';

export function uuidOrNull(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  return uuidPattern.test(normalized) ? normalized : null;
}

export function requireUuid(value: unknown, field: string): string {
  const uuid = uuidOrNull(value);
  if (!uuid) {
    throw new AppError(400, 'INVALID_INPUT', `${field} 必须是合法的 UUID`);
  }
  return uuid;
}
