import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/common/database/database.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { AuthSessionService } from '../../src/modules/auth/auth-session.service.js';
import { RefreshTokenService } from '../../src/modules/auth/refresh-token.service.js';
import { TokenService } from '../../src/modules/auth/token.service.js';
import { AuthProbeController } from '../support/auth-probe.controller.js';
import { createTestApp, type TestAppContext } from '../support/test-app.js';

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

interface RefreshData {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

interface LogoutData {
  logged_out: boolean;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Parent auth sessions with PostgreSQL', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let sessions: AuthSessionService;
  let refreshTokens: RefreshTokenService;
  let tokens: TokenService;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp([AuthProbeController]);
    database = ctx.app.get(DatabaseService);
    sessions = ctx.app.get(AuthSessionService);
    refreshTokens = ctx.app.get(RefreshTokenService);
    tokens = ctx.app.get(TokenService);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }

    await dropAuditTrigger();

    const sessionRows = await database.prisma.authSession.findMany({
      where: { userId: { in: createdUserIds } },
      select: { id: true },
    });
    const sessionIds = sessionRows.map((row) => row.id);

    await database.prisma.authSecurityEvent.deleteMany({
      where: {
        OR: [
          { userId: { in: createdUserIds } },
          { sessionId: { in: sessionIds } },
        ],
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
      where: { id: { in: createdUserIds } },
    });
    await ctx.app.close();
  });

  const prisma = (): PrismaClient => database.prisma;

  async function createUser(): Promise<{ id: string }> {
    const user = await prisma().user.create({
      data: {
        wechatOpenidEncrypted: `enc:test:${randomUUID()}`,
        wechatOpenidHash: createHmac('sha256', 'db-auth-test')
          .update(randomUUID())
          .digest('hex'),
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function createSession(
    userId: string,
  ): Promise<{ accessToken: string; refreshToken: string; sessionId: string }> {
    const result = await sessions.createParentSession(userId, {
      requestId: 'db-auth-test-request',
    });
    return result;
  }

  function api(): ReturnType<typeof request> {
    return request(ctx.app.getHttpServer() as App);
  }

  function bearer(token: string): string {
    return `Bearer ${token}`;
  }

  async function expectDbError(
    operation: Promise<unknown>,
    code: string,
  ): Promise<void> {
    try {
      await operation;
      throw new Error(`Expected database error ${code}`);
    } catch (error) {
      const actual =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : undefined;
      if (actual !== code) {
        throw error;
      }
    }
  }

  async function createAuditTrigger(): Promise<void> {
    await prisma().$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION _block_auth_audit() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit blocked by test';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await prisma().$executeRawUnsafe(`
      DROP TRIGGER IF EXISTS _block_auth_audit_trigger ON auth_security_events;
      CREATE TRIGGER _block_auth_audit_trigger
      BEFORE INSERT ON auth_security_events
      FOR EACH ROW EXECUTE FUNCTION _block_auth_audit();
    `);
  }

  async function dropAuditTrigger(): Promise<void> {
    try {
      await database.prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS _block_auth_audit_trigger ON auth_security_events',
      );
      await database.prisma.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS _block_auth_audit()',
      );
    } catch {
      // Cleanup is best effort; the test database is recreated by CI.
    }
  }

  it('creates the auth tables through migrations', async () => {
    const tables = await prisma().$queryRawUnsafe<{ table_name: string }[]>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('auth_sessions', 'refresh_tokens', 'auth_security_events') ORDER BY table_name",
    );
    expect(tables.map((row) => row.table_name)).toEqual([
      'auth_security_events',
      'auth_sessions',
      'refresh_tokens',
    ]);

    const migrations = await prisma().$queryRawUnsafe<
      { migration_name: string }[]
    >(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY started_at ASC',
    );
    expect(migrations.map((row) => row.migration_name)).toContain(
      '20261117083605_add_auth_sessions_refresh_tokens',
    );
  });

  it('creates a session and stores only a refresh-token digest', async () => {
    const user = await createUser();
    const session = await createSession(user.id);

    expect(session.accessToken.split('.')).toHaveLength(3);
    expect(session.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.sessionId).toMatch(UUID_PATTERN);

    const stored = await prisma().refreshToken.findMany({
      where: { sessionId: session.sessionId },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored[0]?.status).toBe('active');
    expect(JSON.stringify(stored)).not.toContain(session.refreshToken);
    expect(JSON.stringify(stored)).not.toContain(session.accessToken);
  });

  it('rejects session creation for missing or disabled users', async () => {
    const user = await createUser();
    await prisma().user.update({
      where: { id: user.id },
      data: { status: 'disabled' },
    });

    await expect(sessions.createParentSession(user.id)).rejects.toMatchObject({
      code: 40300,
    });
    await expect(
      sessions.createParentSession(randomUUID()),
    ).rejects.toMatchObject({ code: 40300 });
  });

  it('rejects a unique refresh-token digest duplicate', async () => {
    const first = await createSession((await createUser()).id);
    const second = await createSession((await createUser()).id);
    const firstToken = await prisma().refreshToken.findFirstOrThrow({
      where: { sessionId: first.sessionId },
    });

    await expectDbError(
      prisma().refreshToken.create({
        data: {
          sessionId: second.sessionId,
          tokenHash: firstToken.tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
      'P2002',
    );
  });

  it('enforces auth foreign keys', async () => {
    await expectDbError(
      prisma().authSession.create({
        data: {
          userId: randomUUID(),
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
      'P2003',
    );
    await expectDbError(
      prisma().refreshToken.create({
        data: {
          sessionId: randomUUID(),
          tokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'),
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
      'P2003',
    );
  });

  it('restricts deleting users referenced by auth records', async () => {
    const user = await createUser();
    await createSession(user.id);

    await expectDbError(
      prisma().user.delete({ where: { id: user.id } }),
      'P2003',
    );
  });

  it('refreshes tokens atomically and rotates the old token', async () => {
    const user = await createUser();
    const session = await createSession(user.id);
    const initialSession = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });

    const response = await api()
      .post('/api/v1/auth/refresh')
      .set('X-Request-Id', 'auth-refresh-0001')
      .send({ refresh_token: session.refreshToken })
      .expect(200);

    const body = response.body as ApiEnvelope<RefreshData>;
    expect(body.code).toBe(0);
    expect(body.data.token_type).toBe('Bearer');
    expect(body.data.expires_in).toBe(600);
    expect(body.data.access_token).not.toBe(session.accessToken);
    expect(body.data.refresh_token).not.toBe(session.refreshToken);
    expect(body.request_id).toBe('auth-refresh-0001');
    expect(response.headers['x-request-id']).toBe('auth-refresh-0001');
    const logs = ctx.logs.lines.join('\n');
    expect(logs).not.toContain(body.data.access_token);
    expect(logs).not.toContain(body.data.refresh_token);
    expect(logs).not.toContain(
      tokens.hashRefreshToken(body.data.refresh_token),
    );

    const storedOld = await prisma().refreshToken.findFirstOrThrow({
      where: { sessionId: session.sessionId, status: 'rotated' },
    });
    const storedNew = await prisma().refreshToken.findFirstOrThrow({
      where: { sessionId: session.sessionId, status: 'active' },
    });
    expect(storedOld.usedAt).toBeInstanceOf(Date);
    expect(storedOld.replacedByTokenId).toBe(storedNew.id);
    const afterRefresh = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(afterRefresh.expiresAt.getTime()).toBe(
      initialSession.expiresAt.getTime(),
    );
    expect(afterRefresh.lastRefreshedAt).toBeInstanceOf(Date);
    expect(storedNew.expiresAt.getTime()).toBeLessThanOrEqual(
      afterRefresh.expiresAt.getTime(),
    );

    const protectedResponse = await api()
      .get('/api/v1/__auth_probe__/me')
      .set('Authorization', bearer(body.data.access_token))
      .expect(200);
    expect(
      (protectedResponse.body as ApiEnvelope<{ user_id: string }>).data.user_id,
    ).toBe(user.id);
  });

  it('detects refresh-token replay, revokes the session and audits it', async () => {
    const user = await createUser();
    const session = await createSession(user.id);
    const firstRefresh = await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: session.refreshToken })
      .expect(200);
    const firstData = (firstRefresh.body as ApiEnvelope<RefreshData>).data;

    const replay = await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: session.refreshToken })
      .expect(401);
    expect((replay.body as ApiEnvelope<unknown>).code).toBe(40100);

    const storedSession = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(storedSession.status).toBe('revoked');
    expect(storedSession.revokeReason).toBe('refresh_token_replay');
    expect(
      await prisma().refreshToken.count({
        where: { sessionId: session.sessionId, status: 'active' },
      }),
    ).toBe(0);

    const event = await prisma().authSecurityEvent.findFirst({
      where: {
        sessionId: session.sessionId,
        eventType: 'refresh_token_replay_detected',
      },
    });
    expect(event).not.toBeNull();
    expect(JSON.stringify(event)).not.toContain(session.refreshToken);
    expect(JSON.stringify(event)).not.toContain(firstData.refresh_token);

    await api()
      .get('/api/v1/__auth_probe__/me')
      .set('Authorization', bearer(firstData.access_token))
      .expect(401);
  });

  it('logs out the session and invalidates both token types', async () => {
    const user = await createUser();
    const session = await createSession(user.id);

    const logout = await api()
      .post('/api/v1/auth/logout')
      .send({ refresh_token: session.refreshToken })
      .expect(200);
    expect((logout.body as ApiEnvelope<LogoutData>).data.logged_out).toBe(true);

    const storedSession = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(storedSession.status).toBe('revoked');
    expect(
      await prisma().refreshToken.count({
        where: { sessionId: session.sessionId, status: 'active' },
      }),
    ).toBe(0);
    expect(
      await prisma().authSecurityEvent.findFirst({
        where: {
          sessionId: session.sessionId,
          eventType: 'session_revoked',
        },
      }),
    ).not.toBeNull();

    await api()
      .get('/api/v1/__auth_probe__/me')
      .set('Authorization', bearer(session.accessToken))
      .expect(401);

    await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: session.refreshToken })
      .expect(401);
  });

  it('returns generic results for unknown tokens', async () => {
    const unknown = 'A'.repeat(43);

    await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: unknown })
      .expect(401);
    await api()
      .post('/api/v1/auth/logout')
      .send({ refresh_token: unknown })
      .expect(200);
  });

  it('rejects expired sessions, expired tokens and disabled users', async () => {
    const expiredSessionUser = await createUser();
    const expiredSession = await createSession(expiredSessionUser.id);
    await prisma().authSession.update({
      where: { id: expiredSession.sessionId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: expiredSession.refreshToken })
      .expect(401);

    const expiredTokenUser = await createUser();
    const expiredTokenSession = await createSession(expiredTokenUser.id);
    await prisma().refreshToken.updateMany({
      where: { sessionId: expiredTokenSession.sessionId, status: 'active' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: expiredTokenSession.refreshToken })
      .expect(401);

    const disabledUser = await createUser();
    const disabledSession = await createSession(disabledUser.id);
    await prisma().user.update({
      where: { id: disabledUser.id },
      data: { status: 'disabled' },
    });
    await api()
      .post('/api/v1/auth/refresh')
      .send({ refresh_token: disabledSession.refreshToken })
      .expect(401);
  });

  it('allows only one concurrent refresh for the same token', async () => {
    const user = await createUser();
    const session = await createSession(user.id);

    const results = await Promise.allSettled([
      refreshTokens.rotate(session.refreshToken, 'concurrent-refresh-1'),
      refreshTokens.rotate(session.refreshToken, 'concurrent-refresh-2'),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const storedSession = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(storedSession.status).toBe('revoked');
    expect(
      await prisma().refreshToken.count({
        where: { sessionId: session.sessionId, status: 'active' },
      }),
    ).toBe(0);
    expect(
      await prisma().authSecurityEvent.count({
        where: {
          sessionId: session.sessionId,
          eventType: 'refresh_token_replay_detected',
        },
      }),
    ).toBeGreaterThanOrEqual(1);
  });

  it('does not log access or refresh tokens', async () => {
    const user = await createUser();
    const session = await createSession(user.id);
    const hash = tokens.hashRefreshToken(session.refreshToken);

    const logs = ctx.logs.lines.join('\n');
    expect(logs).not.toContain(session.accessToken);
    expect(logs).not.toContain(session.refreshToken);
    expect(logs).not.toContain(hash);
  });

  it('keeps the revocation when the audit insert fails', async () => {
    const user = await createUser();
    const session = await createSession(user.id);
    await createAuditTrigger();

    try {
      await api()
        .post('/api/v1/auth/logout')
        .send({ refresh_token: session.refreshToken })
        .expect(500);
    } finally {
      await dropAuditTrigger();
    }

    const storedSession = await prisma().authSession.findUniqueOrThrow({
      where: { id: session.sessionId },
    });
    expect(storedSession.status).toBe('revoked');
    expect(
      await prisma().refreshToken.count({
        where: { sessionId: session.sessionId, status: 'active' },
      }),
    ).toBe(0);
  });
});
