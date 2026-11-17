/**
 * Configuration constants and types shared by the configuration module.
 */

export const DEFAULT_PORT = 3000;
export const DEFAULT_API_PREFIX = 'api/v1';

/** Environments the backend is allowed to run in. */
export const NODE_ENVIRONMENTS = [
  'development',
  'test',
  'staging',
  'production',
] as const;

export type NodeEnv = (typeof NODE_ENVIRONMENTS)[number];

/**
 * Route prefix rule: slash-separated segments, each starting with a letter or
 * digit and containing only `A-Z a-z 0-9 . _ ~ -`. No leading or trailing
 * slash and no empty segment.
 */
export const API_PREFIX_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9][A-Za-z0-9._~-]*)*$/;

/**
 * Environment files loaded at bootstrap, in decreasing precedence.
 * `process.env` still takes precedence over every file value.
 */
export const DEFAULT_ENV_FILE_PATHS = ['.env.local', '.env'];

/** Defaults for parent authentication sessions. */
export const DEFAULT_AUTH_ACCESS_TOKEN_TTL_SECONDS = 600;
export const DEFAULT_AUTH_REFRESH_TOKEN_TTL_DAYS = 30;
export const DEFAULT_AUTH_SESSION_TTL_DAYS = 30;
export const DEFAULT_AUTH_JWT_ISSUER = 'studyontv-ai';
export const DEFAULT_AUTH_JWT_AUDIENCE = 'studyontv-parent';

/** Minimum secret length expected for HMAC-SHA256 keys. */
export const AUTH_SECRET_MIN_LENGTH = 32;

/** Default timeout for WeChat jscode2session requests. */
export const DEFAULT_WECHAT_API_TIMEOUT_MS = 5000;

export const DEVICE_SECRET_MIN_LENGTH = 32;
export const DEFAULT_DEVICE_ACCESS_TOKEN_TTL_SECONDS = 600;
export const DEFAULT_DEVICE_REFRESH_TOKEN_TTL_DAYS = 30;
export const DEFAULT_DEVICE_PAIRING_TTL_MINUTES = 5;
export const DEFAULT_DEVICE_ONLINE_THRESHOLD_SECONDS = 180;
export const DEFAULT_DEVICE_PAIRING_MAX_ATTEMPTS = 10;
export const DEFAULT_DEVICE_JWT_ISSUER = 'studyontv-ai';
export const DEFAULT_DEVICE_JWT_AUDIENCE = 'studyontv-device';
