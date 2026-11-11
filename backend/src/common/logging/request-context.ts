import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/**
 * Accepted client-provided request IDs: 8-128 characters, URL-safe, and
 * without whitespace or control characters (which also rules out log
 * injection through the header).
 */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export interface RequestWithContext extends Request {
  requestId?: string;
}

interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function isValidRequestId(value: string): boolean {
  return REQUEST_ID_PATTERN.test(value);
}

export function getCurrentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** Runs `callback` with the request ID available to every log call. */
export function runWithRequestContext<T>(
  requestId: string,
  callback: () => T,
): T {
  return storage.run({ requestId }, callback);
}

/**
 * Returns the request ID for the current request, reusing a valid
 * `X-Request-Id` header or generating a UUID. The value is attached to the
 * request and echoed in the response header.
 */
export function ensureRequestId(
  request: RequestWithContext,
  response: Response,
): string {
  if (request.requestId) {
    return request.requestId;
  }

  const header = request.headers?.[REQUEST_ID_HEADER.toLowerCase()];
  const candidate = Array.isArray(header) ? header[0] : header;
  const requestId =
    typeof candidate === 'string' && isValidRequestId(candidate)
      ? candidate
      : randomUUID();

  request.requestId = requestId;

  if (!response.headersSent) {
    response.setHeader(REQUEST_ID_HEADER, requestId);
  }

  return requestId;
}

const MAX_PATH_LENGTH = 512;

/** Request path without query string or fragment (may contain secrets). */
export function getRequestPath(
  request: Pick<Request, 'originalUrl' | 'url'>,
): string {
  const raw = request.originalUrl ?? request.url ?? '';
  return raw.split('?')[0]?.split('#')[0]?.slice(0, MAX_PATH_LENGTH) ?? '';
}
