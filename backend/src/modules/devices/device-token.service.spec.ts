import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  TEST_AUTH_JWT_AUDIENCE,
  TEST_DEVICE_REFRESH_TOKEN_PEPPER,
  TEST_JWT_ACCESS_SECRET,
  createAuthConfig,
} from '../../../test/support/auth-test-config.js';
import { AuthConfigurationError } from '../auth/errors/auth-error-codes.js';
import {
  DeviceTokenError,
  DeviceTokenService,
} from './device-token.service.js';

function service(overrides = {}): DeviceTokenService {
  return new DeviceTokenService(createAuthConfig(overrides));
}

describe('DeviceTokenService', () => {
  it('signs and verifies a device access token', async () => {
    const tokens = service();
    const deviceId = randomUUID();
    const credentialId = randomUUID();

    const token = await tokens.signAccessToken(deviceId, credentialId);

    await expect(tokens.verifyAccessToken(token)).resolves.toEqual({
      deviceId,
      credentialId,
    });
  });

  it('rejects tampered or non-device tokens', async () => {
    const tokens = service();
    const deviceId = randomUUID();
    const token = await tokens.signAccessToken(deviceId, randomUUID());

    await expect(
      tokens.verifyAccessToken(`${token.slice(0, -2)}AA`),
    ).rejects.toBeInstanceOf(DeviceTokenError);

    const parentToken = await new SignJWT({
      sid: randomUUID(),
      typ: 'parent_access',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(randomUUID())
      .setIssuer('studyontv-ai-test')
      .setAudience(TEST_AUTH_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('10m')
      .setJti(randomUUID())
      .sign(new TextEncoder().encode(TEST_JWT_ACCESS_SECRET));

    await expect(tokens.verifyAccessToken(parentToken)).rejects.toBeInstanceOf(
      DeviceTokenError,
    );
  });

  it('fails closed when the device access secret is missing', async () => {
    const tokens = service({ deviceAccessTokenSecret: undefined });
    await expect(
      tokens.signAccessToken(randomUUID(), randomUUID()),
    ).rejects.toBeInstanceOf(AuthConfigurationError);
  });

  it('generates opaque refresh tokens and hashes them with a dedicated pepper', () => {
    const tokens = service();
    const refresh = tokens.generateRefreshToken();
    const hash = tokens.hashRefreshToken(refresh);

    expect(refresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(refresh);
    expect(tokens.refreshTokenHashMatches(hash, refresh)).toBe(true);
    expect(tokens.refreshTokenHashMatches(hash, `${refresh}A`)).toBe(false);
    expect(TEST_DEVICE_REFRESH_TOKEN_PEPPER.length).toBeGreaterThanOrEqual(32);
  });
});
