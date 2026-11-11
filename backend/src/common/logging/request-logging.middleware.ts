import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { JsonLogger } from './json.logger.js';
import { getRequestPath, type RequestWithContext } from './request-context.js';

@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  constructor(private readonly logger: JsonLogger) {}

  use(
    request: RequestWithContext,
    response: Response,
    next: NextFunction,
  ): void {
    const startedAt = performance.now();

    response.on('finish', () => {
      const durationMs =
        Math.round((performance.now() - startedAt) * 100) / 100;

      this.logger.write('info', 'HTTP request completed', 'HTTP', {
        request_id: request.requestId,
        method: request.method,
        path: getRequestPath(request),
        status_code: response.statusCode,
        duration_ms: durationMs,
        client_ip: request.ip,
      });
    });

    next();
  }
}
