import { plainToInstance, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
  type ValidationError,
} from 'class-validator';
import {
  API_PREFIX_PATTERN,
  AUTH_SECRET_MIN_LENGTH,
  DEFAULT_API_PREFIX,
  DEFAULT_AUTH_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_AUTH_JWT_AUDIENCE,
  DEFAULT_AUTH_JWT_ISSUER,
  DEFAULT_AUTH_REFRESH_TOKEN_TTL_DAYS,
  DEFAULT_AUTH_SESSION_TTL_DAYS,
  DEFAULT_DEVICE_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_DEVICE_JWT_AUDIENCE,
  DEFAULT_DEVICE_JWT_ISSUER,
  DEFAULT_DEVICE_ONLINE_THRESHOLD_SECONDS,
  DEFAULT_DEVICE_PAIRING_MAX_ATTEMPTS,
  DEFAULT_DEVICE_PAIRING_TTL_MINUTES,
  DEFAULT_DEVICE_REFRESH_TOKEN_TTL_DAYS,
  DEFAULT_PORT,
  DEFAULT_WECHAT_API_TIMEOUT_MS,
  DEVICE_SECRET_MIN_LENGTH,
  NODE_ENVIRONMENTS,
  type NodeEnv,
} from './configuration.js';

/**
 * Environment variables validated at bootstrap.
 *
 * Only values required to boot the HTTP server are mandatory. Database and
 * Redis credentials may stay empty in development/test. WeChat credentials may
 * also be empty there, but actual wechat-login operations fail closed; staging
 * and production require the complete WeChat configuration.
 */
export class EnvironmentVariables {
  @IsIn([...NODE_ENVIRONMENTS], {
    message: `NODE_ENV must be one of: ${NODE_ENVIRONMENTS.join(', ')}`,
  })
  NODE_ENV!: NodeEnv;

  @Type(() => Number)
  @IsInt({ message: 'PORT must be an integer' })
  @Min(1, { message: 'PORT must be greater than or equal to 1' })
  @Max(65535, { message: 'PORT must be less than or equal to 65535' })
  PORT: number = DEFAULT_PORT;

  @Matches(API_PREFIX_PATTERN, {
    message:
      'API_PREFIX must be a valid route prefix (for example "api/v1"), without leading, trailing or repeated slashes',
  })
  API_PREFIX: string = DEFAULT_API_PREFIX;

  @IsOptional()
  @IsString()
  @Matches(/^postgres(ql)?:\/\/\S+$/i, {
    message:
      'DATABASE_URL must be a valid PostgreSQL connection string (postgresql:// or postgres://)',
  })
  DATABASE_URL?: string;

  @IsOptional()
  @IsString()
  REDIS_HOST?: string;

  @IsOptional()
  @IsString()
  REDIS_PORT?: string;

  @IsOptional()
  @IsString()
  JWT_REFRESH_SECRET?: string;

  @IsOptional()
  @IsString()
  @MinLength(AUTH_SECRET_MIN_LENGTH, {
    message: `JWT_ACCESS_SECRET must be at least ${AUTH_SECRET_MIN_LENGTH} characters`,
  })
  JWT_ACCESS_SECRET?: string;

  @IsOptional()
  @IsString()
  @MinLength(AUTH_SECRET_MIN_LENGTH, {
    message: `REFRESH_TOKEN_PEPPER must be at least ${AUTH_SECRET_MIN_LENGTH} characters`,
  })
  REFRESH_TOKEN_PEPPER?: string;

  @Type(() => Number)
  @IsInt({ message: 'AUTH_ACCESS_TOKEN_TTL_SECONDS must be an integer' })
  @Min(60, {
    message:
      'AUTH_ACCESS_TOKEN_TTL_SECONDS must be greater than or equal to 60',
  })
  @Max(86400, {
    message:
      'AUTH_ACCESS_TOKEN_TTL_SECONDS must be less than or equal to 86400',
  })
  AUTH_ACCESS_TOKEN_TTL_SECONDS: number = DEFAULT_AUTH_ACCESS_TOKEN_TTL_SECONDS;

  @Type(() => Number)
  @IsInt({ message: 'AUTH_REFRESH_TOKEN_TTL_DAYS must be an integer' })
  @Min(1, {
    message: 'AUTH_REFRESH_TOKEN_TTL_DAYS must be greater than or equal to 1',
  })
  @Max(90, {
    message: 'AUTH_REFRESH_TOKEN_TTL_DAYS must be less than or equal to 90',
  })
  AUTH_REFRESH_TOKEN_TTL_DAYS: number = DEFAULT_AUTH_REFRESH_TOKEN_TTL_DAYS;

