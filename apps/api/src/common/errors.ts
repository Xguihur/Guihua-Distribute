import type { ErrorCode } from '@guihua/contracts';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function errorCodeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

function errorNameOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string') {
    return error.name;
  }
  return '';
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : '';
}

export function isPrismaConnectionError(error: unknown): boolean {
  const code = errorCodeOf(error);
  if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(code)) {
    return true;
  }
  if (errorNameOf(error) === 'PrismaClientInitializationError') {
    return true;
  }
  return /Can't reach database server|Connection terminated|ECONNREFUSED|ETIMEDOUT/i.test(
    errorMessageOf(error),
  );
}

export function isUniqueConstraintError(error: unknown): boolean {
  return errorCodeOf(error) === 'P2002';
}
