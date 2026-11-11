import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';
import {
  isApiSuccessResponse,
  SKIP_RESPONSE_WRAP_KEY,
  type ApiSuccessResponse,
} from './api-response.js';
import {
  ensureRequestId,
  type RequestWithContext,
} from '../logging/request-context.js';

/**
 * Wraps successful HTTP handler results in the unified response envelope.
 *
 * Responses that already match the envelope are passed through, and handlers
 * decorated with `@SkipResponseWrap()` are left untouched (reserved for file
 * and streaming responses).
 */
@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<
  T,
  T | ApiSuccessResponse<T | null>
> {
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<T | ApiSuccessResponse<T | null>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const skipWrap = this.reflector.getAllAndOverride<boolean>(
      SKIP_RESPONSE_WRAP_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (skipWrap) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const response = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      map((data): T | ApiSuccessResponse<T | null> => {
        const requestId = ensureRequestId(request, response);

        if (isApiSuccessResponse(data)) {
          // Already in the agreed shape: keep the payload but bind it to the
          // current request instead of wrapping it again.
          return { ...data, request_id: requestId };
        }

        const envelope: ApiSuccessResponse<T | null> = {
          code: 0,
          message: 'success',
          data: data ?? null,
          request_id: requestId,
        };
        return envelope;
      }),
    );
  }
}
