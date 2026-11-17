import { describe, expect, it } from 'vitest';
import {
  API_PREFIX_PATTERN,
  DEFAULT_API_PREFIX,
  DEFAULT_PORT,
} from './configuration.js';
import {
  TEST_WECHAT_APP_ID,
  TEST_WECHAT_APP_SECRET,
  TEST_WECHAT_ENCRYPTION_KEY,
  TEST_WECHAT_ENCRYPTION_KEY_ID,
  TEST_WECHAT_ID_HASH_PEPPER,
} from '../../../test/support/auth-test-config.js';
import {
  EnvironmentValidationError,
  validateEnvironment,
} from './env.validation.js';

const validWechatConfig = {
  WECHAT_APP_ID: TEST_WECHAT_APP_ID,
  WECHAT_APP_SECRET: TEST_WECHAT_APP_SECRET,
  WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
  WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
  WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
};

const validDeviceConfig = {
  DEVICE_ACCESS_TOKEN_SECRET: 'd'.repeat(32),
  DEVICE_REFRESH_TOKEN_PEPPER: 'e'.repeat(32),
};

function validationMessage(input: Record<string, unknown>): string {
  try {
    validateEnvironment(input);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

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
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
          ...validWechatConfig,
          ...validDeviceConfig,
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

describe('parent auth configuration', () => {
  const accessSecret = 'a'.repeat(32);
  const pepper = 'b'.repeat(32);

  it('applies safe defaults for TTLs, issuer and audience', () => {
    const config = validateEnvironment({ NODE_ENV: 'test' });

    expect(config.JWT_ACCESS_SECRET).toBeUndefined();
    expect(config.REFRESH_TOKEN_PEPPER).toBeUndefined();
    expect(config.AUTH_ACCESS_TOKEN_TTL_SECONDS).toBe(600);
    expect(config.AUTH_REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(config.AUTH_SESSION_TTL_DAYS).toBe(30);
    expect(config.AUTH_JWT_ISSUER).toBe('studyontv-ai');
    expect(config.AUTH_JWT_AUDIENCE).toBe('studyontv-parent');
  });

  it('accepts explicit auth values', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: accessSecret,
      REFRESH_TOKEN_PEPPER: pepper,
      AUTH_ACCESS_TOKEN_TTL_SECONDS: '900',
      AUTH_REFRESH_TOKEN_TTL_DAYS: '14',
      AUTH_SESSION_TTL_DAYS: '60',
      AUTH_JWT_ISSUER: 'custom-issuer',
      AUTH_JWT_AUDIENCE: 'custom-audience',
    });

    expect(config.JWT_ACCESS_SECRET).toBe(accessSecret);
    expect(config.REFRESH_TOKEN_PEPPER).toBe(pepper);
    expect(config.AUTH_ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(config.AUTH_REFRESH_TOKEN_TTL_DAYS).toBe(14);
    expect(config.AUTH_SESSION_TTL_DAYS).toBe(60);
    expect(config.AUTH_JWT_ISSUER).toBe('custom-issuer');
    expect(config.AUTH_JWT_AUDIENCE).toBe('custom-audience');
  });

  it.each(['59', '86401', '1.5', 'not-a-number'])(
    'rejects the invalid access-token TTL "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'test',
          AUTH_ACCESS_TOKEN_TTL_SECONDS: value,
        }),
      ).toThrow(/AUTH_ACCESS_TOKEN_TTL_SECONDS/);
    },
  );

  it.each(['0', '91', '1.5'])(
    'rejects the invalid refresh-token TTL "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'test',
          AUTH_REFRESH_TOKEN_TTL_DAYS: value,
        }),
      ).toThrow(/AUTH_REFRESH_TOKEN_TTL_DAYS/);
    },
  );

  it.each(['0', '366'])('rejects the invalid session TTL "%s"', (value) => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        AUTH_SESSION_TTL_DAYS: value,
      }),
    ).toThrow(/AUTH_SESSION_TTL_DAYS/);
  });

  it('rejects short auth secrets without echoing their values', () => {
    const shortSecret = 'short-secret-value';
    let message = '';

    try {
      validateEnvironment({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: shortSecret,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).not.toContain(shortSecret);
  });

  it.each(['production', 'staging'] as const)(
    'requires both auth secrets when NODE_ENV is %s',
    (nodeEnv) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
        }),
      ).toThrow(/JWT_ACCESS_SECRET.*REFRESH_TOKEN_PEPPER|REFRESH_TOKEN_PEPPER/);

      expect(
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
          JWT_ACCESS_SECRET: accessSecret,
          REFRESH_TOKEN_PEPPER: pepper,
          ...validWechatConfig,
          ...validDeviceConfig,
        }).JWT_ACCESS_SECRET,
      ).toBe(accessSecret);
    },
  );

  it('rejects identical JWT secret and refresh-token pepper', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: accessSecret,
        REFRESH_TOKEN_PEPPER: accessSecret,
      }),
    ).toThrow(/different from JWT_ACCESS_SECRET/);
  });

  it('allows missing secrets in development and test', () => {
    expect(
      validateEnvironment({ NODE_ENV: 'development' }).JWT_ACCESS_SECRET,
    ).toBeUndefined();
    expect(
      validateEnvironment({ NODE_ENV: 'test' }).REFRESH_TOKEN_PEPPER,
    ).toBeUndefined();
  });
});