  @Type(() => Number)
  @IsInt({ message: 'AUTH_SESSION_TTL_DAYS must be an integer' })
  @Min(1, {
    message: 'AUTH_SESSION_TTL_DAYS must be greater than or equal to 1',
  })
  @Max(365, {
    message: 'AUTH_SESSION_TTL_DAYS must be less than or equal to 365',
  })
  AUTH_SESSION_TTL_DAYS: number = DEFAULT_AUTH_SESSION_TTL_DAYS;

  @IsString()
  @Length(1, 100, {
    message: 'AUTH_JWT_ISSUER must be between 1 and 100 characters',
  })
  AUTH_JWT_ISSUER: string = DEFAULT_AUTH_JWT_ISSUER;

  @IsString()
  @Length(1, 100, {
    message: 'AUTH_JWT_AUDIENCE must be between 1 and 100 characters',
  })
  AUTH_JWT_AUDIENCE: string = DEFAULT_AUTH_JWT_AUDIENCE;

  @IsOptional()
  @IsString()
  @Length(1, 128, {
    message: 'WECHAT_APP_ID must be between 1 and 128 characters',
  })
  @Matches(/^\S+$/, { message: 'WECHAT_APP_ID must not contain whitespace' })
  WECHAT_APP_ID?: string;

  @IsOptional()
  @IsString()
  @Length(1, 128, {
    message: 'WECHAT_APP_SECRET must be between 1 and 128 characters',
  })
  @Matches(/^\S+$/, {
    message: 'WECHAT_APP_SECRET must not contain whitespace',
  })
  WECHAT_APP_SECRET?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message:
      'WECHAT_ID_ENCRYPTION_KEY must be a base64url-encoded 32-byte key (43 characters)',
  })
  WECHAT_ID_ENCRYPTION_KEY?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, {
    message:
      'WECHAT_ID_ENCRYPTION_KEY_ID must be 1-64 characters using A-Z, a-z, 0-9, "_" or "-"',
  })
  WECHAT_ID_ENCRYPTION_KEY_ID?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message:
      'WECHAT_ID_HASH_PEPPER must be a base64url-encoded 32-byte key (43 characters)',
  })
  WECHAT_ID_HASH_PEPPER?: string;

  @Type(() => Number)
  @IsInt({ message: 'WECHAT_API_TIMEOUT_MS must be an integer' })
  @Min(1000, {
    message: 'WECHAT_API_TIMEOUT_MS must be greater than or equal to 1000',
  })
  @Max(15000, {
    message: 'WECHAT_API_TIMEOUT_MS must be less than or equal to 15000',
  })
  WECHAT_API_TIMEOUT_MS: number = DEFAULT_WECHAT_API_TIMEOUT_MS;

  @IsOptional()
  @IsString()
  @MinLength(DEVICE_SECRET_MIN_LENGTH, {
    message: `DEVICE_ACCESS_TOKEN_SECRET must be at least ${DEVICE_SECRET_MIN_LENGTH} characters`,
  })
  DEVICE_ACCESS_TOKEN_SECRET?: string;

  @IsOptional()
  @IsString()
  @MinLength(DEVICE_SECRET_MIN_LENGTH, {
    message: `DEVICE_REFRESH_TOKEN_PEPPER must be at least ${DEVICE_SECRET_MIN_LENGTH} characters`,
  })
  DEVICE_REFRESH_TOKEN_PEPPER?: string;

  @Type(() => Number)
  @IsInt({ message: 'DEVICE_ACCESS_TOKEN_TTL_SECONDS must be an integer' })
  @Min(60, {
    message:
      'DEVICE_ACCESS_TOKEN_TTL_SECONDS must be greater than or equal to 60',
  })
  @Max(3600, {
    message:
      'DEVICE_ACCESS_TOKEN_TTL_SECONDS must be less than or equal to 3600',
  })
  DEVICE_ACCESS_TOKEN_TTL_SECONDS: number =
    DEFAULT_DEVICE_ACCESS_TOKEN_TTL_SECONDS;

  @Type(() => Number)
  @IsInt({ message: 'DEVICE_REFRESH_TOKEN_TTL_DAYS must be an integer' })
  @Min(1, {
    message: 'DEVICE_REFRESH_TOKEN_TTL_DAYS must be greater than or equal to 1',
  })
  @Max(90, {
    message: 'DEVICE_REFRESH_TOKEN_TTL_DAYS must be less than or equal to 90',
  })
  DEVICE_REFRESH_TOKEN_TTL_DAYS: number = DEFAULT_DEVICE_REFRESH_TOKEN_TTL_DAYS;

  @Type(() => Number)
  @IsInt({ message: 'DEVICE_PAIRING_TTL_MINUTES must be an integer' })
  @Min(1, {
    message: 'DEVICE_PAIRING_TTL_MINUTES must be greater than or equal to 1',
  })
  @Max(15, {
    message: 'DEVICE_PAIRING_TTL_MINUTES must be less than or equal to 15',
  })
  DEVICE_PAIRING_TTL_MINUTES: number = DEFAULT_DEVICE_PAIRING_TTL_MINUTES;

  @Type(() => Number)
  @IsInt({ message: 'DEVICE_ONLINE_THRESHOLD_SECONDS must be an integer' })
  @Min(30, {
    message:
      'DEVICE_ONLINE_THRESHOLD_SECONDS must be greater than or equal to 30',
  })
  @Max(3600, {
    message:
      'DEVICE_ONLINE_THRESHOLD_SECONDS must be less than or equal to 3600',
  })
  DEVICE_ONLINE_THRESHOLD_SECONDS: number =
    DEFAULT_DEVICE_ONLINE_THRESHOLD_SECONDS;

  @Type(() => Number)
  @IsInt({ message: 'DEVICE_PAIRING_MAX_ATTEMPTS must be an integer' })
  @Min(3, {
    message: 'DEVICE_PAIRING_MAX_ATTEMPTS must be greater than or equal to 3',
  })
  @Max(20, {
    message: 'DEVICE_PAIRING_MAX_ATTEMPTS must be less than or equal to 20',
  })
  DEVICE_PAIRING_MAX_ATTEMPTS: number = DEFAULT_DEVICE_PAIRING_MAX_ATTEMPTS;

  @IsString()
  @Length(1, 100, {
    message: 'DEVICE_JWT_ISSUER must be between 1 and 100 characters',
  })
  DEVICE_JWT_ISSUER: string = DEFAULT_DEVICE_JWT_ISSUER;

  @IsString()
  @Length(1, 100, {
    message: 'DEVICE_JWT_AUDIENCE must be between 1 and 100 characters',
  })
  DEVICE_JWT_AUDIENCE: string = DEFAULT_DEVICE_JWT_AUDIENCE;

  @IsOptional()
  @IsString()
  AI_PROVIDER?: string;

  @IsOptional()
  @IsString()
  AI_API_KEY?: string;
}

