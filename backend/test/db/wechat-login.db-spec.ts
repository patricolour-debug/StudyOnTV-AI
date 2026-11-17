/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TEST_WECHAT_ENCRYPTION_KEY_ID,
  TEST_WECHAT_APP_SECRET,
} from '../support/auth-test-config.js';
import { AuthProbeController } from '../support/auth-probe.controller.js';
import { MockWeChatAuthProvider } from '../support/mock-wechat-provider.js';
import { createTestApp, type TestAppContext } from '../support/test-app.js';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { WechatIdentityCryptoService } from '../../src/modules/auth/wechat/wechat-identity-crypto.service.js';
import {
  WechatProviderError,
  WechatProviderErrorKind,
  type WeChatIdentity,
} from '../../src/modules/auth/wechat/wechat-auth.provider.js';

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

interface LoginData {
  user: { id: string };
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('WeChat login with PostgreSQL', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let crypto: WechatIdentityCryptoService;
  const provider = new MockWeChatAuthProvider();
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp([AuthProbeController], {
      wechatProvider: provider,
    });
    database = ctx.app.get(DatabaseService);
    crypto = ctx.app.get(WechatIdentityCryptoService);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }

    const userIds = [...new Set(createdUserIds)];
    const sessionRows = await database.prisma.authSession.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const sessionIds = sessionRows.map((row) => row.id);

