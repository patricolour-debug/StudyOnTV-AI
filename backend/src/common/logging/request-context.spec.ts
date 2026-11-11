import type { Response } from 'express';
import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  ensureRequestId,
  isValidRequestId,
  REQUEST_ID_HEADER,
  type RequestWithContext,
} from './request-context.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MockResponse {
  headersSent: boolean;
  setHeader: Mock;
}

function createRequest(
  headers: Record<string, string> = {},
): RequestWithContext {
  return { headers } as unknown as RequestWithContext;
}

function createResponse(): MockResponse {
  return {
    headersSent: false,
    setHeader: vi.fn(),
  };
}

describe('isValidRequestId', () => {
  it.each([
    'client-request-0001',
    'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    'ABC.def_123:456',
  ])('accepts "%s"', (value) => {
    expect(isValidRequestId(value)).toBe(true);
  });

  it.each([
    'short',
    '',
    'with space',
    'with,comma',
    'with\nnewline',
    'a'.repeat(129),
    '-leading-dash',
  ])('rejects "%s"', (value) => {
    expect(isValidRequestId(value)).toBe(false);
  });
});

describe('ensureRequestId', () => {
  it('reuses a valid client header and sets the response header', () => {
    const request = createRequest({ 'x-request-id': 'client-request-0001' });
    const response = createResponse();

    expect(ensureRequestId(request, response as unknown as Response)).toBe(
      'client-request-0001',
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      REQUEST_ID_HEADER,
      'client-request-0001',
    );
  });

  it('generates a UUID for an invalid header', () => {
    const request = createRequest({ 'x-request-id': 'bad request' });
    const response = createResponse();

    const requestId = ensureRequestId(request, response as unknown as Response);
    expect(requestId).toMatch(UUID_PATTERN);
    expect(response.setHeader).toHaveBeenCalledWith(
      REQUEST_ID_HEADER,
      requestId,
    );
  });

  it('generates a UUID when the header is absent', () => {
    const request = createRequest();
    const response = createResponse();

    expect(ensureRequestId(request, response as unknown as Response)).toMatch(
      UUID_PATTERN,
    );
  });

  it('keeps the request id already attached to the request', () => {
    const request = createRequest({ 'x-request-id': 'ignored-request-id' });
    request.requestId = 'existing-request-0001';
    const response = createResponse();

    expect(ensureRequestId(request, response as unknown as Response)).toBe(
      'existing-request-0001',
    );
  });

  it('does not touch headers after they were sent', () => {
    const request = createRequest();
    const response = { headersSent: true, setHeader: vi.fn() };

    expect(ensureRequestId(request, response as unknown as Response)).toMatch(
      UUID_PATTERN,
    );
    expect(response.setHeader).not.toHaveBeenCalled();
  });
});