export class EnvironmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvironmentValidationError';
  }
}

/** Values in `.env` are optional; blank values are treated as absent. */
function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeApiPrefix(value: unknown): string {
  const raw = optionalString(value);
  if (raw === undefined) {
    return DEFAULT_API_PREFIX;
  }
  return raw.replace(/^\/+|\/+$/g, '');
}

function formatValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): string[] {
  return errors.flatMap((error) => {
    const path = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;
    const own = error.constraints
      ? Object.values(error.constraints).map(
          (message) => `  - ${path}: ${message}`,
        )
      : [];
    return [...own, ...formatValidationErrors(error.children ?? [], path)];
  });
}

function decodeWechatIdentityKey(value: string, variable: string): Buffer {
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== 32) {
    throw new EnvironmentValidationError(
      `Invalid environment configuration:\n  - ${variable}: ${variable} must decode to exactly 32 bytes`,
    );
  }
  return decoded;
}

const BASE64URL_32_BYTE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Auth secrets are normally raw UTF-8 strings, but an operator may also supply
 * a 32-byte Base64URL string. Check both representations so reusing the same
 * key material cannot bypass separation checks.
 */
function decodeBase64Url32ByteKey(value: string): Buffer | undefined {
  if (!BASE64URL_32_BYTE_PATTERN.test(value)) {
    return undefined;
  }
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === 32 ? decoded : undefined;
}

