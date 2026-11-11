import { SetMetadata } from '@nestjs/common';
import type { ErrorCodeValue } from '../errors/error-codes.js';

export interface ApiSuccessResponse<T> {
  code: 0;
  message: string;
  data: T;
  request_id: string;
}

export interface ApiErrorResponse {
  code: ErrorCodeValue;
  message: string;
  details?: unknown;
  request_id: string;
}

/**
 * Metadata key used to opt a handler out of the success envelope. Reserved for
 * future file downloads and streaming responses.
 */
export const SKIP_RESPONSE_WRAP_KEY = 'studyontv:skip-response-wrap';

export const SkipResponseWrap = (): MethodDecorator & ClassDecorator =>
  SetMetadata(SKIP_RESPONSE_WRAP_KEY, true);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isApiSuccessResponse(
  value: unknown,
): value is ApiSuccessResponse<unknown> {
  return (
    isRecord(value) &&
    value['code'] === 0 &&
    typeof value['message'] === 'string' &&
    'data' in value &&
    typeof value['request_id'] === 'string'
  );
}