describe('WeChat configuration', () => {
  it('applies a safe default timeout and leaves credentials optional in test', () => {
    const config = validateEnvironment({ NODE_ENV: 'test' });

    expect(config.WECHAT_APP_ID).toBeUndefined();
    expect(config.WECHAT_APP_SECRET).toBeUndefined();
    expect(config.WECHAT_ID_ENCRYPTION_KEY).toBeUndefined();
    expect(config.WECHAT_ID_ENCRYPTION_KEY_ID).toBeUndefined();
    expect(config.WECHAT_ID_HASH_PEPPER).toBeUndefined();
    expect(config.WECHAT_API_TIMEOUT_MS).toBe(5000);
  });

  it('accepts a complete WeChat configuration', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      ...validWechatConfig,
      WECHAT_API_TIMEOUT_MS: '8000',
    });

    expect(config.WECHAT_APP_ID).toBe(TEST_WECHAT_APP_ID);
    expect(config.WECHAT_ID_ENCRYPTION_KEY).toBe(TEST_WECHAT_ENCRYPTION_KEY);
    expect(config.WECHAT_ID_HASH_PEPPER).toBe(TEST_WECHAT_ID_HASH_PEPPER);
    expect(config.WECHAT_API_TIMEOUT_MS).toBe(8000);
  });

  it.each(['999', '15001', '1.5', 'not-a-number'])(
    'rejects the invalid WeChat timeout "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'test',
          WECHAT_API_TIMEOUT_MS: value,
        }),
      ).toThrow(/WECHAT_API_TIMEOUT_MS/);
    },
  );

  it('rejects malformed encryption keys and key IDs', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_ID_ENCRYPTION_KEY: 'short',
      }),
    ).toThrow(/WECHAT_ID_ENCRYPTION_KEY/);

    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
        WECHAT_ID_ENCRYPTION_KEY_ID: 'bad key id!',
      }),
    ).toThrow(/WECHAT_ID_ENCRYPTION_KEY_ID/);

    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
        WECHAT_ID_ENCRYPTION_KEY_ID: '',
      }),
    ).toThrow(/WECHAT_ID_ENCRYPTION_KEY_ID/);
  });

  it('rejects identical encryption key and hash pepper', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
        WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
        WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ENCRYPTION_KEY,
      }),
    ).toThrow(/different from WECHAT_ID_ENCRYPTION_KEY/);
  });

  it('rejects an encryption/HMAC key equal to an auth secret', () => {
    const jwtSecret = 'a'.repeat(32);
    const encodedJwtSecret = Buffer.from(jwtSecret, 'utf8').toString(
      'base64url',
    );

    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: jwtSecret,
        WECHAT_ID_ENCRYPTION_KEY: encodedJwtSecret,
        WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
        WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
      }),
    ).toThrow(/different from JWT_ACCESS_SECRET/);
  });

  it('rejects a Base64URL encryption key reused as JWT_ACCESS_SECRET', () => {
    const message = validationMessage({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
      WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
    });

    expect(message).toMatch(/WECHAT_ID_ENCRYPTION_KEY.*JWT_ACCESS_SECRET/);
    expect(message).not.toContain(TEST_WECHAT_ENCRYPTION_KEY);
  });

  it('rejects a Base64URL HMAC pepper reused as JWT_ACCESS_SECRET', () => {
    const message = validationMessage({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: TEST_WECHAT_ID_HASH_PEPPER,
      WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
      WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
    });

    expect(message).toMatch(/WECHAT_ID_HASH_PEPPER.*JWT_ACCESS_SECRET/);
    expect(message).not.toContain(TEST_WECHAT_ID_HASH_PEPPER);
  });

  it('rejects a Base64URL encryption key reused as REFRESH_TOKEN_PEPPER', () => {
    const message = validationMessage({
      NODE_ENV: 'test',
      REFRESH_TOKEN_PEPPER: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
      WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
    });

    expect(message).toMatch(/WECHAT_ID_ENCRYPTION_KEY.*REFRESH_TOKEN_PEPPER/);
    expect(message).not.toContain(TEST_WECHAT_ENCRYPTION_KEY);
  });

  it('rejects a Base64URL HMAC pepper reused as REFRESH_TOKEN_PEPPER', () => {
    const message = validationMessage({
      NODE_ENV: 'test',
      REFRESH_TOKEN_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
      WECHAT_ID_ENCRYPTION_KEY: TEST_WECHAT_ENCRYPTION_KEY,
      WECHAT_ID_ENCRYPTION_KEY_ID: TEST_WECHAT_ENCRYPTION_KEY_ID,
      WECHAT_ID_HASH_PEPPER: TEST_WECHAT_ID_HASH_PEPPER,
    });

    expect(message).toMatch(/WECHAT_ID_HASH_PEPPER.*REFRESH_TOKEN_PEPPER/);
    expect(message).not.toContain(TEST_WECHAT_ID_HASH_PEPPER);
  });

  it('accepts independent WeChat and auth key material', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
        ...validWechatConfig,
      }),
    ).not.toThrow();
  });

  it('rejects whitespace in AppID/AppSecret', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_APP_ID: 'wx app id',
      }),
    ).toThrow(/WECHAT_APP_ID/);
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        WECHAT_APP_SECRET: 'secret with space',
      }),
    ).toThrow(/WECHAT_APP_SECRET/);
  });

  it.each(['production', 'staging'] as const)(
    'requires complete WeChat configuration when NODE_ENV is %s',
    (nodeEnv) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
          ...validWechatConfig,
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
          ...validDeviceConfig,
        }),
      ).not.toThrow();

      expect(() =>
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
        }),
      ).toThrow(/WECHAT_APP_ID/);
    },
  );
});

