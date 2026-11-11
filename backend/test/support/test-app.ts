import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { JsonLogger } from '../../src/common/logging/json.logger.js';

/** In-memory log sink used to assert on structured log entries. */
export class MemoryLogWriter {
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

export interface TestAppContext {
  app: INestApplication;
  logs: MemoryLogWriter;
}

/**
 * Boots the full application module with the given test controllers and a
 * memory logger. The production application registers no controllers.
 */
export async function createTestApp(
  controllers: Type[],
): Promise<TestAppContext> {
  const logs = new MemoryLogWriter();

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers,
  })
    .overrideProvider(JsonLogger)
    .useValue(new JsonLogger(logs))
    .compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();

  return { app, logs };
}

export function isHttpRequestLog(entry: Record<string, unknown>): boolean {
  return entry['message'] === 'HTTP request completed';
}

export async function waitForLogEntry(
  logs: MemoryLogWriter,
  predicate: (entry: Record<string, unknown>) => boolean,
  timeoutMs = 1000,
): Promise<Record<string, unknown> | undefined> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const found = logs.entries().find(predicate);
    if (found) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  return undefined;
}
