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
