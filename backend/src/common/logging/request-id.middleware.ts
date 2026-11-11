import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import {
  ensureRequestId,
  runWithRequestContext,
  type RequestWithContext,
} from './request-context.js';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(
    request: RequestWithContext,
    response: Response,
    next: NextFunction,
  ): void {
    const requestId = ensureRequestId(request, response);
    runWithRequestContext(requestId, () => {
      next();
    });
  }
}
