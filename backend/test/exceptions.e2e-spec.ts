import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProbeController } from './support/probe.controller.js';
import { createTestApp, type TestAppContext } from './support/test-app.js';

interface ErrorBody {
  code: number;
  message: string;
  details?: unknown;
  request_id: string;
}

describe('Unified exception handling (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const cases: { status: number; code: number; message: string }[] = [
    { status: 400, code: 40000, message: 'bad request' },
    { status: 401, code: 40100, message: 'unauthorized' },
    { status: 403, code: 40300, message: 'forbidden' },
    { status: 404, code: 40400, message: 'missing' },
    { status: 409, code: 40900, message: 'conflict' },
    { status: 422, code: 42200, message: 'invalid' },
    { status: 429, code: 42900, message: 'too many requests' },
  ];

  it.each(cases)(
    'maps HTTP $status to error code $code',
    async ({ status, code, message }) => {
      const response = await request(ctx.app.getHttpServer() as App)
        .get(`/api/v1/__probe__/errors/${status}`)
        .expect(status);

      const body = response.body as ErrorBody;
      expect(body.code).toBe(code);
      expect(body.message).toBe(message);
      expect(typeof body.request_id).toBe('string');
      expect(response.headers['x-request-id']).toBe(body.request_id);
      expect(body).not.toHaveProperty('stack');
    },
  );

  it('returns a unified 404 for unknown API routes', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/does-not-exist')
      .expect(404);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(40400);
    expect(typeof body.request_id).toBe('string');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('includes safe business details for AppException', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/business-error')
      .expect(422);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(42200);
    expect(body.message).toBe('业务校验失败');
    expect(body.details).toEqual([
      { field: 'answer', message: '答案格式不正确' },
    ]);
  });

  it('returns a generic 500 for unhandled errors without leaking details', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/unhandled')
      .expect(500);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(50000);
    expect(body.message).toBe('服务器内部错误');
    expect(typeof body.request_id).toBe('string');
    expect(body).not.toHaveProperty('stack');

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('sk-test-not-a-real-key');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('postgres://');
    expect(serialized).not.toContain('database failure');
    expect(serialized).not.toContain('/Users/');
  });

  it('does not expose the message of an internal HttpException', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/errors/500')
      .expect(500);

    const body = response.body as ErrorBody;
    expect(body.message).toBe('服务器内部错误');
    expect(JSON.stringify(body)).not.toContain('sk-test-not-a-real-key');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });
});
