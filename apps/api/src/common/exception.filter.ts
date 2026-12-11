import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { AppError, isPrismaConnectionError } from './errors';
import { DroppedByExperiment } from './dropped-response';

interface ErrorResponseShape {
  status: number;
  code: string;
  message: string;
}

function mapError(error: unknown): ErrorResponseShape {
  if (error instanceof AppError) {
    return { status: error.status, code: error.code, message: error.message };
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();
    const response = error.getResponse();
    const message =
      typeof response === 'object' && response !== null && 'message' in response
        ? Array.isArray(response.message)
          ? response.message.join('; ')
          : String(response.message)
        : error.message;
    const code = status === 404 ? 'INVALID_INPUT' : status === 401 ? 'UNAUTHENTICATED' : 'INVALID_INPUT';
    return { status, code, message };
  }

  if (isPrismaConnectionError(error)) {
    return { status: 503, code: 'DEPENDENCY_UNAVAILABLE', message: '数据库暂时不可用' };
  }

  return { status: 500, code: 'INTERNAL_ERROR', message: '服务器内部错误' };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ requestId?: string }>();
    if (error instanceof DroppedByExperiment) {
      if (!response.destroyed) {
        response.destroy();
      }
      return;
    }

    const mapped = mapError(error);

    if (mapped.status >= 500) {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      console.error(`[${request.requestId ?? 'unknown'}] ${mapped.code}: ${message}`);
    }

    if (response.headersSent) {
      response.end();
      return;
    }

    response.status(mapped.status).json({
      code: mapped.code,
      message: mapped.message,
      requestId: request.requestId ?? 'unknown',
    });
  }
}
