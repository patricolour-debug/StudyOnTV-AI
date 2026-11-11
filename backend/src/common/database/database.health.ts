import { Controller, Get, HttpStatus, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SkipResponseWrap } from '../http/api-response.js';
import { JsonLogger } from '../logging/json.logger.js';
import {
  ensureRequestId,
  type RequestWithContext,
} from '../logging/request-context.js';
import { DatabaseService } from './database.service.js';

interface LivenessResponse {
  status: 'ok';
  check: 'liveness';
  uptime_ms: number;
  timestamp: string;
  request_id: string;
}

interface ReadinessResponse {
  status: 'ok' | 'error';
  check: 'readiness';
  checks: {
    database: {
      status: 'up' | 'down';
      latency_ms?: number;
    };
  };
  timestamp: string;
  request_id: string;
}

/**
 * Operational health endpoints.
 *
 * Liveness reports that the process is running. Readiness performs a real,
 * read-only database query and returns 503 when PostgreSQL is unavailable.
 * These responses intentionally bypass the business response envelope.
 */
@Controller('health')
export class DatabaseHealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly logger: JsonLogger,
  ) {}

  @Get('live')
  @SkipResponseWrap()
  live(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): LivenessResponse {
    return {
      status: 'ok',
      check: 'liveness',
      uptime_ms: Math.round(process.uptime() * 1000),
      timestamp: new Date().toISOString(),
      request_id: ensureRequestId(request, response),
    };
  }

  @Get('ready')
  @SkipResponseWrap()
  async ready(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReadinessResponse> {
    const requestId = ensureRequestId(request, response);
    const database = await this.database.checkHealth();
    const ready = database.status === 'up';

    if (!ready) {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
      this.logger.write(
        'error',
        'Readiness check failed: database is unavailable',
        'Health',
        {
          request_id: requestId,
          database_status: database.status,
          reason: database.reason,
        },
      );
    }

    return {
      status: ready ? 'ok' : 'error',
      check: 'readiness',
      checks: {
        database: {
          status: database.status,
          ...(database.latencyMs === undefined
            ? {}
            : { latency_ms: database.latencyMs }),
        },
      },
      timestamp: new Date().toISOString(),
      request_id: requestId,
    };
  }
}
