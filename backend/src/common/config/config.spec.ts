import { describe, expect, it } from 'vitest';
import {
  API_PREFIX_PATTERN,
  DEFAULT_API_PREFIX,
  DEFAULT_PORT,
} from './configuration.js';
import {
  EnvironmentValidationError,
  validateEnvironment,
} from './env.validation.js';

describe('validateEnvironment', () => {
  it('applies defaults for optional values', () => {
    const config = validateEnvironment({ NODE_ENV: 'test' });

    expect(config.NODE_ENV).toBe('test');
    expect(config.PORT).toBe(DEFAULT_PORT);
    expect(config.API_PREFIX).toBe(DEFAULT_API_PREFIX);
    expect(config.DATABASE_URL).toBeUndefined();
  });

  it('parses a valid PORT value', () => {
    expect(validateEnvironment({ NODE_ENV: 'test', PORT: '8080' }).PORT).toBe(
      8080,
    );
    expect(validateEnvironment({ NODE_ENV: 'test', PORT: '1' }).PORT).toBe(1);
    expect(validateEnvironment({ NODE_ENV: 'test', PORT: '65535' }).PORT).toBe(
      65535,
    );
  });

  it.each(['0', '65536', '12.5', 'not-a-number'])(
    'rejects the invalid PORT value "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({ NODE_ENV: 'test', PORT: value }),
      ).toThrow(EnvironmentValidationError);
      expect(() =>
        validateEnvironment({ NODE_ENV: 'test', PORT: value }),
      ).toThrow(/PORT/);
    },
  );

  it('normalizes API_PREFIX and accepts a valid prefix', () => {
    expect(
      validateEnvironment({ NODE_ENV: 'test', API_PREFIX: '/api/v1/' })
        .API_PREFIX,
    ).toBe('api/v1');
    expect(
      validateEnvironment({ NODE_ENV: 'test', API_PREFIX: 'v2' }).API_PREFIX,
    ).toBe('v2');
    expect(API_PREFIX_PATTERN.test('api/v1')).toBe(true);
  });

  it.each(['api//v1', 'api v1', '/', 'api/v1?x=1', 'api/v1#fragment'])(
    'rejects the invalid API_PREFIX value "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({ NODE_ENV: 'test', API_PREFIX: value }),
      ).toThrow(/API_PREFIX/);
    },
  );

  it('rejects an unsupported NODE_ENV', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'local' })).toThrow(
      /NODE_ENV/,
    );
  });

  it('rejects a missing NODE_ENV', () => {
    expect(() => validateEnvironment({})).toThrow(/NODE_ENV/);
  });

  it('does not block startup when optional credentials are empty', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      REDIS_HOST: '',
      REDIS_PORT: '',
      JWT_ACCESS_SECRET: '',
      JWT_REFRESH_SECRET: '',
      WECHAT_APP_ID: '',
      WECHAT_APP_SECRET: '',
      AI_PROVIDER: '',
      AI_API_KEY: '',
    });

    expect(config.DATABASE_URL).toBeUndefined();
    expect(config.WECHAT_APP_ID).toBeUndefined();
    expect(config.AI_API_KEY).toBeUndefined();
  });

  it('keeps non-empty optional values', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://localhost:5432/app',
      AI_PROVIDER: 'example-provider',
    });

    expect(config.DATABASE_URL).toBe('postgres://localhost:5432/app');
    expect(config.AI_PROVIDER).toBe('example-provider');
  });

  it('never echoes the invalid value in the error message', () => {
    const secret = 'super-secret-invalid-port-value';

    let message = '';
    try {
      validateEnvironment({ NODE_ENV: 'test', PORT: secret });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('PORT');
    expect(message).not.toContain(secret);
  });
});

describe('DATABASE_URL validation', () => {
  it('accepts valid PostgreSQL connection strings', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/studyontv_test',
    });
    expect(config.DATABASE_URL).toBe(
      'postgresql://user:pass@127.0.0.1:5432/studyontv_test',
    );

    expect(
      validateEnvironment({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgres://user:pass@localhost/app',
      }).DATABASE_URL,
    ).toBe('postgres://user:pass@localhost/app');
  });

  it.each(['mysql://user:pass@localhost/app', 'not-a-url', 'postgresql://'])(
    'rejects the invalid DATABASE_URL "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({ NODE_ENV: 'test', DATABASE_URL: value }),
      ).toThrow(/DATABASE_URL/);
    },
  );

  it.each(['production', 'staging'] as const)(
    'requires DATABASE_URL when NODE_ENV is %s',
    (nodeEnv) => {
      expect(() => validateEnvironment({ NODE_ENV: nodeEnv })).toThrow(
        /DATABASE_URL/,
      );

      expect(
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
        }).DATABASE_URL,
      ).toBe('postgresql://user:pass@db.internal:5432/app');
    },
  );

  it('allows a missing DATABASE_URL in development and test', () => {
    expect(
      validateEnvironment({ NODE_ENV: 'development' }).DATABASE_URL,
    ).toBeUndefined();
    expect(
      validateEnvironment({ NODE_ENV: 'test' }).DATABASE_URL,
    ).toBeUndefined();
  });

  it('does not echo credentials from an invalid DATABASE_URL', () => {
    let message = '';
    try {
      validateEnvironment({
        NODE_ENV: 'test',
        DATABASE_URL: 'mysql://admin:super-secret-password@db/app',
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('super-secret-password');
  });
});