describe('device configuration', () => {
  it('applies safe defaults and leaves device secrets optional in test', () => {
    const config = validateEnvironment({ NODE_ENV: 'test' });

    expect(config.DEVICE_ACCESS_TOKEN_SECRET).toBeUndefined();
    expect(config.DEVICE_REFRESH_TOKEN_PEPPER).toBeUndefined();
    expect(config.DEVICE_ACCESS_TOKEN_TTL_SECONDS).toBe(600);
    expect(config.DEVICE_REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(config.DEVICE_PAIRING_TTL_MINUTES).toBe(5);
    expect(config.DEVICE_ONLINE_THRESHOLD_SECONDS).toBe(180);
    expect(config.DEVICE_PAIRING_MAX_ATTEMPTS).toBe(10);
    expect(config.DEVICE_JWT_ISSUER).toBe('studyontv-ai');
    expect(config.DEVICE_JWT_AUDIENCE).toBe('studyontv-device');
  });

  it('accepts explicit device settings', () => {
    const config = validateEnvironment({
      NODE_ENV: 'test',
      ...validDeviceConfig,
      DEVICE_ACCESS_TOKEN_TTL_SECONDS: '900',
      DEVICE_REFRESH_TOKEN_TTL_DAYS: '14',
      DEVICE_PAIRING_TTL_MINUTES: '10',
      DEVICE_ONLINE_THRESHOLD_SECONDS: '120',
      DEVICE_PAIRING_MAX_ATTEMPTS: '5',
    });

    expect(config.DEVICE_ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(config.DEVICE_REFRESH_TOKEN_TTL_DAYS).toBe(14);
    expect(config.DEVICE_PAIRING_TTL_MINUTES).toBe(10);
    expect(config.DEVICE_ONLINE_THRESHOLD_SECONDS).toBe(120);
    expect(config.DEVICE_PAIRING_MAX_ATTEMPTS).toBe(5);
  });

  it.each(['59', '3601', '1.5', 'nope'])(
    'rejects invalid device access TTL "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'test',
          DEVICE_ACCESS_TOKEN_TTL_SECONDS: value,
        }),
      ).toThrow(/DEVICE_ACCESS_TOKEN_TTL_SECONDS/);
    },
  );

  it.each(['0', '91', '1.5'])(
    'rejects invalid device refresh TTL "%s"',
    (value) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'test',
          DEVICE_REFRESH_TOKEN_TTL_DAYS: value,
        }),
      ).toThrow(/DEVICE_REFRESH_TOKEN_TTL_DAYS/);
    },
  );

  it.each(['0', '16', '1.5'])('rejects invalid pairing TTL "%s"', (value) => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        DEVICE_PAIRING_TTL_MINUTES: value,
      }),
    ).toThrow(/DEVICE_PAIRING_TTL_MINUTES/);
  });

  it('rejects identical device secrets or reuse of parent secrets', () => {
    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        ...validDeviceConfig,
        DEVICE_REFRESH_TOKEN_PEPPER:
          validDeviceConfig.DEVICE_ACCESS_TOKEN_SECRET,
      }),
    ).toThrow(/different from DEVICE_ACCESS_TOKEN_SECRET/);

    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        ...validDeviceConfig,
        JWT_ACCESS_SECRET: validDeviceConfig.DEVICE_ACCESS_TOKEN_SECRET,
      }),
    ).toThrow(/different from JWT_ACCESS_SECRET/);

    expect(() =>
      validateEnvironment({
        NODE_ENV: 'test',
        ...validDeviceConfig,
        REFRESH_TOKEN_PEPPER: validDeviceConfig.DEVICE_REFRESH_TOKEN_PEPPER,
      }),
    ).toThrow(/different from REFRESH_TOKEN_PEPPER/);
  });

  it.each(['production', 'staging'] as const)(
    'requires device secrets when NODE_ENV is %s',
    (nodeEnv) => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
          ...validWechatConfig,
        }),
      ).toThrow(/DEVICE_ACCESS_TOKEN_SECRET/);

      expect(() =>
        validateEnvironment({
          NODE_ENV: nodeEnv,
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/app',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          REFRESH_TOKEN_PEPPER: 'b'.repeat(32),
          ...validWechatConfig,
          ...validDeviceConfig,
        }),
      ).not.toThrow();
    },
  );
});
