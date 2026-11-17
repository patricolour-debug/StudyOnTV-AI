import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { FamiliesModule } from '../../src/modules/families/families.module.js';
import { configureApp } from '../../src/app.setup.js';
import { JsonLogger } from '../../src/common/logging/json.logger.js';
import {
  WECHAT_AUTH_PROVIDER,
  type WeChatAuthProvider,
} from '../../src/modules/auth/wechat/wechat-auth.provider.js';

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

export interface CreateTestAppOptions {
  /** Replaces the real jscode2session provider in tests. */
  wechatProvider?: WeChatAuthProvider;
}

/**
 * Boots the full application module with the given test controllers and a
 * memory logger. The production application registers no controllers.
 */
export async function createTestApp(
  controllers: Type[],
  options: CreateTestAppOptions = {},
): Promise<TestAppContext> {
  const logs = new MemoryLogWriter();

  let builder = Test.createTestingModule({
    // FamiliesModule is imported explicitly so test-only controllers can
    // resolve its exported guard/service providers from the testing root.
    imports: [AppModule, FamiliesModule],
    controllers,
  })
    .overrideProvider(JsonLogger)
    .useValue(new JsonLogger(logs));

  if (options.wechatProvider) {
    builder = builder
      .overrideProvider(WECHAT_AUTH_PROVIDER)
      .useValue(options.wechatProvider);
  }

  const moduleRef = await builder.compile();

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
