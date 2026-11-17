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
  DEFAULT_PORT,
  NODE_ENVIRONMENTS,
  type NodeEnv,
} from './configuration.js';

/**
 * Environment variables validated at bootstrap.
 *
 * Only the values required to boot the HTTP server are mandatory. Credentials
 * for modules that are not implemented yet (database, Redis, WeChat, AI) may
 * stay empty and must not prevent the service from starting. When those
 * modules are enabled, their own conditional validation will be added.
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
  WECHAT_APP_ID?: string;

  @IsOptional()
  @IsString()
  WECHAT_APP_SECRET?: string;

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

  return instance;
}
