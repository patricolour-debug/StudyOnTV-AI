import { describe, expect, it } from 'vitest';
import type { AppConfigService } from '../config/config.service.js';
import { JsonLogger, type LogWriter } from '../logging/json.logger.js';
import { DatabaseService, parseDatabaseUrl } from './database.service.js';

class MemoryWriter implements LogWriter {
  readonly lines: string[] = [];

  write(line: string): void {
    this.lines.push(line);
  }

  entries(): Record<string, unknown>[] {
    return this.lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
  }
}

function createService(databaseUrl?: string): {
  service: DatabaseService;
  writer: MemoryWriter;
} {
  const writer = new MemoryWriter();
  const config = { databaseUrl } as unknown as AppConfigService;
  return {
    service: new DatabaseService(config, new JsonLogger(writer)),
    writer,
  };
}

describe('parseDatabaseUrl', () => {
  it('extracts and removes the schema parameter', () => {
    const parsed = parseDatabaseUrl(
      'postgresql://user:pass@127.0.0.1:5432/app?schema=tenant&sslmode=disable',
    );

    expect(parsed.schema).toBe('tenant');
    expect(parsed.connectionString).not.toContain('schema=');
    expect(parsed.connectionString).toContain('sslmode=disable');
  });

  it('defaults to the public schema', () => {
    expect(
      parseDatabaseUrl('postgresql://user:pass@127.0.0.1:5432/app').schema,
    ).toBe('public');
  });
});

describe('DatabaseService without DATABASE_URL', () => {
  it('starts in a disabled state and reports readiness failure', async () => {
    const { service, writer } = createService();

    await service.onModuleInit();
    await expect(service.checkHealth()).resolves.toEqual({
      status: 'down',
      reason: 'not_configured',
    });
    expect(() => service.prisma).toThrow(/DATABASE_URL/);
    expect(service.isConfigured).toBe(false);
    expect(service.isConnected).toBe(false);
    expect(
      writer
        .entries()
        .some((entry) => String(entry['message']).includes('DATABASE_URL')),
    ).toBe(true);

    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
  });
});

describe('DatabaseService connection failures', () => {
  it('fails startup when the configured database is unreachable', async () => {
    const { service, writer } = createService(
      'postgresql://user:super-secret-password@127.0.0.1:1/studyontv_test',
    );

    let message = '';
    try {
      await service.onModuleInit();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('Unable to connect to PostgreSQL');
    expect(message).not.toContain('super-secret-password');
    expect(
      writer
        .entries()
        .some((entry) =>
          String(entry['message']).includes('connection failed'),
        ),
    ).toBe(true);

    await service.onModuleDestroy();
  });

  it('reports an unreachable database from the health check', async () => {
    const { service } = createService(
      'postgresql://user:password@127.0.0.1:1/studyontv_test',
    );

    const health = await service.checkHealth();

    expect(health.status).toBe('down');
    expect(health.reason).toBe('unreachable');
    await service.onModuleDestroy();
  });
});
