import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestAppContext } from './support/test-app.js';
import {
  TEST_AUTH_JWT_AUDIENCE,
  TEST_AUTH_JWT_ISSUER,
  TEST_DEVICE_ACCESS_TOKEN_SECRET,
  TEST_DEVICE_JWT_AUDIENCE,
  TEST_DEVICE_JWT_ISSUER,
  TEST_JWT_ACCESS_SECRET,
} from './support/auth-test-config.js';

interface ErrorBody {
  code: number;
  message: string;
  request_id: string;
}

describe('Device authentication boundary (HTTP e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  function api(): ReturnType<typeof request> {
    return request(ctx.app.getHttpServer() as App);
  }

  async function parentToken(): Promise<string> {
    return new SignJWT({ sid: randomUUID(), typ: 'parent_access' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(randomUUID())
      .setIssuer(TEST_AUTH_JWT_ISSUER)
      .setAudience(TEST_AUTH_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('10m')
      .setJti(randomUUID())
      .sign(new TextEncoder().encode(TEST_JWT_ACCESS_SECRET));
  }

  it('rejects device endpoints without a device token', async () => {
    const heartbeat = await api()
      .post('/api/v1/devices/me/heartbeat')
      .send({})
      .expect(401);
    const refresh = await api()
      .post('/api/v1/devices/me/refresh')
      .send({ refresh_token: 'not-a-device-token' })
      .expect(400);

    expect((heartbeat.body as ErrorBody).code).toBe(40100);
    expect((refresh.body as ErrorBody).code).toBe(40000);
  });

  it('rejects malformed device tokens', async () => {
    const response = await api()
      .post('/api/v1/devices/me/heartbeat')
      .set('Authorization', 'Bearer not-a-jwt')
      .send({})
      .expect(401);
    expect((response.body as ErrorBody).code).toBe(40100);
  });

  it('rejects an expired device access token', async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await new SignJWT({
      cid: randomUUID(),
      typ: 'device_access',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(randomUUID())
      .setIssuer(TEST_DEVICE_JWT_ISSUER)
      .setAudience(TEST_DEVICE_JWT_AUDIENCE)
      .setIssuedAt(now - 1000)
      .setExpirationTime(now - 60)
      .setJti(randomUUID())
      .sign(new TextEncoder().encode(TEST_DEVICE_ACCESS_TOKEN_SECRET));

    const response = await api()
      .post('/api/v1/devices/me/heartbeat')
      .set('Authorization', `Bearer ${expired}`)
      .send({})
      .expect(401);
    expect((response.body as ErrorBody).code).toBe(40100);
  });

  it('rejects a parent access token on device endpoints', async () => {
    const token = await parentToken();
    const response = await api()
      .post('/api/v1/devices/me/heartbeat')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(401);
    expect((response.body as ErrorBody).code).toBe(40100);
  });

  it('rejects unauthenticated family device management', async () => {
    const list = await api()
      .get(`/api/v1/devices?family_id=${randomUUID()}`)
      .expect(401);
    const revoke = await api()
      .post(`/api/v1/devices/${randomUUID()}/revoke?family_id=${randomUUID()}`)
      .expect(401);
    const confirm = await api()
      .post(`/api/v1/devices/pairing/confirm?family_id=${randomUUID()}`)
      .send({ pairing_code: 'code' })
      .expect(401);

    expect((list.body as ErrorBody).code).toBe(40100);
    expect((revoke.body as ErrorBody).code).toBe(40100);
    expect((confirm.body as ErrorBody).code).toBe(40100);
  });

  it('validates pairing init and exchange bodies before business logic', async () => {
    const init = await api()
      .post('/api/v1/devices/pairing/init')
      .send({
        display_name: 'TV',
        device_type: 'tv',
        platform: 'android',
        app_version: '0.1.0',
        public_key: { kty: 'EC', crv: 'P-256', x: 'bad', y: 'bad' },
        family_id: randomUUID(),
      })
      .expect(400);

    const exchange = await api()
      .post('/api/v1/devices/pairing/exchange')
      .send({ pairing_code: 'code', signature: 'bad signature with spaces' })
      .expect(400);

    expect((init.body as ErrorBody).code).toBe(40000);
    expect((exchange.body as ErrorBody).code).toBe(40000);
  });
});
