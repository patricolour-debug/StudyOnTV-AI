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

/** WeChat test-only values; no real credentials are used in tests. */
export const TEST_WECHAT_APP_ID = 'wx-test-app-id';
export const TEST_WECHAT_APP_SECRET = 'test-only-wechat-app-secret';
export const TEST_WECHAT_ENCRYPTION_KEY =
  'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE';
export const TEST_WECHAT_ENCRYPTION_KEY_ID = 'test-key-1';
export const TEST_WECHAT_ID_HASH_PEPPER =
  'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI';
export const TEST_WECHAT_ALTERNATE_ENCRYPTION_KEY =
  'AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM';
export const TEST_WECHAT_API_TIMEOUT_MS = 5000;

/** Device test-only values; no production credentials. */
export const TEST_DEVICE_ACCESS_TOKEN_SECRET =
  'test-only-device-access-token-secret-0123456789abcdef';
export const TEST_DEVICE_REFRESH_TOKEN_PEPPER =
  'test-only-device-refresh-token-pepper-0123456789abcdef';
export const TEST_DEVICE_ACCESS_TOKEN_TTL_SECONDS = 600;
export const TEST_DEVICE_REFRESH_TOKEN_TTL_DAYS = 30;
export const TEST_DEVICE_PAIRING_TTL_MINUTES = 5;
export const TEST_DEVICE_ONLINE_THRESHOLD_SECONDS = 180;
export const TEST_DEVICE_PAIRING_MAX_ATTEMPTS = 10;
export const TEST_DEVICE_JWT_ISSUER = 'studyontv-ai-test';
export const TEST_DEVICE_JWT_AUDIENCE = 'studyontv-device-test';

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
  process.env.WECHAT_APP_ID = TEST_WECHAT_APP_ID;
  process.env.WECHAT_APP_SECRET = TEST_WECHAT_APP_SECRET;
  process.env.WECHAT_ID_ENCRYPTION_KEY = TEST_WECHAT_ENCRYPTION_KEY;
  process.env.WECHAT_ID_ENCRYPTION_KEY_ID = TEST_WECHAT_ENCRYPTION_KEY_ID;
  process.env.WECHAT_ID_HASH_PEPPER = TEST_WECHAT_ID_HASH_PEPPER;
  process.env.WECHAT_API_TIMEOUT_MS = String(TEST_WECHAT_API_TIMEOUT_MS);
  process.env.DEVICE_ACCESS_TOKEN_SECRET = TEST_DEVICE_ACCESS_TOKEN_SECRET;
  process.env.DEVICE_REFRESH_TOKEN_PEPPER = TEST_DEVICE_REFRESH_TOKEN_PEPPER;
  process.env.DEVICE_ACCESS_TOKEN_TTL_SECONDS = String(
    TEST_DEVICE_ACCESS_TOKEN_TTL_SECONDS,
  );
  process.env.DEVICE_REFRESH_TOKEN_TTL_DAYS = String(
    TEST_DEVICE_REFRESH_TOKEN_TTL_DAYS,
  );
  process.env.DEVICE_PAIRING_TTL_MINUTES = String(
    TEST_DEVICE_PAIRING_TTL_MINUTES,
  );
  process.env.DEVICE_ONLINE_THRESHOLD_SECONDS = String(
    TEST_DEVICE_ONLINE_THRESHOLD_SECONDS,
  );
  process.env.DEVICE_PAIRING_MAX_ATTEMPTS = String(
    TEST_DEVICE_PAIRING_MAX_ATTEMPTS,
  );
  process.env.DEVICE_JWT_ISSUER = TEST_DEVICE_JWT_ISSUER;
  process.env.DEVICE_JWT_AUDIENCE = TEST_DEVICE_JWT_AUDIENCE;
}

export interface AuthConfigOverrides {
  jwtAccessSecret?: string | undefined;
  refreshTokenPepper?: string | undefined;
  authAccessTokenTtlSeconds?: number;
  authRefreshTokenTtlDays?: number;
  authSessionTtlDays?: number;
  authJwtIssuer?: string;
  authJwtAudience?: string;
  wechatAppId?: string | undefined;
  wechatAppSecret?: string | undefined;
  wechatIdentityEncryptionKey?: string | undefined;
  wechatIdentityEncryptionKeyId?: string | undefined;
  wechatIdHashPepper?: string | undefined;
  wechatApiTimeoutMs?: number;
  deviceAccessTokenSecret?: string | undefined;
  deviceRefreshTokenPepper?: string | undefined;
  deviceAccessTokenTtlSeconds?: number;
  deviceRefreshTokenTtlDays?: number;
  devicePairingTtlMinutes?: number;
  deviceOnlineThresholdSeconds?: number;
  devicePairingMaxAttempts?: number;
  deviceJwtIssuer?: string;
  deviceJwtAudience?: string;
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
    wechatAppId: TEST_WECHAT_APP_ID,
    wechatAppSecret: TEST_WECHAT_APP_SECRET,
    wechatIdentityEncryptionKey: TEST_WECHAT_ENCRYPTION_KEY,
    wechatIdentityEncryptionKeyId: TEST_WECHAT_ENCRYPTION_KEY_ID,
    wechatIdHashPepper: TEST_WECHAT_ID_HASH_PEPPER,
    wechatApiTimeoutMs: TEST_WECHAT_API_TIMEOUT_MS,
    deviceAccessTokenSecret: TEST_DEVICE_ACCESS_TOKEN_SECRET,
    deviceRefreshTokenPepper: TEST_DEVICE_REFRESH_TOKEN_PEPPER,
    deviceAccessTokenTtlSeconds: TEST_DEVICE_ACCESS_TOKEN_TTL_SECONDS,
    deviceRefreshTokenTtlDays: TEST_DEVICE_REFRESH_TOKEN_TTL_DAYS,
    devicePairingTtlMinutes: TEST_DEVICE_PAIRING_TTL_MINUTES,
    deviceOnlineThresholdSeconds: TEST_DEVICE_ONLINE_THRESHOLD_SECONDS,
    devicePairingMaxAttempts: TEST_DEVICE_PAIRING_MAX_ATTEMPTS,
    deviceJwtIssuer: TEST_DEVICE_JWT_ISSUER,
    deviceJwtAudience: TEST_DEVICE_JWT_AUDIENCE,
    ...overrides,
  } as unknown as AppConfigService;
}
