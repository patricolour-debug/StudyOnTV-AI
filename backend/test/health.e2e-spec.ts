import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProbeController } from './support/probe.controller.js';
import {
  createTestApp,
  waitForLogEntry,
  type TestAppContext,
} from './support/test-app.js';

interface LivenessBody {
  status: string;
  check: string;
  uptime_ms: number;
  request_id: string;
}

interface DatabaseHealthBody {
  status: string;
  check: string;
  checks: { database: { status: string; latency_ms?: number } };
  timestamp: string;
  request_id: string;
}

/**
 * HTTP e2e tests intentionally run without DATABASE_URL (see setup-env.ts),
 * so they verify liveness and the database-unavailable readiness path without
 * requiring PostgreSQL. The database-up path is covered by test:db.
 */
describe('Health endpoints (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('reports liveness without a database', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health/live')
      .expect(200);

    const body = response.body as LivenessBody;
    expect(body.status).toBe('ok');
    expect(body.check).toBe('liveness');
    expect(typeof body.uptime_ms).toBe('number');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('reports unified health failure when the database is not configured', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health')
      .expect(503);

    const body = response.body as DatabaseHealthBody;
    expect(body.status).toBe('error');
    expect(body.check).toBe('health');
    expect(body.checks.database.status).toBe('down');
    expect(typeof body.timestamp).toBe('string');
    expect(response.headers['x-request-id']).toBe(body.request_id);
    expect(body).not.toHaveProperty('code');

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('postgres://');
    expect(serialized).not.toContain('postgresql://');
    expect(serialized).not.toContain('DATABASE_URL');
    expect(serialized).not.toContain('ci_test_password');
  });

  it('logs the unified health failure with the request id', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health')
      .set('X-Request-Id', 'health-unified-request-0001')
      .expect(503);

    const body = response.body as DatabaseHealthBody;
    const entry = await waitForLogEntry(
      ctx.logs,
      (item) =>
        item['context'] === 'Health' &&
        item['request_id'] === 'health-unified-request-0001',
    );

    expect(entry).toBeDefined();
    expect(entry?.['check']).toBe('health');
    expect(entry?.['database_status']).toBe('down');
    expect(entry?.['request_id']).toBe(body.request_id);
  });

  it('reports readiness failure when the database is not configured', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health/ready')
      .expect(503);

    const body = response.body as DatabaseHealthBody;
    expect(body.status).toBe('error');
    expect(body.check).toBe('readiness');
    expect(body.checks.database.status).toBe('down');
    expect(response.headers['x-request-id']).toBe(body.request_id);
    expect(JSON.stringify(body)).not.toContain('postgres://');
    expect(JSON.stringify(body)).not.toContain('postgresql://');
  });

  it('logs the readiness failure with the request id', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health/ready')
      .set('X-Request-Id', 'health-log-request-0001')
      .expect(503);

    const body = response.body as DatabaseHealthBody;
    const entry = await waitForLogEntry(
      ctx.logs,
      (item) =>
        item['context'] === 'Health' &&
        item['request_id'] === 'health-log-request-0001',
    );

    expect(entry).toBeDefined();
    expect(entry?.['database_status']).toBe('down');
    expect(entry?.['request_id']).toBe(body.request_id);
  });
});
