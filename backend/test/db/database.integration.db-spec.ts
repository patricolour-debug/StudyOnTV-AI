import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfigService } from '../../src/common/config/config.service.js';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { JsonLogger } from '../../src/common/logging/json.logger.js';
import { ProbeController } from '../support/probe.controller.js';
import {
  MemoryLogWriter,
  createTestApp,
  type TestAppContext,
} from '../support/test-app.js';
import {
  assertSafeTestDatabaseUrl,
  getTestDatabaseUrl,
} from './support/test-database.js';

interface ReadinessBody {
  status: string;
  check: string;
  checks: { database: { status: string; latency_ms?: number } };
  request_id: string;
}

describe('PostgreSQL integration', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let closed = false;

  beforeAll(async () => {
    // Defence in depth: re-validate the target database even though the setup
    // script already checked it.
    assertSafeTestDatabaseUrl(getTestDatabaseUrl());
    ctx = await createTestApp([ProbeController]);
    database = ctx.app.get(DatabaseService);
  });

  afterAll(async () => {
    if (ctx && !closed) {
      await ctx.app.close();
      closed = true;
    }
  });

  it('connects to the real test database', () => {
    expect(database.isConfigured).toBe(true);
    expect(database.isConnected).toBe(true);
  });

  it('has applied the baseline migration', async () => {
    const rows = await database.prisma.$queryRawUnsafe<
      { migration_name: string }[]
    >(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY started_at ASC',
    );

    expect(rows.map((row) => row.migration_name)).toContain(
      '20261111000000_init',
    );
  });

  it('can read and write through Prisma', async () => {
    await database.prisma.$executeRawUnsafe(
      'DROP TABLE IF EXISTS _be03_integration_probe',
    );

    try {
      await database.prisma.$executeRawUnsafe(
        'CREATE TABLE _be03_integration_probe (id serial PRIMARY KEY, value text NOT NULL)',
      );
      await database.prisma.$executeRawUnsafe(
        "INSERT INTO _be03_integration_probe (value) VALUES ('hello-be03')",
      );

      const rows = await database.prisma.$queryRawUnsafe<{ value: string }[]>(
        'SELECT value FROM _be03_integration_probe',
      );

      expect(rows).toEqual([{ value: 'hello-be03' }]);
    } finally {
      await database.prisma.$executeRawUnsafe(
        'DROP TABLE IF EXISTS _be03_integration_probe',
      );
    }
  });

  it('reports liveness', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health/live')
      .expect(200);

    const body = response.body as { status: string; check: string };
    expect(body.status).toBe('ok');
    expect(body.check).toBe('liveness');
  });

  it('reports readiness with the database up', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health/ready')
      .expect(200);

    const body = response.body as ReadinessBody;
    expect(body.status).toBe('ok');
    expect(body.checks.database.status).toBe('up');
    expect(typeof body.checks.database.latency_ms).toBe('number');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('reports unified health with the database up', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .get('/api/v1/health')
      .expect(200);

    const body = response.body as ReadinessBody;
    expect(body.status).toBe('ok');
    expect(body.check).toBe('health');
    expect(body.checks.database.status).toBe('up');
    expect(typeof body.checks.database.latency_ms).toBe('number');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('reports a failed database health check for an unreachable server', async () => {
    const config = {
      databaseUrl: 'postgresql://user:password@127.0.0.1:1/studyontv_test',
    } as unknown as AppConfigService;
    const logs = new MemoryLogWriter();
    const service = new DatabaseService(config, new JsonLogger(logs));

    const health = await service.checkHealth();

    expect(health.status).toBe('down');
    expect(health.reason).toBe('unreachable');
    expect(logs.lines.join('\n')).not.toContain('password');
    await service.onModuleDestroy();
  });

  it('releases the connection when the application closes', async () => {
    await ctx.app.close();
    closed = true;

    expect(database.isConnected).toBe(false);
    expect(
      ctx.logs
        .entries()
        .some((entry) => entry['message'] === 'PostgreSQL connection closed'),
    ).toBe(true);
  });
});
