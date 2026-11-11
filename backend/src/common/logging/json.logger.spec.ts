import { describe, expect, it } from 'vitest';
import { JsonLogger, type LogWriter } from './json.logger.js';
import { runWithRequestContext } from './request-context.js';

class MemoryWriter implements LogWriter {
  readonly lines: string[] = [];

  write(line: string): void {
    this.lines.push(line);
  }

  entry(index = 0): Record<string, unknown> {
    return JSON.parse(this.lines[index] ?? '{}') as Record<string, unknown>;
  }
}

describe('JsonLogger', () => {
  it('writes one JSON object per entry', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    logger.write('info', 'hello', 'Test', { answer: 42 });

    expect(writer.lines).toHaveLength(1);
    const entry = writer.entry();
    expect(entry['level']).toBe('info');
    expect(entry['context']).toBe('Test');
    expect(entry['message']).toBe('hello');
    expect(entry['answer']).toBe(42);
    expect(typeof entry['timestamp']).toBe('string');
  });

  it('adds the request id from the async context', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    runWithRequestContext('req-context-0001', () => {
      logger.write('info', 'inside request');
    });

    expect(writer.entry()['request_id']).toBe('req-context-0001');
  });

  it('prefers an explicit request id', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    runWithRequestContext('req-context-0001', () => {
      logger.write('info', 'inside request', 'Test', {
        request_id: 'explicit-request-0001',
      });
    });

    expect(writer.entry()['request_id']).toBe('explicit-request-0001');
  });

  it('sanitizes sensitive fields', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    logger.write('info', 'login', 'Test', {
      password: 'hunter2',
      authorization: 'Bearer abc.def.ghi',
      access_token: 'token-value',
    });

    const entry = writer.entry();
    expect(entry['password']).toBe('***');
    expect(entry['authorization']).toBe('***');
    expect(entry['access_token']).toBe('***');
  });

  it('sanitizes Nest-style error logs with stack traces', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    logger.error('boom', 'Error: boom password=hunter2', 'ExceptionFilter');

    const entry = writer.entry();
    expect(entry['level']).toBe('error');
    expect(entry['context']).toBe('ExceptionFilter');
    expect(String(entry['stack'])).not.toContain('hunter2');
  });

  it('prevents log injection through messages', () => {
    const writer = new MemoryWriter();
    const logger = new JsonLogger(writer);

    logger.write('info', 'line1\n{"level":"error"}');

    expect(writer.lines).toHaveLength(1);
    expect(writer.lines[0]?.trimEnd()).not.toContain('\n');
    expect(String(writer.entry()['message'])).not.toContain('\n');
  });
});
