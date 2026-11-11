import {
  BadRequestException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppException } from './app.exception.js';
import { normalizeException } from './all-exceptions.filter.js';
import { ErrorCode, httpStatusToErrorCode } from './error-codes.js';

describe('httpStatusToErrorCode', () => {
  it.each([
    [400, ErrorCode.BAD_REQUEST],
    [401, ErrorCode.UNAUTHORIZED],
    [403, ErrorCode.FORBIDDEN],
    [404, ErrorCode.NOT_FOUND],
    [409, ErrorCode.CONFLICT],
    [422, ErrorCode.UNPROCESSABLE_ENTITY],
    [429, ErrorCode.TOO_MANY_REQUESTS],
    [500, ErrorCode.INTERNAL_SERVER_ERROR],
    [503, ErrorCode.INTERNAL_SERVER_ERROR],
    [418, ErrorCode.BAD_REQUEST],
  ])('maps HTTP %s to %s', (status, expected) => {
    expect(httpStatusToErrorCode(status)).toBe(expected);
  });
});

describe('normalizeException', () => {
  it('keeps the code, message and details of AppException', () => {
    const normalized = normalizeException(
      new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.UNPROCESSABLE_ENTITY,
        '业务校验失败',
        [{ field: 'answer', message: '答案格式不正确' }],
      ),
    );

    expect(normalized.status).toBe(422);
    expect(normalized.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY);
    expect(normalized.message).toBe('业务校验失败');
    expect(normalized.details).toEqual([
      { field: 'answer', message: '答案格式不正确' },
    ]);
  });

  it('maps built-in HttpExceptions', () => {
    expect(normalizeException(new BadRequestException('bad request'))).toEqual({
      status: 400,
      code: ErrorCode.BAD_REQUEST,
      message: 'bad request',
    });

    expect(normalizeException(new UnauthorizedException()).status).toBe(401);
  });

  it('joins an array of validation messages', () => {
    const normalized = normalizeException(
      new HttpException({ message: ['first', 'second'] }, 422),
    );

    expect(normalized.status).toBe(422);
    expect(normalized.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY);
    expect(normalized.message).toBe('first; second');
  });

  it('maps 429 to TOO_MANY_REQUESTS', () => {
    const normalized = normalizeException(
      new HttpException('slow down', HttpStatus.TOO_MANY_REQUESTS),
    );

    expect(normalized.status).toBe(429);
    expect(normalized.code).toBe(ErrorCode.TOO_MANY_REQUESTS);
    expect(normalized.message).toBe('slow down');
  });

  it('hides the message of 5xx HttpExceptions', () => {
    const normalized = normalizeException(
      new HttpException('internal secret sk-test-not-a-real-key', 500),
    );

    expect(normalized.status).toBe(500);
    expect(normalized.code).toBe(ErrorCode.INTERNAL_SERVER_ERROR);
    expect(normalized.message).toBe('服务器内部错误');
    expect(normalized.details).toBeUndefined();
    expect(JSON.stringify(normalized)).not.toContain('sk-test-not-a-real-key');
  });

  it('maps unknown exceptions to a generic 500', () => {
    const normalized = normalizeException(new Error('database exploded'));
    expect(normalized).toEqual({
      status: 500,
      code: ErrorCode.INTERNAL_SERVER_ERROR,
      message: '服务器内部错误',
    });

    expect(normalizeException('unexpected').status).toBe(500);
  });
});
