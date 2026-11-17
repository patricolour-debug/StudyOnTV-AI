import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TEST_AUTH_JWT_AUDIENCE,
  TEST_AUTH_JWT_ISSUER,
  TEST_JWT_ACCESS_SECRET,
} from './support/auth-test-config.js';
import { AuthProbeController } from './support/auth-probe.controller.js';
import { createTestApp, type TestAppContext } from './support/test-app.js';

interface ErrorBody {
  code: number;
  message: string;
  request_id: string;
}

const secret = new TextEncoder().encode(TEST_JWT_ACCESS_SECRET);

async function signedToken(
  options: {
    issuer?: string;
    audience?: string;
    type?: string;
    expiresAt?: number;
    secret?: string;
  } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    sid: randomUUID(),
    typ: options.type ?? 'parent_access',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(randomUUID())
    .setIssuer(options.issuer ?? TEST_AUTH_JWT_ISSUER)
    .setAudience(options.audience ?? TEST_AUTH_JWT_AUDIENCE)
    .setIssuedAt(now - 1000)
    .setExpirationTime(options.expiresAt ?? now + 600)
    .setJti(randomUUID())
    .sign(options.secret ? new TextEncoder().encode(options.secret) : secret);
}

describe('Parent authentication guard (HTTP e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([AuthProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  function getMe(): request.Test {
    return request(ctx.app.getHttpServer() as App).get(
      '/api/v1/__auth_probe__/me',
    );
  }

  it('rejects a request without an access token', async () => {
    const response = await getMe().expect(401);
    const body = response.body as ErrorBody;

    expect(body.code).toBe(40100);
    expect(body.message).toBe('未认证或凭证无效');
    expect(typeof body.request_id).toBe('string');
    expect(response.headers['x-request-id']).toBe(body.request_id);
  });

  it('rejects a malformed JWT', async () => {
    const response = await getMe()
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(40100);
    expect(body.message).toBe('未认证或凭证无效');
  });

  it('rejects a JWT signed with another secret', async () => {
    const token = await signedToken({
      secret: 'wrong-test-only-jwt-access-secret-0123456789',
    });
    const response = await getMe()
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    expect((response.body as ErrorBody).code).toBe(40100);
    expect(JSON.stringify(response.body)).not.toContain(token);
  });

  it('rejects an expired JWT', async () => {
    const token = await signedToken({
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });
    const response = await getMe()
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    expect((response.body as ErrorBody).code).toBe(40100);
    expect(JSON.stringify(response.body)).not.toContain(token);
  });

  it('rejects a JWT with the wrong issuer', async () => {
    const token = await signedToken({ issuer: 'other-issuer' });
    await getMe().set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('rejects a JWT with the wrong audience', async () => {
    const token = await signedToken({ audience: 'other-audience' });
    await getMe().set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('rejects a JWT with the wrong token type', async () => {
    const token = await signedToken({ type: 'device_access' });
    await getMe().set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('does not log access tokens', async () => {
    const token = await signedToken({
      secret: 'wrong-test-only-jwt-access-secret-0123456789',
    });
    await getMe().set('Authorization', `Bearer ${token}`).expect(401);

    const logs = ctx.logs.lines.join('\n');
    expect(logs).not.toContain(token);
  });

  it('returns unified validation errors for refresh without a body', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/auth/refresh')
      .send({})
      .expect(400);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(40000);
    expect(typeof body.request_id).toBe('string');
  });

  it('returns unified validation errors for logout without a body', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/auth/logout')
      .send({ refresh_token: 'too-short' })
      .expect(400);

    const body = response.body as ErrorBody;
    expect(body.code).toBe(40000);
  });

  it('propagates request_id on authentication failures', async () => {
    const response = await getMe()
      .set('X-Request-Id', 'auth-request-0001')
      .expect(401);

    const body = response.body as ErrorBody;
    expect(body.request_id).toBe('auth-request-0001');
    expect(response.headers['x-request-id']).toBe('auth-request-0001');
  });
});
