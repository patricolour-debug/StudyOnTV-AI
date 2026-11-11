import { describe, expect, it } from 'vitest';
import {
  isSensitiveKey,
  sanitizeForLogging,
  sanitizeString,
} from './sensitive-data.js';

describe('isSensitiveKey', () => {
  it.each([
    'Authorization',
    'authorization',
    'password',
    'access_token',
    'refreshToken',
    'code',
    'wx_code',
    'wechat_code',
    'app_secret',
    'apiKey',
    'api_key',
    'DATABASE_URL',
    'device_credential',
  ])('treats "%s" as sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(['method', 'path', 'status_code', 'duration_ms', 'error_code'])(
    'keeps "%s"',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe('sanitizeForLogging', () => {
  it('masks sensitive object keys', () => {
    const sanitized = sanitizeForLogging({
      authorization: 'Bearer abc.def.ghi',
      password: 'hunter2',
      access_token: 'access-token-value',
      refresh_token: 'refresh-token-value',
      code: 'wechat-code-value',
      app_secret: 'app-secret-value',
      apiKey: 'api-key-value',
      DATABASE_URL: 'postgres://admin:secret@db/app',
      method: 'GET',
    }) as Record<string, unknown>;

    expect(sanitized['authorization']).toBe('***');
    expect(sanitized['password']).toBe('***');
    expect(sanitized['access_token']).toBe('***');
    expect(sanitized['refresh_token']).toBe('***');
    expect(sanitized['code']).toBe('***');
    expect(sanitized['app_secret']).toBe('***');
    expect(sanitized['apiKey']).toBe('***');
    expect(sanitized['DATABASE_URL']).toBe('***');
    expect(sanitized['method']).toBe('GET');
  });

  it('masks nested and array values', () => {
    const sanitized = sanitizeForLogging({
      family: {
        children: [{ nickname: 'Alice', password: 'hunter2' }],
      },
    }) as { family: { children: Record<string, unknown>[] } };

    expect(sanitized.family.children[0]?.['nickname']).toBe('Alice');
    expect(sanitized.family.children[0]?.['password']).toBe('***');
  });

  it('masks secrets embedded in strings', () => {
    const sanitized = sanitizeString(
      'Authorization: Bearer abc.def.ghi password=hunter2 ' +
        'postgres://admin:secret@db.internal:5432/app ' +
        'sk-test-not-a-real-key ' +
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123',
    );

    expect(sanitized).not.toContain('abc.def.ghi');
    expect(sanitized).not.toContain('hunter2');
    expect(sanitized).not.toContain('secret@db.internal');
    expect(sanitized).not.toContain('sk-test-not-a-real-key');
    expect(sanitized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(sanitized).toContain('Bearer ***');
    expect(sanitized).toContain('sk-***');
    expect(sanitized).toContain('[REDACTED_JWT]');
  });

  it('strips control characters to prevent log injection', () => {
    const sanitized = sanitizeForLogging({
      message: 'first line\n{"level":"error","message":"forged"}\r\nnext',
    }) as Record<string, unknown>;

    expect(sanitized['message']).not.toContain('\n');
    expect(sanitized['message']).not.toContain('\r');
  });

  it('handles circular references', () => {
    const value: Record<string, unknown> = { name: 'root' };
    value['self'] = value;

    const sanitized = sanitizeForLogging(value) as Record<string, unknown>;
    expect(sanitized['name']).toBe('root');
    expect(sanitized['self']).toBe('[Circular]');
  });

  it('truncates deeply nested values', () => {
    const nested = { a: { b: { c: { d: { e: { f: { g: 'deep' } } } } } } };
    const sanitized = JSON.stringify(sanitizeForLogging(nested));
    expect(sanitized).toContain('[Truncated]');
  });

  it('converts Error instances without exposing stacks', () => {
    const error = new Error('failure with password=hunter2');
    const sanitized = sanitizeForLogging(error) as Record<string, unknown>;

    expect(sanitized['name']).toBe('Error');
    expect(String(sanitized['message'])).not.toContain('hunter2');
  });
});