function validateDeviceSecrets(instance: EnvironmentVariables): void {
  if (
    (instance.NODE_ENV === 'production' || instance.NODE_ENV === 'staging') &&
    (!instance.DEVICE_ACCESS_TOKEN_SECRET ||
      !instance.DEVICE_REFRESH_TOKEN_PEPPER)
  ) {
    const missing = [
      ['DEVICE_ACCESS_TOKEN_SECRET', instance.DEVICE_ACCESS_TOKEN_SECRET],
      ['DEVICE_REFRESH_TOKEN_PEPPER', instance.DEVICE_REFRESH_TOKEN_PEPPER],
    ]
      .filter(([, value]) => !value)
      .map(
        ([name]) =>
          `  - ${name}: ${name} is required when NODE_ENV is ${instance.NODE_ENV}`,
      );

    throw new EnvironmentValidationError(
      `Invalid environment configuration:\n${missing.join('\n')}`,
    );
  }

  const pairs: Array<[string, string | undefined]> = [
    ['JWT_ACCESS_SECRET', instance.JWT_ACCESS_SECRET],
    ['REFRESH_TOKEN_PEPPER', instance.REFRESH_TOKEN_PEPPER],
  ];

  if (
    instance.DEVICE_ACCESS_TOKEN_SECRET &&
    instance.DEVICE_REFRESH_TOKEN_PEPPER &&
    instance.DEVICE_ACCESS_TOKEN_SECRET === instance.DEVICE_REFRESH_TOKEN_PEPPER
  ) {
    throw new EnvironmentValidationError(
      'Invalid environment configuration:\n' +
        '  - DEVICE_REFRESH_TOKEN_PEPPER: DEVICE_REFRESH_TOKEN_PEPPER must be different from DEVICE_ACCESS_TOKEN_SECRET',
    );
  }

  for (const [deviceName, deviceSecret] of [
    ['DEVICE_ACCESS_TOKEN_SECRET', instance.DEVICE_ACCESS_TOKEN_SECRET],
    ['DEVICE_REFRESH_TOKEN_PEPPER', instance.DEVICE_REFRESH_TOKEN_PEPPER],
  ] as const) {
    if (!deviceSecret) {
      continue;
    }
    for (const [name, secret] of pairs) {
      if (secret && deviceSecret === secret) {
        throw new EnvironmentValidationError(
          'Invalid environment configuration:\n' +
            `  - ${deviceName}: ${deviceName} must be different from ${name}`,
        );
      }
    }
  }
}

function validateWechatIdentityKeys(instance: EnvironmentVariables): void {
  if (
    instance.WECHAT_ID_ENCRYPTION_KEY &&
    !instance.WECHAT_ID_ENCRYPTION_KEY_ID
  ) {
    throw new EnvironmentValidationError(
      'Invalid environment configuration:\n' +
        '  - WECHAT_ID_ENCRYPTION_KEY_ID: WECHAT_ID_ENCRYPTION_KEY_ID is required when WECHAT_ID_ENCRYPTION_KEY is set',
    );
  }

  const keys: Array<[string, Buffer]> = [];
  if (instance.WECHAT_ID_ENCRYPTION_KEY) {
    keys.push([
      'WECHAT_ID_ENCRYPTION_KEY',
      decodeWechatIdentityKey(
        instance.WECHAT_ID_ENCRYPTION_KEY,
        'WECHAT_ID_ENCRYPTION_KEY',
      ),
    ]);
  }
  if (instance.WECHAT_ID_HASH_PEPPER) {
    keys.push([
      'WECHAT_ID_HASH_PEPPER',
      decodeWechatIdentityKey(
        instance.WECHAT_ID_HASH_PEPPER,
        'WECHAT_ID_HASH_PEPPER',
      ),
    ]);
  }

  const [firstKey, secondKey] = keys;
  if (firstKey && secondKey && firstKey[1].equals(secondKey[1])) {
    throw new EnvironmentValidationError(
      'Invalid environment configuration:\n' +
        '  - WECHAT_ID_HASH_PEPPER: WECHAT_ID_HASH_PEPPER must be different from WECHAT_ID_ENCRYPTION_KEY',
    );
  }

  for (const [name, key] of keys) {
    for (const [secretName, secret] of [
      ['JWT_ACCESS_SECRET', instance.JWT_ACCESS_SECRET],
      ['REFRESH_TOKEN_PEPPER', instance.REFRESH_TOKEN_PEPPER],
    ] as const) {
      if (!secret) {
        continue;
      }

      const decodedSecret = decodeBase64Url32ByteKey(secret);
      if (
        key.equals(Buffer.from(secret, 'utf8')) ||
        (decodedSecret !== undefined && key.equals(decodedSecret))
      ) {
        throw new EnvironmentValidationError(
          'Invalid environment configuration:\n' +
            `  - ${name}: ${name} must be different from ${secretName}`,
        );
      }
    }
  }
}

