import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { JsonLogger } from './json.logger.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';
import type { RequestWithContext } from './request-context.js';

class MemoryWriter {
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

class MockResponse extends EventEmitter {
  statusCode = 200;

  headersSent = false;
}

describe('RequestLoggingMiddleware', () => {
  it('logs method, path, status and duration on response finish', () => {
    const writer = new MemoryWriter();
    const middleware = new RequestLoggingMiddleware(new JsonLogger(writer));
    const request = {
      method: 'GET',
      originalUrl: '/api/v1/items?token=secret-token',
      url: '/api/v1/items?token=secret-token',
      path: '/api/v1/items',
      ip: '127.0.0.1',
      requestId: 'req-middleware-0001',
      body: { password: 'hunter2' },
    } as unknown as RequestWithContext;
    const response = new MockResponse();
    const next = vi.fn();

    middleware.use(request, response as unknown as Response, next);
    expect(next).toHaveBeenCalledOnce();

    response.statusCode = 201;
    response.emit('finish');

    const entry = writer.entries()[0];
    expect(entry).toBeDefined();
    expect(entry?.['context']).toBe('HTTP');
    expect(entry?.['request_id']).toBe('req-middleware-0001');
    expect(entry?.['method']).toBe('GET');
    expect(entry?.['path']).toBe('/api/v1/items');
    expect(entry?.['status_code']).toBe(201);
    expect(typeof entry?.['duration_ms']).toBe('number');
    expect(entry?.['duration_ms']).toBeGreaterThanOrEqual(0);

    const serialized = writer.lines.join('\n');
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('hunter2');
  });
});
