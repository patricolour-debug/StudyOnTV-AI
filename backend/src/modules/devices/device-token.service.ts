import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { AppConfigService } from '../../common/config/config.service.js';
import { AuthConfigurationError } from '../auth/errors/auth-error-codes.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DeviceAccessClaims {
  deviceId: string;
  credentialId: string;
}

export class DeviceTokenError extends Error {
  constructor() {
    super('Device access token rejected');
    this.name = 'DeviceTokenError';
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

@Injectable()
export class DeviceTokenService {
  constructor(private readonly config: AppConfigService) {}

  async signAccessToken(
    deviceId: string,
    credentialId: string,
  ): Promise<string> {
    const secret = this.secret();
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ cid: credentialId, typ: 'device_access' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(deviceId)
      .setIssuer(this.config.deviceJwtIssuer)
      .setAudience(this.config.deviceJwtAudience)
      .setIssuedAt(now)
      .setExpirationTime(now + this.config.deviceAccessTokenTtlSeconds)
      .setJti(randomBytes(16).toString('hex'))
      .sign(secret);
  }

  async verifyAccessToken(token: string): Promise<DeviceAccessClaims> {
    const secret = this.secret();
    let payload: Record<string, unknown>;
    try {
      const result = await jwtVerify(token, secret, {
        algorithms: ['HS256'],
        issuer: this.config.deviceJwtIssuer,
        audience: this.config.deviceJwtAudience,
        typ: 'JWT',
      });
      payload = result.payload;
    } catch {
      throw new DeviceTokenError();
    }

    if (
      payload['typ'] !== 'device_access' ||
      !isUuid(payload['sub']) ||
      !isUuid(payload['cid'])
    ) {
      throw new DeviceTokenError();
    }

    return {
      deviceId: payload['sub'],
      credentialId: payload['cid'],
    };
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashRefreshToken(token: string): string {
    const pepper = this.config.deviceRefreshTokenPepper;
    if (!pepper) {
      throw new AuthConfigurationError('DEVICE_REFRESH_TOKEN_PEPPER');
    }
    return createHmac('sha256', pepper).update(token, 'utf8').digest('hex');
  }

  refreshTokenHashMatches(storedHash: string, token: string): boolean {
    const digest = Buffer.from(this.hashRefreshToken(token), 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return (
      digest.length === stored.length &&
      digest.length > 0 &&
      timingSafeEqual(digest, stored)
    );
  }

  private secret(): Uint8Array {
    const value = this.config.deviceAccessTokenSecret;
    if (!value) {
      throw new AuthConfigurationError('DEVICE_ACCESS_TOKEN_SECRET');
    }
    return new TextEncoder().encode(value);
  }
}