/**
 * Normalizes and validates the environment configuration.
 *
 * Throws {@link EnvironmentValidationError} when a required value is missing or
 * invalid. Error messages only contain variable names and constraint text, so
 * secret values are never echoed back.
 */
export function validateEnvironment(
  raw: Record<string, unknown> = process.env,
): EnvironmentVariables {
  const candidate = {
    NODE_ENV: optionalString(raw.NODE_ENV),
    PORT: optionalString(raw.PORT) ?? DEFAULT_PORT,
    API_PREFIX: normalizeApiPrefix(raw.API_PREFIX),
    DATABASE_URL: optionalString(raw.DATABASE_URL),
    REDIS_HOST: optionalString(raw.REDIS_HOST),
    REDIS_PORT: optionalString(raw.REDIS_PORT),
    JWT_ACCESS_SECRET: optionalString(raw.JWT_ACCESS_SECRET),
    JWT_REFRESH_SECRET: optionalString(raw.JWT_REFRESH_SECRET),
    REFRESH_TOKEN_PEPPER: optionalString(raw.REFRESH_TOKEN_PEPPER),
    AUTH_ACCESS_TOKEN_TTL_SECONDS:
      optionalString(raw.AUTH_ACCESS_TOKEN_TTL_SECONDS) ??
      DEFAULT_AUTH_ACCESS_TOKEN_TTL_SECONDS,
    AUTH_REFRESH_TOKEN_TTL_DAYS:
      optionalString(raw.AUTH_REFRESH_TOKEN_TTL_DAYS) ??
      DEFAULT_AUTH_REFRESH_TOKEN_TTL_DAYS,
    AUTH_SESSION_TTL_DAYS:
      optionalString(raw.AUTH_SESSION_TTL_DAYS) ??
      DEFAULT_AUTH_SESSION_TTL_DAYS,
    AUTH_JWT_ISSUER:
      optionalString(raw.AUTH_JWT_ISSUER) ?? DEFAULT_AUTH_JWT_ISSUER,
    AUTH_JWT_AUDIENCE:
      optionalString(raw.AUTH_JWT_AUDIENCE) ?? DEFAULT_AUTH_JWT_AUDIENCE,
    WECHAT_APP_ID: optionalString(raw.WECHAT_APP_ID),
    WECHAT_APP_SECRET: optionalString(raw.WECHAT_APP_SECRET),
    WECHAT_ID_ENCRYPTION_KEY: optionalString(raw.WECHAT_ID_ENCRYPTION_KEY),
    WECHAT_ID_ENCRYPTION_KEY_ID: optionalString(
      raw.WECHAT_ID_ENCRYPTION_KEY_ID,
    ),
    WECHAT_ID_HASH_PEPPER: optionalString(raw.WECHAT_ID_HASH_PEPPER),
    WECHAT_API_TIMEOUT_MS:
      optionalString(raw.WECHAT_API_TIMEOUT_MS) ??
      DEFAULT_WECHAT_API_TIMEOUT_MS,
    DEVICE_ACCESS_TOKEN_SECRET: optionalString(raw.DEVICE_ACCESS_TOKEN_SECRET),
    DEVICE_REFRESH_TOKEN_PEPPER: optionalString(
      raw.DEVICE_REFRESH_TOKEN_PEPPER,
    ),
    DEVICE_ACCESS_TOKEN_TTL_SECONDS:
      optionalString(raw.DEVICE_ACCESS_TOKEN_TTL_SECONDS) ??
      DEFAULT_DEVICE_ACCESS_TOKEN_TTL_SECONDS,
    DEVICE_REFRESH_TOKEN_TTL_DAYS:
      optionalString(raw.DEVICE_REFRESH_TOKEN_TTL_DAYS) ??
      DEFAULT_DEVICE_REFRESH_TOKEN_TTL_DAYS,
    DEVICE_PAIRING_TTL_MINUTES:
      optionalString(raw.DEVICE_PAIRING_TTL_MINUTES) ??
      DEFAULT_DEVICE_PAIRING_TTL_MINUTES,
    DEVICE_ONLINE_THRESHOLD_SECONDS:
      optionalString(raw.DEVICE_ONLINE_THRESHOLD_SECONDS) ??
      DEFAULT_DEVICE_ONLINE_THRESHOLD_SECONDS,
    DEVICE_PAIRING_MAX_ATTEMPTS:
      optionalString(raw.DEVICE_PAIRING_MAX_ATTEMPTS) ??
      DEFAULT_DEVICE_PAIRING_MAX_ATTEMPTS,
    DEVICE_JWT_ISSUER:
      optionalString(raw.DEVICE_JWT_ISSUER) ?? DEFAULT_DEVICE_JWT_ISSUER,
    DEVICE_JWT_AUDIENCE:
      optionalString(raw.DEVICE_JWT_AUDIENCE) ?? DEFAULT_DEVICE_JWT_AUDIENCE,
    AI_PROVIDER: optionalString(raw.AI_PROVIDER),
    AI_API_KEY: optionalString(raw.AI_API_KEY),
  };

  const instance = plainToInstance(EnvironmentVariables, candidate, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(instance, {
    whitelist: true,
    forbidUnknownValues: false,
    validationError: { target: false, value: false },
  });

  if (errors.length > 0) {
    throw new EnvironmentValidationError(
      `Invalid environment configuration:\n${formatValidationErrors(errors).join('\n')}`,
    );
  }

  // The database is mandatory outside local development/test environments.
  // Empty credentials are otherwise allowed so that automated tests can boot
  // the application without a PostgreSQL instance.
  if (
    (instance.NODE_ENV === 'production' || instance.NODE_ENV === 'staging') &&
    !instance.DATABASE_URL
  ) {
    throw new EnvironmentValidationError(
      'Invalid environment configuration:\n' +
        '  - DATABASE_URL: DATABASE_URL is required when NODE_ENV is production or staging',
    );
  }

  if (instance.NODE_ENV === 'production' || instance.NODE_ENV === 'staging') {
    const missingAuthSecrets = [
      ['JWT_ACCESS_SECRET', instance.JWT_ACCESS_SECRET],
      ['REFRESH_TOKEN_PEPPER', instance.REFRESH_TOKEN_PEPPER],
    ]
      .filter(([, value]) => !value)
      .map(
        ([name]) =>
          `  - ${name}: ${name} is required when NODE_ENV is ${instance.NODE_ENV}`,
      );

    if (missingAuthSecrets.length > 0) {
      throw new EnvironmentValidationError(
        `Invalid environment configuration:\n${missingAuthSecrets.join('\n')}`,
      );
    }
  }

  if (
    instance.JWT_ACCESS_SECRET &&
    instance.REFRESH_TOKEN_PEPPER &&
    instance.JWT_ACCESS_SECRET === instance.REFRESH_TOKEN_PEPPER
  ) {
    throw new EnvironmentValidationError(
      'Invalid environment configuration:\n' +
        '  - REFRESH_TOKEN_PEPPER: REFRESH_TOKEN_PEPPER must be different from JWT_ACCESS_SECRET',
    );
  }

  if (
    (instance.NODE_ENV === 'production' || instance.NODE_ENV === 'staging') &&
    (!instance.WECHAT_APP_ID ||
      !instance.WECHAT_APP_SECRET ||
      !instance.WECHAT_ID_ENCRYPTION_KEY ||
      !instance.WECHAT_ID_ENCRYPTION_KEY_ID ||
      !instance.WECHAT_ID_HASH_PEPPER)
  ) {
    const missing = [
      ['WECHAT_APP_ID', instance.WECHAT_APP_ID],
      ['WECHAT_APP_SECRET', instance.WECHAT_APP_SECRET],
      ['WECHAT_ID_ENCRYPTION_KEY', instance.WECHAT_ID_ENCRYPTION_KEY],
      ['WECHAT_ID_ENCRYPTION_KEY_ID', instance.WECHAT_ID_ENCRYPTION_KEY_ID],
      ['WECHAT_ID_HASH_PEPPER', instance.WECHAT_ID_HASH_PEPPER],
    ]
      .filter(([, value]) => !value)
      .map(
        ([name]) =>
          `  - ${name}: ${name} is required when NODE_ENV is ${instance.NODE_ENV}`,
      );

    throw new EnvironmentValidationError(
      `Invalid environment configuration:\n${missing.join('\n')}`,
    );
  }

  validateWechatIdentityKeys(instance);
  validateDeviceSecrets(instance);

  return instance;
}
