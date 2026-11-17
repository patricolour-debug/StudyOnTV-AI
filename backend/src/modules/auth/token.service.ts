import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { AppConfigService } from '../../common/config/config.service.js';
import {
  AuthConfigurationError,
  AuthFailureReason,
  AuthTokenError,
} from './errors/auth-error-codes.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIN_SECRET_BYTES = 32;
const REFRESH_TOKEN_BYTES = 32;

export interface ParentAccessTokenPayload {
  sub: string;
  sid: string;
  typ: 'parent_access';
  jti: string;
  iat: number;
  exp: number;
}

export interface SignedAccessToken {
  token: string;
  expiresIn: number;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** Constant-time comparison of two hexadecimal digests. */
export function safeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length || left.length === 0) {
    return false;
  }

  try {
    return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Issues and verifies parent access JWTs and handles opaque refresh-token
 * generation/digesting. Secrets are read lazily from AppConfigService so the
 * application can boot without auth configuration in development; using auth
 * without configuration fails closed with AuthConfigurationError.
 */
@Injectable()
export class TokenService {
  constructor(private readonly config: AppConfigService) {}

  async signAccessToken(
    userId: string,
    sessionId: string,
  ): Promise<SignedAccessToken> {
    const secret = this.getAccessSecret();
    const ttlSeconds = this.config.authAccessTokenTtlSeconds;
    const now = Math.floor(Date.now() / 1000);
    const jti = randomUUID();

    const token = await new SignJWT({
      sid: sessionId,
      typ: 'parent_access',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(this.config.authJwtIssuer)
      .setAudience(this.config.authJwtAudience)
      .setIssuedAt(now)
      .setExpirationTime(now + ttlSeconds)
      .setJti(jti)
      .sign(secret);

    return { token, expiresIn: ttlSeconds };
  }

  async verifyAccessToken(token: string): Promise<ParentAccessTokenPayload> {
    const secret = this.getAccessSecret();

    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(token, secret, {
        algorithms: ['HS256'],
        issuer: this.config.authJwtIssuer,
        audience: this.config.authJwtAudience,
      });
      payload = verified.payload;
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        throw new AuthTokenError(AuthFailureReason.ACCESS_TOKEN_EXPIRED);
      }
      throw new AuthTokenError(AuthFailureReason.ACCESS_TOKEN_INVALID);
    }

    if (
      payload['typ'] !== 'parent_access' ||
      !isUuid(payload['sub']) ||
      !isUuid(payload['sid']) ||
      !isUuid(payload['jti']) ||
      typeof payload['iat'] !== 'number' ||
      typeof payload['exp'] !== 'number'
    ) {
      throw new AuthTokenError(AuthFailureReason.ACCESS_TOKEN_INVALID);
    }

    return {
      sub: payload['sub'],
      sid: payload['sid'],
      typ: 'parent_access',
      jti: payload['jti'],
      iat: payload['iat'],
      exp: payload['exp'],
    };
  }

  /** 32 bytes of CSPRNG entropy encoded as base64url. */
  generateRefreshToken(): string {
    return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  }

  /** HMAC-SHA256 hex digest used for storage and equality lookup. */
  hashRefreshToken(rawToken: string): string {
    const pepper = this.getRefreshTokenPepper();
    return createHmac('sha256', pepper).update(rawToken, 'utf8').digest('hex');
  }

  /** Constant-time match between an expected digest and a stored digest. */
  refreshTokenHashMatches(expectedHash: string, storedHash: string): boolean {
    return safeEqualHex(expectedHash, storedHash);
  }

  private getAccessSecret(): Uint8Array {
    const secret = this.config.jwtAccessSecret;
    if (!secret || Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
      throw new AuthConfigurationError('JWT_ACCESS_SECRET');
    }
    return new TextEncoder().encode(secret);
  }

  private getRefreshTokenPepper(): string {
    const pepper = this.config.refreshTokenPepper;
    if (!pepper || Buffer.byteLength(pepper, 'utf8') < MIN_SECRET_BYTES) {
      throw new AuthConfigurationError('REFRESH_TOKEN_PEPPER');
    }
    return pepper;
  }
}
