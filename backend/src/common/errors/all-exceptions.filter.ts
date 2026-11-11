import {
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { JsonLogger } from '../logging/json.logger.js';
import {
  ensureRequestId,
  getRequestPath,
  type RequestWithContext,
} from '../logging/request-context.js';
import { AppException } from './app.exception.js';
import {
  defaultErrorMessage,
  httpStatusToErrorCode,
  type ErrorCodeValue,
} from './error-codes.js';
import type { ApiErrorResponse } from '../http/api-response.js';

export interface NormalizedError {
  status: number;
  code: ErrorCodeValue;
  message: string;
  details?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractHttpExceptionMessage(
  exception: HttpException,
  status: number,
): string {
  const response = exception.getResponse();

  if (typeof response === 'string' && response.trim().length > 0) {
    return response;
  }

  if (isRecord(response)) {
    const message = response['message'];
    if (typeof message === 'string' && message.trim().length > 0) {
      return message;
    }
    if (Array.isArray(message)) {
      const messages = message.filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      );
      if (messages.length > 0) {
        return messages.join('; ');
      }
    }
  }

  return defaultErrorMessage(status);
}

/**
 * Maps any thrown value to the public error contract.
 *
 * Unknown exceptions and 5xx responses always collapse to the generic
 * "服务器内部错误" message so stack traces, SQL and internal details never reach
 * the client.
 */
export function normalizeException(exception: unknown): NormalizedError {
  if (exception instanceof AppException) {
    const status = exception.getStatus();
    if (status >= 500) {
      // Application exceptions are app-defined, but a 5xx must never expose
      // implementation details to the client.
      return {
        status,
        code: httpStatusToErrorCode(status),
        message: defaultErrorMessage(status),
      };
    }

    const response = exception.getResponse();
    if (isRecord(response)) {
      const message =
        typeof response['message'] === 'string'
          ? response['message']
          : defaultErrorMessage(exception.getStatus());
      return {
        status: exception.getStatus(),
        code: exception.code,
        message,
        ...(response['details'] === undefined
          ? {}
          : { details: response['details'] }),
      };
    }
    return {
      status: exception.getStatus(),
      code: exception.code,
      message: defaultErrorMessage(exception.getStatus()),
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = httpStatusToErrorCode(status);
    if (status >= 500) {
      return { status, code, message: defaultErrorMessage(status) };
    }
    return {
      status,
      code,
      message: extractHttpExceptionMessage(exception, status),
    };
  }

  return {
    status: 500,
    code: httpStatusToErrorCode(500),
    message: defaultErrorMessage(500),
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: JsonLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithContext>();
    const response = http.getResponse<Response>();
    const requestId = ensureRequestId(request, response);
    const normalized = normalizeException(exception);

    const body: ApiErrorResponse = {
      code: normalized.code,
      message: normalized.message,
      ...(normalized.details === undefined
        ? {}
        : { details: normalized.details }),
      request_id: requestId,
    };

    this.logException(exception, normalized, request, requestId);

    if (!response.headersSent) {
      response.status(normalized.status).json(body);
    }
  }

  private logException(
    exception: unknown,
    normalized: NormalizedError,
    request: RequestWithContext | undefined,
    requestId: string,
  ): void {
    const message =
      exception instanceof Error ? exception.message : String(exception);
    const fields: Record<string, unknown> = {
      request_id: requestId,
      method: request?.method,
      path: request ? getRequestPath(request) : undefined,
      status_code: normalized.status,
      error_code: normalized.code,
    };

    if (
      normalized.status >= 500 &&
      exception instanceof Error &&
      typeof exception.stack === 'string'
    ) {
      fields['stack'] = exception.stack;
    }

    this.logger.write(
      normalized.status >= 500 ? 'error' : 'warn',
      message,
      'ExceptionFilter',
      fields,
    );
  }
}
