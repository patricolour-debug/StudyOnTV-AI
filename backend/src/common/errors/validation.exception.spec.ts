import type { ValidationError } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from './error-codes.js';
import {
  flattenValidationErrors,
  ValidationFailedException,
} from './validation.exception.js';

describe('flattenValidationErrors', () => {
  it('flattens nested objects and array indexes', () => {
    const errors: ValidationError[] = [
      {
        property: 'name',
        constraints: { isLength: 'name must be longer' },
        children: [],
      },
      {
        property: 'tags',
        children: [
          {
            property: '0',
            constraints: { isString: 'tags must be strings' },
            children: [],
          },
        ],
      },
      {
        property: 'profile',
        children: [
          {
            property: 'nickname',
            constraints: { isLength: 'nickname must be longer' },
            children: [],
          },
        ],
      },
    ];

    expect(flattenValidationErrors(errors)).toEqual([
      { field: 'name', message: 'name must be longer' },
      { field: 'tags[0]', message: 'tags must be strings' },
      { field: 'profile.nickname', message: 'nickname must be longer' },
    ]);
  });
});

describe('ValidationFailedException', () => {
  it('returns a 400 with the BAD_REQUEST code and field issues', () => {
    const exception = new ValidationFailedException([
      {
        property: 'age',
        constraints: { min: 'age must not be less than 3' },
        children: [],
      },
    ]);

    expect(exception.getStatus()).toBe(400);
    expect(exception.code).toBe(ErrorCode.BAD_REQUEST);
    expect(exception.getResponse()).toEqual({
      code: ErrorCode.BAD_REQUEST,
      message: '请求参数错误',
      details: [{ field: 'age', message: 'age must not be less than 3' }],
    });
  });
});
