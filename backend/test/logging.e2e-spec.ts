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

describe('Structured request logging (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('logs method, path, status, duration and request id', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/ok')
      .set('X-Request-Id', 'logging-request-0001')
      .expect(200);

    const entry = await waitForLogEntry(
      ctx.logs,
      (item) =>
        isHttpRequestLog(item) && item['request_id'] === 'logging-request-0001',
    );

    expect(entry).toBeDefined();
    expect(entry?.['level']).toBe('info');
    expect(entry?.['method']).toBe('GET');
    expect(entry?.['path']).toBe('/api/v1/__probe__/ok');
    expect(entry?.['status_code']).toBe(200);
    expect(typeof entry?.['duration_ms']).toBe('number');
    expect(entry?.['duration_ms']).toBeGreaterThanOrEqual(0);
    expect(typeof entry?.['timestamp']).toBe('string');

    const body = response.body as { request_id: string };
    expect(entry?.['request_id']).toBe(body.request_id);
  });

  it('does not log query strings or authorization headers', async () => {
    await request(ctx.app.getHttpServer() as App)
      .get(
        '/api/v1/__probe__/ok?access_token=super-secret-token&password=hunter2',
      )
      .set('Authorization', 'Bearer super-secret-bearer-token')
      .expect(200);

    const entry = await waitForLogEntry(
      ctx.logs,
      (item) =>
        isHttpRequestLog(item) && item['path'] === '/api/v1/__probe__/ok',
    );
    expect(entry).toBeDefined();

    const serialized = ctx.logs.lines.join('\n');
    expect(serialized).not.toContain('super-secret-token');
    expect(serialized).not.toContain('super-secret-bearer-token');
    expect(serialized).not.toContain('hunter2');
  });

  it('does not log request bodies', async () => {
    await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/__probe__/validate')
      .send({ password: 'hunter2', name: 'x' })
      .expect(400);

    const serialized = ctx.logs.lines.join('\n');
    expect(serialized).not.toContain('hunter2');
  });

  it('logs unhandled exceptions with the request id and sanitized details', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/__probe__/unhandled')
      .set('X-Request-Id', 'error-log-request-0001')
      .expect(500);

    const body = response.body as { request_id: string };
    const entry = await waitForLogEntry(
      ctx.logs,
      (item) =>
        item['context'] === 'ExceptionFilter' &&
        item['request_id'] === 'error-log-request-0001',
    );

    expect(entry).toBeDefined();
    expect(entry?.['status_code']).toBe(500);
    expect(entry?.['error_code']).toBe(50000);
    expect(entry?.['request_id']).toBe(body.request_id);

    const serialized = ctx.logs.lines.join('\n');
    expect(serialized).not.toContain('sk-test-not-a-real-key');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('postgres://admin:');
  });

  it('emits one valid JSON object per line', () => {
    expect(ctx.logs.lines.length).toBeGreaterThan(0);
    for (const line of ctx.logs.lines) {
      expect(() => JSON.parse(line) as unknown).not.toThrow();
      expect(line.trimEnd()).not.toContain('\n');
    }
  });
});
