import type { AppConfigService } from '../../src/common/config/config.service.js';

/** Test-only secrets. They are not production credentials. */
export const TEST_JWT_ACCESS_SECRET =
  'test-only-jwt-access-secret-0123456789abcdef';
export const TEST_REFRESH_TOKEN_PEPPER =
  'test-only-refresh-token-pepper-0123456789abcdef';
export const TEST_AUTH_JWT_ISSUER = 'studyontv-ai-test';
export const TEST_AUTH_JWT_AUDIENCE = 'studyontv-parent-test';
export const TEST_AUTH_ACCESS_TOKEN_TTL_SECONDS = 600;
export const TEST_AUTH_REFRESH_TOKEN_TTL_DAYS = 30;
export const TEST_AUTH_SESSION_TTL_DAYS = 30;

/**
 * Applies deterministic test-only auth configuration to process.env. Setup
 * files call this before application modules read configuration.
 */
export function applyTestAuthEnv(): void {
  process.env.JWT_ACCESS_SECRET = TEST_JWT_ACCESS_SECRET;
  process.env.REFRESH_TOKEN_PEPPER = TEST_REFRESH_TOKEN_PEPPER;
  process.env.AUTH_JWT_ISSUER = TEST_AUTH_JWT_ISSUER;
  process.env.AUTH_JWT_AUDIENCE = TEST_AUTH_JWT_AUDIENCE;
  process.env.AUTH_ACCESS_TOKEN_TTL_SECONDS = String(
    TEST_AUTH_ACCESS_TOKEN_TTL_SECONDS,
  );
  process.env.AUTH_REFRESH_TOKEN_TTL_DAYS = String(
    TEST_AUTH_REFRESH_TOKEN_TTL_DAYS,
  );
  process.env.AUTH_SESSION_TTL_DAYS = String(TEST_AUTH_SESSION_TTL_DAYS);
}

export interface AuthConfigOverrides {
  jwtAccessSecret?: string | undefined;
  refreshTokenPepper?: string | undefined;
  authAccessTokenTtlSeconds?: number;
  authRefreshTokenTtlDays?: number;
  authSessionTtlDays?: number;
  authJwtIssuer?: string;
  authJwtAudience?: string;
}

/** Minimal AppConfigService stub for service-level unit tests. */
export function createAuthConfig(
  overrides: AuthConfigOverrides = {},
): AppConfigService {
  return {
    jwtAccessSecret: TEST_JWT_ACCESS_SECRET,
    refreshTokenPepper: TEST_REFRESH_TOKEN_PEPPER,
    authAccessTokenTtlSeconds: TEST_AUTH_ACCESS_TOKEN_TTL_SECONDS,
    authRefreshTokenTtlDays: TEST_AUTH_REFRESH_TOKEN_TTL_DAYS,
    authSessionTtlDays: TEST_AUTH_SESSION_TTL_DAYS,
    authJwtIssuer: TEST_AUTH_JWT_ISSUER,
    authJwtAudience: TEST_AUTH_JWT_AUDIENCE,
    ...overrides,
  } as unknown as AppConfigService;
}
