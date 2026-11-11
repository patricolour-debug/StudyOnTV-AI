import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProbeController } from './support/probe.controller.js';
import {
  createTestApp,
  isHttpRequestLog,
  waitForLogEntry,
  type TestAppContext,
} from './support/test-app.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SuccessBody {
  code: number;
  message: string;
  data: { requestId?: string };
  request_id: string;
}

interface ErrorBody {
  code: number;
  message: string;
  request_id: string;
}

describe('Request ID tracking (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const get = (path: string): request.Test =>
    request(ctx.app.getHttpServer() as App).get(path);

  it('reuses a valid client-provided request id', async () => {
    const clientRequestId = 'client-request-0001';
    const response = await get('/api/v1/__probe__/echo-request-id')
      .set('X-Request-Id', clientRequestId)
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.request_id).toBe(clientRequestId);
    expect(response.headers['x-request-id']).toBe(clientRequestId);
    expect(body.data.requestId).toBe(clientRequestId);
  });

  it('replaces a too-short request id with a generated UUID', async () => {
    const response = await get('/api/v1/__probe__/echo-request-id')
      .set('X-Request-Id', 'short')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.request_id).toMatch(UUID_PATTERN);
    expect(body.request_id).not.toBe('short');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('replaces an unsafe request id with a generated UUID', async () => {
    const response = await get('/api/v1/__probe__/echo-request-id')
      .set('X-Request-Id', 'bad request id')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.request_id).toMatch(UUID_PATTERN);
  });

  it('replaces an over-long request id with a generated UUID', async () => {
    const response = await get('/api/v1/__probe__/echo-request-id')
      .set('X-Request-Id', 'a'.repeat(200))
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.request_id).toMatch(UUID_PATTERN);
  });

  it('uses the same request id in the access log', async () => {
    const response = await get('/api/v1/__probe__/ok')
      .set('X-Request-Id', 'log-request-0001')
      .expect(200);

    const body = response.body as SuccessBody;
    const logEntry = await waitForLogEntry(
      ctx.logs,
      (entry) =>
        isHttpRequestLog(entry) && entry['request_id'] === body.request_id,
    );

    expect(logEntry).toBeDefined();
    expect(logEntry?.['request_id']).toBe('log-request-0001');
  });

  it('returns the request id header on error responses', async () => {
    const response = await get('/api/v1/__probe__/errors/404').expect(404);

    const body = response.body as ErrorBody;
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });
});
