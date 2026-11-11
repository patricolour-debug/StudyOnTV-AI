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

describe('Application bootstrap (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('instantiates the NestJS application', () => {
    expect(ctx.app).toBeDefined();
  });

  it('serves routes under the /api/v1 prefix', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/ok')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(body.code).toBe(0);
    expect(body.data).toEqual({ status: 'ok' });
  });

  it('does not serve routes outside the prefix', async () => {
    await request(ctx.app.getHttpServer() as App)
      .get('/__probe__/ok')
      .expect(404);
  });

  it('returns the request id header', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/ok')
      .expect(200);

    const body = response.body as SuccessBody;
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });
});
