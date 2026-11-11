import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  SkipResponseWrap,
  type ApiSuccessResponse,
} from '../../src/common/http/api-response.js';
import { AppException } from '../../src/common/errors/app.exception.js';
import { ErrorCode } from '../../src/common/errors/error-codes.js';
import type { RequestWithContext } from '../../src/common/logging/request-context.js';
import { ProbeDto } from './probe.dto.js';

/**
 * Test-only controller used by the e2e suite. It is not part of the
 * production application and is registered only in tests.
 */
@Controller('__probe__')
export class ProbeController {
  @Get('ok')
  ok(): { status: string } {
    return { status: 'ok' };
  }

  @Get('empty')
  empty(): undefined {
    return undefined;
  }

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() dto: ProbeDto): ProbeDto {
    return dto;
  }

  @Get('enveloped')
  enveloped(): ApiSuccessResponse<{ value: number }> {
    return {
      code: 0,
      message: 'success',
      data: { value: 1 },
      request_id: 'stale-request-id',
    };
  }

  @Get('raw')
  @SkipResponseWrap()
  raw(): { raw: boolean } {
    return { raw: true };
  }

  @Get('echo-request-id')
  echoRequestId(@Req() request: RequestWithContext): {
    requestId: string | undefined;
  } {
    return { requestId: request.requestId };
  }

  @Get('errors/:status')
  error(@Param('status', ParseIntPipe) status: number): never {
    if (status === 400) {
      throw new BadRequestException('bad request');
    }
    if (status === 401) {
      throw new UnauthorizedException('unauthorized');
    }
    if (status === 403) {
      throw new ForbiddenException('forbidden');
    }
    if (status === 404) {
      throw new NotFoundException('missing');
    }
    if (status === 409) {
      throw new ConflictException('conflict');
    }
    if (status === 422) {
      throw new UnprocessableEntityException('invalid');
    }
    if (status === 429) {
      throw new HttpException(
        'too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (status === 500) {
      throw new HttpException(
        'internal failure sk-test-not-a-real-key password=hunter2',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    throw new HttpException('unmapped status', status);
  }

  @Get('business-error')
  businessError(): never {
    throw new AppException(
      HttpStatus.UNPROCESSABLE_ENTITY,
      ErrorCode.UNPROCESSABLE_ENTITY,
      '业务校验失败',
      [{ field: 'answer', message: '答案格式不正确' }],
    );
  }

  @Get('unhandled')
  unhandled(): never {
    throw new Error(
      'database failure: postgres://admin:hunter2@db.internal:5432/app ' +
        'password=hunter2 sk-test-not-a-real-key',
    );
  }

  @Get('secret-in-url')
  secretInUrl(@Req() request: Request): { path: string } {
    return { path: request.path };
  }
}
