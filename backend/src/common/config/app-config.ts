/**
 * Runtime configuration resolved from process environment variables.
 *
 * Only the values required to boot the HTTP server are handled in this
 * iteration. Database, Redis, WeChat and AI provider settings stay in
 * `.env.example` until their owning modules are implemented.
 */

export const DEFAULT_PORT = 3000;
export const DEFAULT_API_PREFIX = 'api/v1';

const MIN_PORT = 1;
const MAX_PORT = 65535;

export function getPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.PORT?.trim();
  if (!raw) {
    return DEFAULT_PORT;
  }

  const port = Number(raw);
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new Error(
      `Invalid PORT "${raw}": expected an integer between ${MIN_PORT} and ${MAX_PORT}.`,
    );
  }

  return port;
}

export function getApiPrefix(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.API_PREFIX?.trim() || DEFAULT_API_PREFIX).replace(
    /^\/+|\/+$/g,
    '',
  );

  if (!raw) {
    throw new Error('Invalid API_PREFIX: the value must not be empty.');
  }

  return raw;
}
