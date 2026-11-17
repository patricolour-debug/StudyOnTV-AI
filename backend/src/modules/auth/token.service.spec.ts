import { randomUUID } from 'node:crypto';
import { decodeJwt, SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  TEST_AUTH_JWT_AUDIENCE,
  TEST_AUTH_JWT_ISSUER,
  TEST_JWT_ACCESS_SECRET,
  TEST_REFRESH_TOKEN_PEPPER,
  createAuthConfig,
} from '../../../test/support/auth-test-config.js';
import {
  AuthConfigurationError,
  AuthTokenError,
} from './errors/auth-error-codes.js';
import { safeEqualHex, TokenService } from './token.service.js';

const issuer = TEST_AUTH_JWT_ISSUER;
const audience = TEST_AUTH_JWT_AUDIENCE;

async function customToken(
  options: {
    sub?: string;
    sid?: string;
    typ?: string;
    issuer?: string;
    audience?: string;
    expiresAt?: number;
    secret?: string;
  } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    sid: options.sid ?? randomUUID(),
    typ: options.typ ?? 'parent_access',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(options.sub ?? randomUUID())
    .setIssuer(options.issuer ?? issuer)
    .setAudience(options.audience ?? audience)
    .setIssuedAt(now - 1000)
    .setExpirationTime(options.expiresAt ?? now + 600)
    .setJti(randomUUID())
    .sign(new TextEncoder().encode(options.secret ?? TEST_JWT_ACCESS_SECRET));
}

describe('TokenService access tokens', () => {
  it('signs and verifies parent access tokens with required claims', async () => {
    const service = new TokenService(createAuthConfig());
    const userId = randomUUID();
    const sessionId = randomUUID();

    const signed = await service.signAccessToken(userId, sessionId);
    expect(signed.expiresIn).toBe(600);

    const payload = await service.verifyAccessToken(signed.token);
    expect(payload.sub).toBe(userId);
    expect(payload.sid).toBe(sessionId);
    expect(payload.typ).toBe('parent_access');
    expect(payload.jti).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(payload.exp - payload.iat).toBe(600);

    const decoded = decodeJwt(signed.token);
    expect(Object.keys(decoded).sort()).toEqual([
      'aud',
      'exp',
      'iat',
      'iss',
      'jti',
      'sid',
      'sub',
      'typ',
    ]);
    expect(decoded).not.toHaveProperty('refresh_token');
    expect(decoded).not.toHaveProperty('openid');
  });

  it('rejects a token with a modified signature', async () => {
    const service = new TokenService(createAuthConfig());
    const signed = await service.signAccessToken(randomUUID(), randomUUID());
    const tampered = `${signed.token.slice(0, -4)}AAAA`;

    await expect(service.verifyAccessToken(tampered)).rejects.toMatchObject({
      name: 'AuthTokenError',
      reason: 'access_token_invalid',
    });
  });

  it('rejects an expired token', async () => {
    const service = new TokenService(createAuthConfig());
    const token = await customToken({
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });

    await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
      name: 'AuthTokenError',
      reason: 'access_token_expired',
    });
  });

  it('rejects a token with the wrong issuer', async () => {
    const service = new TokenService(createAuthConfig());
    const token = await customToken({ issuer: 'other-issuer' });

    await expect(service.verifyAccessToken(token)).rejects.toBeInstanceOf(
      AuthTokenError,
    );
  });

  it('rejects a token with the wrong audience', async () => {
    const service = new TokenService(createAuthConfig());
    const token = await customToken({ audience: 'other-audience' });

    await expect(service.verifyAccessToken(token)).rejects.toBeInstanceOf(
      AuthTokenError,
    );
  });

  it('rejects a token with the wrong type', async () => {
    const service = new TokenService(createAuthConfig());
    const token = await customToken({ typ: 'device_access' });

    await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
      reason: 'access_token_invalid',
    });
  });

  it('rejects an unsigned token (alg none)', async () => {
    const service = new TokenService(createAuthConfig());
    const now = Math.floor(Date.now() / 1000);
    const unsigned = new UnsecuredJWT({
      sid: randomUUID(),
      typ: 'parent_access',
    })
      .setSubject(randomUUID())
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .setJti(randomUUID())
      .encode();

    await expect(service.verifyAccessToken(unsigned)).rejects.toBeInstanceOf(
      AuthTokenError,
    );
  });

  it('fails closed when JWT_ACCESS_SECRET is missing', async () => {
    const service = new TokenService(
      createAuthConfig({ jwtAccessSecret: undefined }),
    );

    await expect(
      service.signAccessToken(randomUUID(), randomUUID()),
    ).rejects.toBeInstanceOf(AuthConfigurationError);
    await expect(
      service.verifyAccessToken(await customToken()),
    ).rejects.toThrow(/JWT_ACCESS_SECRET/);
  });
});

describe('TokenService refresh tokens', () => {
  it('generates high-entropy opaque tokens', () => {
    const service = new TokenService(createAuthConfig());
    const first = service.generateRefreshToken();
    const second = service.generateRefreshToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('hashes refresh tokens deterministically with the configured pepper', () => {
    const service = new TokenService(createAuthConfig());
    const token = service.generateRefreshToken();

    const first = service.hashRefreshToken(token);
    const second = service.hashRefreshToken(token);

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(second);
    expect(service.refreshTokenHashMatches(first, second)).toBe(true);
    expect(safeEqualHex(first, second)).toBe(true);
    expect(service.refreshTokenHashMatches(first, '00')).toBe(false);
  });

  it('produces different digests for different peppers', () => {
    const token = 'opaque-refresh-token-for-pepper-testing';
    const first = new TokenService(createAuthConfig());
    const second = new TokenService(
      createAuthConfig({
        refreshTokenPepper:
          'other-test-only-refresh-token-pepper-0123456789abcdef',
      }),
    );

    expect(first.hashRefreshToken(token)).not.toBe(
      second.hashRefreshToken(token),
    );
  });

  it('fails closed when REFRESH_TOKEN_PEPPER is missing', () => {
    const service = new TokenService(
      createAuthConfig({ refreshTokenPepper: undefined }),
    );

    expect(() => service.hashRefreshToken('token')).toThrow(
      AuthConfigurationError,
    );
    expect(() => service.generateRefreshToken()).not.toThrow();
  });

  it('accepts only keys with sufficient entropy', () => {
    const service = new TokenService(
      createAuthConfig({ refreshTokenPepper: 'too-short' }),
    );

    expect(() => service.hashRefreshToken('token')).toThrow(
      /REFRESH_TOKEN_PEPPER/,
    );
    expect(TEST_REFRESH_TOKEN_PEPPER.length).toBeGreaterThanOrEqual(32);
  });
});
