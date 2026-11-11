import { HttpException, type HttpStatus } from '@nestjs/common';
import type { ErrorCodeValue } from './error-codes.js';

/**
 * Base class for application exceptions that carry a stable error code and
 * optional, client-safe details.
 */
export class AppException extends HttpException {
  readonly code: ErrorCodeValue;
  readonly details?: unknown;

  constructor(
    status: HttpStatus,
    code: ErrorCodeValue,
    message: string,
    details?: unknown,
  ) {
    super(
      { code, message, ...(details === undefined ? {} : { details }) },
      status,
    );
    this.code = code;
    this.details = details;
  }
}