    await database.prisma.authSecurityEvent.deleteMany({
      where: {
        OR: [{ userId: { in: userIds } }, { sessionId: { in: sessionIds } }],
      },
    });
    await database.prisma.refreshToken.updateMany({
      where: { sessionId: { in: sessionIds } },
      data: { replacedByTokenId: null },
    });
    await database.prisma.refreshToken.deleteMany({
      where: { sessionId: { in: sessionIds } },
    });
    await database.prisma.authSession.deleteMany({
      where: { id: { in: sessionIds } },
    });
    await database.prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
    await ctx.app.close();
  });

  function api(): ReturnType<typeof request> {
    return request(ctx.app.getHttpServer() as App);
  }

  function uniqueOpenid(): string {
    return `openid-${randomUUID()}`;
  }

  function uniqueUnionid(): string {
    return `unionid-${randomUUID()}`;
  }

  async function login(
    identity: WeChatIdentity,
    code = `code-${randomUUID()}`,
  ): Promise<ApiEnvelope<LoginData>> {
    provider.handler = async () => identity;
    const response = await api()
      .post('/api/v1/auth/wechat-login')
      .send({ code })
      .expect(200);
    const body = response.body as ApiEnvelope<LoginData>;
    createdUserIds.push(body.data.user.id);
    return body;
  }

  it('creates one user and stores only encrypted identity plus HMAC digests', async () => {
    const openid = uniqueOpenid();
    const unionid = uniqueUnionid();
    const code = `code-${randomUUID()}`;
    const response = await login({ openid, unionid }, code);

    expect(response.code).toBe(0);
    expect(response.data.user.id).toMatch(UUID_PATTERN);
    expect(response.data.access_token.split('.')).toHaveLength(3);
    expect(response.data.token_type).toBe('Bearer');
    expect(response.data.expires_in).toBe(600);
    expect(response.data.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(response.data.session_expires_at).toBeTruthy();

    const serializedResponse = JSON.stringify(response);
    expect(serializedResponse).not.toContain(openid);
    expect(serializedResponse).not.toContain(unionid);
    expect(serializedResponse).not.toContain(code);
    expect(serializedResponse).not.toContain('session_key');
    expect(serializedResponse).not.toContain(crypto.hashOpenid(openid));
    expect(serializedResponse).not.toContain(crypto.hashUnionid(unionid));

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { id: response.data.user.id },
    });
    expect(user.wechatOpenidEncrypted).toMatch(
      new RegExp(`^v1[.]${TEST_WECHAT_ENCRYPTION_KEY_ID}[.]`),
    );
    expect(user.wechatUnionidEncrypted).toMatch(
      new RegExp(`^v1[.]${TEST_WECHAT_ENCRYPTION_KEY_ID}[.]`),
    );
    expect(crypto.decryptIdentity(user.wechatOpenidEncrypted)).toBe(openid);
    expect(crypto.decryptIdentity(user.wechatUnionidEncrypted ?? '')).toBe(
      unionid,
    );
    expect(user.wechatOpenidHash).toBe(crypto.hashOpenid(openid));
    expect(user.wechatUnionidHash).toBe(crypto.hashUnionid(unionid));
    expect(JSON.stringify(user)).not.toContain(openid);
    expect(JSON.stringify(user)).not.toContain(unionid);

    const probe = await api()
      .get('/api/v1/__auth_probe__/me')
      .set('Authorization', `Bearer ${response.data.access_token}`)
      .expect(200);
    expect((probe.body as ApiEnvelope<{ user_id: string }>).data.user_id).toBe(
      user.id,
    );

    const refresh = await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: response.data.refresh_token })
      .expect(200);
    expect(
      (refresh.body as ApiEnvelope<{ refresh_token: string }>).data
        .refresh_token,
    ).not.toBe(response.data.refresh_token);

    const logs = ctx.logs.lines.join('\n');
    expect(logs).not.toContain(openid);
    expect(logs).not.toContain(unionid);
    expect(logs).not.toContain(code);
    expect(logs).not.toContain(TEST_WECHAT_APP_SECRET);
    expect(logs).not.toContain(user.wechatOpenidEncrypted);
    expect(logs).not.toContain(user.wechatUnionidEncrypted ?? '');
    expect(logs).not.toContain(user.wechatOpenidHash);
    expect(logs).not.toContain(user.wechatUnionidHash ?? '');
    expect(logs).not.toContain(response.data.access_token);
    expect(logs).not.toContain(response.data.refresh_token);
  });

  it('maps repeated logins to the same user and creates separate sessions', async () => {
    const openid = uniqueOpenid();
    const first = await login({ openid });
    const second = await login({ openid });

    expect(second.data.user.id).toBe(first.data.user.id);
    const hash = crypto.hashOpenid(openid);
    expect(
      await database.prisma.user.count({
        where: { wechatOpenidHash: hash },
      }),
    ).toBe(1);
    expect(
      await database.prisma.authSession.count({
        where: { userId: first.data.user.id },
      }),
    ).toBe(2);
  });

  it('allows a missing UnionID and backfills it without overwriting a different value', async () => {
    const openid = uniqueOpenid();
    const firstUnionid = uniqueUnionid();
    const first = await login({ openid });
    const initial = await database.prisma.user.findUniqueOrThrow({
      where: { id: first.data.user.id },
    });
    expect(initial.wechatUnionidEncrypted).toBeNull();
    expect(initial.wechatUnionidHash).toBeNull();

    const withUnionid = await login({ openid, unionid: firstUnionid });
    expect(withUnionid.data.user.id).toBe(first.data.user.id);
    const backfilled = await database.prisma.user.findUniqueOrThrow({
      where: { id: first.data.user.id },
    });
    expect(
      crypto.decryptIdentity(backfilled.wechatUnionidEncrypted ?? ''),
    ).toBe(firstUnionid);
    expect(backfilled.wechatUnionidHash).toBe(crypto.hashUnionid(firstUnionid));

    const differentUnionid = uniqueUnionid();
    await login({ openid, unionid: differentUnionid });
    const unchanged = await database.prisma.user.findUniqueOrThrow({
      where: { id: first.data.user.id },
    });
    expect(crypto.decryptIdentity(unchanged.wechatUnionidEncrypted ?? '')).toBe(
      firstUnionid,
    );
    expect(unchanged.wechatUnionidHash).toBe(crypto.hashUnionid(firstUnionid));
  });

  it('does not create users or sessions when WeChat fails', async () => {
    const openid = uniqueOpenid();
    const hash = crypto.hashOpenid(openid);
    provider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.UNAVAILABLE);
    };

    const unavailable = await api()
      .post('/api/v1/auth/wechat-login')
      .send({ code: `code-${randomUUID()}` })
      .expect(503);
    expect((unavailable.body as ApiEnvelope<unknown>).code).toBe(50000);

    provider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_CODE);
    };
    const invalid = await api()
      .post('/api/v1/auth/wechat-login')
      .send({ code: `code-${randomUUID()}` })
      .expect(401);
    expect((invalid.body as ApiEnvelope<unknown>).code).toBe(40100);

    expect(
      await database.prisma.user.count({
        where: { wechatOpenidHash: hash },
      }),
    ).toBe(0);
    expect(
      await database.prisma.authSession.count({
        where: { user: { wechatOpenidHash: hash } },
      }),
    ).toBe(0);
  });

  it('rejects a disabled user without creating a replacement or session', async () => {
    const openid = uniqueOpenid();
    const first = await login({ openid });
    await database.prisma.user.update({
      where: { id: first.data.user.id },
      data: { status: 'disabled' },
    });
    const sessionsBefore = await database.prisma.authSession.count({
      where: { userId: first.data.user.id },
    });

    provider.handler = async () => ({ openid });
    const response = await api()
      .post('/api/v1/auth/wechat-login')
      .send({ code: `code-${randomUUID()}` })
      .expect(403);

    expect((response.body as ApiEnvelope<unknown>).code).toBe(40300);
    expect(
      await database.prisma.user.count({
        where: { wechatOpenidHash: crypto.hashOpenid(openid) },
      }),
    ).toBe(1);
    expect(
      await database.prisma.authSession.count({
        where: { userId: first.data.user.id },
      }),
    ).toBe(sessionsBefore);
  });

  it('allows only one user to be created by concurrent first logins', async () => {
    const openid = uniqueOpenid();
    provider.handler = async () => ({ openid });

    const [firstResponse, secondResponse] = await Promise.all([
      api()
        .post('/api/v1/auth/wechat-login')
        .send({ code: `code-${randomUUID()}` })
        .expect(200),
      api()
        .post('/api/v1/auth/wechat-login')
        .send({ code: `code-${randomUUID()}` })
        .expect(200),
    ]);

    const first = (firstResponse.body as ApiEnvelope<LoginData>).data;
    const second = (secondResponse.body as ApiEnvelope<LoginData>).data;
    createdUserIds.push(first.user.id, second.user.id);

    expect(first.user.id).toBe(second.user.id);
    expect(
      await database.prisma.user.count({
        where: { wechatOpenidHash: crypto.hashOpenid(openid) },
      }),
    ).toBe(1);
    expect(
      await database.prisma.authSession.count({
        where: { userId: first.user.id },
      }),
    ).toBe(2);
    expect(
      await database.prisma.authSession.count({
        where: { userId: first.user.id, status: 'active' },
      }),
    ).toBe(2);
  });

  it('propagates request_id on successful login', async () => {
    const openid = uniqueOpenid();
    provider.handler = async () => ({ openid });
    const response = await api()
      .post('/api/v1/auth/wechat-login')
      .set('X-Request-Id', 'wechat-db-request-0001')
      .send({ code: `code-${randomUUID()}` })
      .expect(200);

    const body = response.body as ApiEnvelope<LoginData>;
    createdUserIds.push(body.data.user.id);
    expect(body.request_id).toBe('wechat-db-request-0001');
    expect(response.headers['x-request-id']).toBe('wechat-db-request-0001');
  });
});
