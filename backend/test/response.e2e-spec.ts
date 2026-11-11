import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProbeController } from './support/probe.controller.js';
import { createTestApp, type TestAppContext } from './support/test-app.js';

interface SuccessBody {
  code: number;
  message: string;
  data: unknown;
  request_id: string;
}

describe('Unified success response (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('wraps handler output in the unified envelope', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/ok')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.code).toBe(0);
    expect(body.message).toBe('success');
    expect(body.data).toEqual({ status: 'ok' });
    expect(typeof body.request_id).toBe('string');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('returns null data when the handler returns nothing', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/empty')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.code).toBe(0);
    expect(body.message).toBe('success');
    expect(body.data).toBeNull();
    expect(typeof body.request_id).toBe('string');
  });

  it('does not wrap an already valid envelope twice', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/enveloped')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.code).toBe(0);
    expect(body.data).toEqual({ value: 1 });
    expect(body.request_id).toBe(response.headers['x-request-id']);
    expect(body.request_id).not.toBe('stale-request-id');
  });

  it('leaves handlers marked with @SkipResponseWrap untouched', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/raw')
      .expect(200);

    expect(response.body as Record<string, unknown>).toEqual({ raw: true });
  });
});
