/**
 * Stable numeric error codes returned in API responses.
 */
export const ErrorCode = {
  SUCCESS: 0,
  BAD_REQUEST: 40000,
  UNAUTHORIZED: 40100,
  FORBIDDEN: 40300,
  NOT_FOUND: 40400,
  CONFLICT: 40900,
  UNPROCESSABLE_ENTITY: 42200,
  TOO_MANY_REQUESTS: 42900,
  INTERNAL_SERVER_ERROR: 50000,
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

const STATUS_TO_ERROR_CODE: Readonly<Record<number, ErrorCodeValue>> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  422: ErrorCode.UNPROCESSABLE_ENTITY,
  429: ErrorCode.TOO_MANY_REQUESTS,
};

export function httpStatusToErrorCode(status: number): ErrorCodeValue {
  if (status >= 500) {
    return ErrorCode.INTERNAL_SERVER_ERROR;
  }
  return STATUS_TO_ERROR_CODE[status] ?? ErrorCode.BAD_REQUEST;
}

const DEFAULT_ERROR_MESSAGES: Readonly<Record<number, string>> = {
  400: '请求参数错误',
  401: '未认证',
  403: '无权限',
  404: '资源不存在',
  409: '资源冲突',
  422: '业务校验失败',
  429: '请求过于频繁',
};

/** Public, non-sensitive default message for an HTTP status code. */
export function defaultErrorMessage(status: number): string {
  if (status >= 500) {
    return '服务器内部错误';
  }
  return DEFAULT_ERROR_MESSAGES[status] ?? '请求失败';
}
