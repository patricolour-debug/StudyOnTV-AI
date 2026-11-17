/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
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
import { MockWeChatAuthProvider } from './support/mock-wechat-provider.js';
import { createTestApp, type TestAppContext } from './support/test-app.js';
import {
  WechatProviderError,
  WechatProviderErrorKind,
} from '../src/modules/auth/wechat/wechat-auth.provider.js';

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
  const wechatProvider = new MockWeChatAuthProvider();

  beforeAll(async () => {
    ctx = await createTestApp([AuthProbeController], {
      wechatProvider,
    });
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

describe('WeChat login HTTP errors (e2e)', () => {
  let ctx: TestAppContext;
  const wechatProvider = new MockWeChatAuthProvider();

  beforeAll(async () => {
    ctx = await createTestApp([AuthProbeController], {
      wechatProvider,
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  function login(code: unknown): request.Test {
    return request(ctx.app.getHttpServer() as App)
      .post('/api/v1/auth/wechat-login')
      .send({ code });
  }

  it('rejects a missing or blank code with the unified validation error', async () => {
    const missing = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/auth/wechat-login')
      .send({})
      .expect(400);
    expect((missing.body as ErrorBody).code).toBe(40000);

    const blank = await login('   ').expect(400);
    expect((blank.body as ErrorBody).code).toBe(40000);

    const tooLong = await login('x'.repeat(513)).expect(400);
    expect((tooLong.body as ErrorBody).code).toBe(40000);
  });

  it('rejects an invalid code with a generic 401', async () => {
    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_CODE);
    };
    const response = await login('invalid-code').expect(401);
    const body = response.body as ErrorBody;

    expect(body.code).toBe(40100);
    expect(body.message).toBe('微信登录凭证无效');
    expect(JSON.stringify(body)).not.toContain('invalid-code');
  });

  it('maps WeChat rate limits to 429', async () => {
    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.RATE_LIMITED);
    };
    const response = await login('rate-limited-code').expect(429);
    expect((response.body as ErrorBody).code).toBe(42900);
  });

  it('maps upstream timeout and unavailability to a controlled 503', async () => {
    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.TIMEOUT);
    };
    const timeout = await login('timeout-code').expect(503);
    expect((timeout.body as ErrorBody).code).toBe(50000);

    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.UNAVAILABLE);
    };
    const unavailable = await login('unavailable-code').expect(503);
    expect((unavailable.body as ErrorBody).code).toBe(50000);
  });

  it('does not log or echo the login code or upstream details', async () => {
    const sensitiveCode = 'wechat-sensitive-code-0001';
    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_CODE);
    };

    const response = await login(sensitiveCode).expect(401);

    expect(JSON.stringify(response.body)).not.toContain(sensitiveCode);
    expect(ctx.logs.lines.join('\n')).not.toContain(sensitiveCode);
  });

  it('propagates request_id on login failures', async () => {
    wechatProvider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_CODE);
    };
    const response = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/auth/wechat-login')
      .set('X-Request-Id', 'wechat-login-request-0001')
      .send({ code: 'request-id-code' })
      .expect(401);

    const body = response.body as ErrorBody;
    expect(body.request_id).toBe('wechat-login-request-0001');
    expect(response.headers['x-request-id']).toBe('wechat-login-request-0001');
  });
});
