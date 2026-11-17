import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NodeEnv } from './configuration.js';
import type { EnvironmentVariables } from './env.validation.js';

/**
 * Typed access to the validated application configuration.
 *
 * Feature modules must read configuration through this service instead of
 * touching `process.env` directly.
 */
@Injectable()
export class AppConfigService {
  constructor(
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {}

  get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] {
    return this.configService.get(key, { infer: true });
  }

  get nodeEnv(): NodeEnv {
    return this.get('NODE_ENV');
  }

  get port(): number {
    return this.get('PORT');
  }

  get apiPrefix(): string {
    return this.get('API_PREFIX');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get databaseUrl(): string | undefined {
    return this.get('DATABASE_URL');
  }

  get isDatabaseConfigured(): boolean {
    return this.databaseUrl !== undefined;
  }

  get jwtAccessSecret(): string | undefined {
    return this.get('JWT_ACCESS_SECRET');
  }

  get refreshTokenPepper(): string | undefined {
    return this.get('REFRESH_TOKEN_PEPPER');
  }

  get authAccessTokenTtlSeconds(): number {
    return this.get('AUTH_ACCESS_TOKEN_TTL_SECONDS');
  }

  get authRefreshTokenTtlDays(): number {
    return this.get('AUTH_REFRESH_TOKEN_TTL_DAYS');
  }

  get authSessionTtlDays(): number {
    return this.get('AUTH_SESSION_TTL_DAYS');
  }

  get authJwtIssuer(): string {
    return this.get('AUTH_JWT_ISSUER');
  }

  get authJwtAudience(): string {
    return this.get('AUTH_JWT_AUDIENCE');
  }

  get wechatAppId(): string | undefined {
    return this.get('WECHAT_APP_ID');
  }

  get wechatAppSecret(): string | undefined {
    return this.get('WECHAT_APP_SECRET');
  }

  get wechatIdentityEncryptionKey(): string | undefined {
    return this.get('WECHAT_ID_ENCRYPTION_KEY');
  }

  get wechatIdentityEncryptionKeyId(): string | undefined {
    return this.get('WECHAT_ID_ENCRYPTION_KEY_ID');
  }

  get wechatIdHashPepper(): string | undefined {
    return this.get('WECHAT_ID_HASH_PEPPER');
  }

  get wechatApiTimeoutMs(): number {
    return this.get('WECHAT_API_TIMEOUT_MS');
  }

  get deviceAccessTokenSecret(): string | undefined {
    return this.get('DEVICE_ACCESS_TOKEN_SECRET');
  }

  get deviceRefreshTokenPepper(): string | undefined {
    return this.get('DEVICE_REFRESH_TOKEN_PEPPER');
  }

  get deviceAccessTokenTtlSeconds(): number {
    return this.get('DEVICE_ACCESS_TOKEN_TTL_SECONDS');
  }

  get deviceRefreshTokenTtlDays(): number {
    return this.get('DEVICE_REFRESH_TOKEN_TTL_DAYS');
  }

  get devicePairingTtlMinutes(): number {
    return this.get('DEVICE_PAIRING_TTL_MINUTES');
  }

  get deviceOnlineThresholdSeconds(): number {
    return this.get('DEVICE_ONLINE_THRESHOLD_SECONDS');
  }

  get devicePairingMaxAttempts(): number {
    return this.get('DEVICE_PAIRING_MAX_ATTEMPTS');
  }

  get deviceJwtIssuer(): string {
    return this.get('DEVICE_JWT_ISSUER');
  }

  get deviceJwtAudience(): string {
    return this.get('DEVICE_JWT_AUDIENCE');
  }
}
