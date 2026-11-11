import { HttpStatus } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { AppException } from './app.exception.js';
import { ErrorCode } from './error-codes.js';

export interface ValidationIssue {
  field: string;
  message: string;
}

/** Flattens class-validator errors into `{ field, message }` entries. */
export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ValidationIssue[] {
  return errors.flatMap((error) => {
    const isIndex = /^\d+$/.test(error.property);
    const path = parentPath
      ? isIndex
        ? `${parentPath}[${error.property}]`
        : `${parentPath}.${error.property}`
      : error.property;

    const ownIssues = error.constraints
      ? Object.values(error.constraints).map((message) => ({
          field: path,
          message,
        }))
      : [];

    return [
      ...ownIssues,
      ...flattenValidationErrors(error.children ?? [], path),
    ];
  });
}

export class ValidationFailedException extends AppException {
  constructor(errors: ValidationError[]) {
    super(
      HttpStatus.BAD_REQUEST,
      ErrorCode.BAD_REQUEST,
      '请求参数错误',
      flattenValidationErrors(errors),
    );
  }
}
