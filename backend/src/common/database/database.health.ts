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

type DatabaseCheckName = 'readiness' | 'health';

interface DatabaseHealthResponse {
  status: 'ok' | 'error';
  check: DatabaseCheckName;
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
 * - `/health/live` reports that the process is running.
 * - `/health/ready` and `/health` perform a real, read-only database query and
 *   return 503 when PostgreSQL is unavailable.
 *
 * These responses intentionally bypass the business response envelope and never
 * expose connection strings, credentials, SQL or driver errors.
 */
@Controller('health')
export class DatabaseHealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly logger: JsonLogger,
  ) {}

  @Get()
  @SkipResponseWrap()
  health(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DatabaseHealthResponse> {
    return this.checkDatabase(
      'health',
      'Health check failed',
      request,
      response,
    );
  }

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
  ready(
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DatabaseHealthResponse> {
    return this.checkDatabase(
      'readiness',
      'Readiness check failed',
      request,
      response,
    );
  }

  private async checkDatabase(
    check: DatabaseCheckName,
    failureLabel: string,
    request: RequestWithContext,
    response: Response,
  ): Promise<DatabaseHealthResponse> {
    const requestId = ensureRequestId(request, response);
    const database = await this.database.checkHealth();
    const healthy = database.status === 'up';

    if (!healthy) {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
      this.logger.write(
        'error',
        `${failureLabel}: database is unavailable`,
        'Health',
        {
          request_id: requestId,
          check,
          database_status: database.status,
          reason: database.reason,
        },
      );
    }

    return {
      status: healthy ? 'ok' : 'error',
      check,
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
