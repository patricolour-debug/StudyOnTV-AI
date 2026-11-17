import { createHmac, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { AuthSessionService } from '../../src/modules/auth/auth-session.service.js';
import { RefreshTokenService } from '../../src/modules/auth/refresh-token.service.js';
import { createTestApp, type TestAppContext } from '../support/test-app.js';
import { FamilyGuardProbeController } from '../support/family-guard-probe.controller.js';
import {
  TEST_AUTH_JWT_AUDIENCE,
  TEST_AUTH_JWT_ISSUER,
  TEST_JWT_ACCESS_SECRET,
} from '../support/auth-test-config.js';

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

interface UserSession {
  id: string;
  accessToken: string;
  refreshToken: string;
}

interface ChildData {
  id: string;
  nickname: string;
  grade: string;
  status: string;
}

describe('SEC-01 family isolation security baseline', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let sessions: AuthSessionService;
  let refreshTokens: RefreshTokenService;
  const createdUserIds: string[] = [];
  const createdFamilyIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp([FamilyGuardProbeController]);
    database = ctx.app.get(DatabaseService);
    sessions = ctx.app.get(AuthSessionService);
    refreshTokens = ctx.app.get(RefreshTokenService);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }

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
    await database.prisma.child.deleteMany({
      where: { familyId: { in: createdFamilyIds } },
    });
    await database.prisma.familyMember.deleteMany({
      where: {
        OR: [
          { familyId: { in: createdFamilyIds } },
          { userId: { in: createdUserIds } },
        ],
      },
    });
    await database.prisma.family.deleteMany({
      where: { id: { in: createdFamilyIds } },
    });
    await database.prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
    await ctx.app.close();
  });

  const prisma = (): DatabaseService['prisma'] => database.prisma;

  function api(): ReturnType<typeof request> {
    return request(ctx.app.getHttpServer() as App);
  }

  function auth(token: string): string {
    return `Bearer ${token}`;
  }

  async function createUserSession(): Promise<UserSession> {
    const user = await prisma().user.create({
      data: {
        wechatOpenidEncrypted: `enc:sec-test:${randomUUID()}`,
        wechatOpenidHash: createHmac('sha256', 'sec-family-test')
          .update(randomUUID())
          .digest('hex'),
      },
    });
    createdUserIds.push(user.id);

    const session = await sessions.createParentSession(user.id, {
      requestId: 'sec-family-test',
    });
    return {
      id: user.id,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    };
  }

  async function createFamily(
    ownerToken: string,
    name = 'Security Family',
  ): Promise<string> {
    const response = await api()
      .post('/api/v1/families')
      .set('Authorization', auth(ownerToken))
      .send({ name })
      .expect(201);
    const body = response.body as ApiEnvelope<{ id: string }>;
    createdFamilyIds.push(body.data.id);
    return body.data.id;
  }

  async function addMember(
    familyId: string,
    userId: string,
    role: 'owner' | 'parent' | 'viewer',
  ): Promise<void> {
    await prisma().familyMember.create({
      data: { familyId, userId, role, status: 'active' },
    });
  }

  function familyCurrentPath(familyId: string): string {
    return `/api/v1/families/current?family_id=${encodeURIComponent(familyId)}`;
  }

  function childrenPath(familyId: string, childId?: string): string {
    const query = `family_id=${encodeURIComponent(familyId)}`;
    return childId
      ? `/api/v1/children/${childId}?${query}`
      : `/api/v1/children?${query}`;
  }

  async function createChild(
    token: string,
    familyId: string,
    nickname = 'Security Child',
    grade = 'primary_3',
  ): Promise<ChildData> {
    const response = await api()
      .post(childrenPath(familyId))
      .set('Authorization', auth(token))
      .send({ nickname, grade })
      .expect(201);
    return (response.body as ApiEnvelope<ChildData>).data;
  }

  it('rejects both family and child endpoints after the session is revoked', async () => {
    const owner = await createUserSession();
    const familyId = await createFamily(
      owner.accessToken,
      'Revoked Session Family',
    );
    await createChild(owner.accessToken, familyId, 'Revoked Child');

    await api()
      .get(familyCurrentPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(200);
    await api()
      .get(childrenPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(200);

    await refreshTokens.logout(owner.refreshToken, 'security-revoke-test');

    const familyResponse = await api()
      .get(familyCurrentPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(401);
    const childrenResponse = await api()
      .get(childrenPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(401);

    expect((familyResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
    expect((childrenResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
  });

  it('rejects malformed and expired tokens on both family and child endpoints', async () => {
    const owner = await createUserSession();
    const familyId = await createFamily(owner.accessToken, 'Token Family');
    await createChild(owner.accessToken, familyId, 'Token Child');
    const now = Math.floor(Date.now() / 1000);
    const expiredToken = await new SignJWT({
      sid: randomUUID(),
      typ: 'parent_access',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(owner.id)
      .setIssuer(TEST_AUTH_JWT_ISSUER)
      .setAudience(TEST_AUTH_JWT_AUDIENCE)
      .setIssuedAt(now - 1000)
      .setExpirationTime(now - 60)
      .setJti(randomUUID())
      .sign(new TextEncoder().encode(TEST_JWT_ACCESS_SECRET));

    for (const token of ['not-a-jwt', expiredToken]) {
      const familyResponse = await api()
        .get(familyCurrentPath(familyId))
        .set('Authorization', auth(token))
        .expect(401);
      const childrenResponse = await api()
        .get(childrenPath(familyId))
        .set('Authorization', auth(token))
        .expect(401);
      expect((familyResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
      expect((childrenResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
    }
  });

  it('rejects both family and child endpoints after the user is disabled', async () => {
    const owner = await createUserSession();
    const familyId = await createFamily(
      owner.accessToken,
      'Disabled User Family',
    );
    await createChild(owner.accessToken, familyId, 'Disabled User Child');

    await prisma().user.update({
      where: { id: owner.id },
      data: { status: 'disabled' },
    });

    const familyResponse = await api()
      .get(familyCurrentPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(401);
    const childrenResponse = await api()
      .get(childrenPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .expect(401);

    expect((familyResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
    expect((childrenResponse.body as ApiEnvelope<unknown>).code).toBe(40100);
  });

  it('blocks non-members from reading, creating and updating another family and child', async () => {
    const outsider = await createUserSession();
    const ownerB = await createUserSession();
    const familyA = await createFamily(outsider.accessToken, 'Family A');
    const familyB = await createFamily(ownerB.accessToken, 'Family B');
    const childB = await createChild(
      ownerB.accessToken,
      familyB,
      'Family B Private Child',
      'primary_5',
    );

    const familyRead = await api()
      .get(familyCurrentPath(familyB))
      .set('Authorization', auth(outsider.accessToken))
      .expect(404);
    const childList = await api()
      .get(childrenPath(familyB))
      .set('Authorization', auth(outsider.accessToken))
      .expect(404);
    const childCreate = await api()
      .post(childrenPath(familyB))
      .set('Authorization', auth(outsider.accessToken))
      .send({ nickname: 'Injected Child', grade: 'primary_1' })
      .expect(404);
    const childUpdateViaB = await api()
      .patch(childrenPath(familyB, childB.id))
      .set('Authorization', auth(outsider.accessToken))
      .send({ nickname: 'Injected Update' })
      .expect(404);

    expect((familyRead.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect((childList.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect((childCreate.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect((childUpdateViaB.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect(JSON.stringify(childList.body)).not.toContain(
      'Family B Private Child',
    );

    const crossChildRead = await api()
      .get(childrenPath(familyA, childB.id))
      .set('Authorization', auth(outsider.accessToken))
      .expect(404);
    const crossChildUpdate = await api()
      .patch(childrenPath(familyA, childB.id))
      .set('Authorization', auth(outsider.accessToken))
      .send({ nickname: 'Cross Family Update' })
      .expect(404);
    expect((crossChildRead.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect((crossChildUpdate.body as ApiEnvelope<unknown>).code).toBe(40400);

    const missingChild = await api()
      .get(childrenPath(familyA, randomUUID()))
      .set('Authorization', auth(outsider.accessToken))
      .expect(404);
    const crossBody = crossChildRead.body as ApiEnvelope<unknown>;
    const missingBody = missingChild.body as ApiEnvelope<unknown>;
    expect(missingBody.code).toBe(crossBody.code);
    expect(missingBody.message).toBe(crossBody.message);

    const stored = await prisma().child.findUniqueOrThrow({
      where: { id: childB.id },
    });
    expect(stored.nickname).toBe('Family B Private Child');
    expect(stored.grade).toBe('primary_5');
    expect(stored.status).toBe('active');
    expect(await prisma().child.count({ where: { familyId: familyB } })).toBe(
      1,
    );
  });

  it('rejects camelCase and protected body fields instead of trusting client ownership', async () => {
    const owner = await createUserSession();
    const familyId = await createFamily(
      owner.accessToken,
      'Forged Body Family',
    );

    const response = await api()
      .post(childrenPath(familyId))
      .set('Authorization', auth(owner.accessToken))
      .send({
        nickname: 'Forged Child',
        grade: 'primary_2',
        familyId,
        userId: owner.id,
        role: 'owner',
        status: 'inactive',
        createdByUserId: owner.id,
      })
      .expect(400);

    expect((response.body as ApiEnvelope<unknown>).code).toBe(40000);
    expect(await prisma().child.count({ where: { familyId } })).toBe(0);
  });

  it('does not expose or modify children after a member is removed or the family is archived', async () => {
    const owner = await createUserSession();
    const removedMember = await createUserSession();
    const archivedFamily = await createFamily(
      owner.accessToken,
      'Archived Family',
    );
    await createChild(owner.accessToken, archivedFamily, 'Archived Child');
    await prisma().family.update({
      where: { id: archivedFamily },
      data: { status: 'archived' },
    });

    await api()
      .get(childrenPath(archivedFamily))
      .set('Authorization', auth(owner.accessToken))
      .expect(404);
    await api()
      .get(childrenPath(archivedFamily))
      .set('Authorization', auth(removedMember.accessToken))
      .expect(404);

    const activeFamily = await createFamily(
      owner.accessToken,
      'Removal Family',
    );
    const child = await createChild(
      owner.accessToken,
      activeFamily,
      'Removal Child',
    );
    await addMember(activeFamily, removedMember.id, 'parent');
    const membership = await prisma().familyMember.findUniqueOrThrow({
      where: {
        familyId_userId: {
          familyId: activeFamily,
          userId: removedMember.id,
        },
      },
    });
    await prisma().familyMember.update({
      where: { id: membership.id },
      data: { status: 'removed' },
    });

    const list = await api()
      .get(childrenPath(activeFamily))
      .set('Authorization', auth(removedMember.accessToken))
      .expect(404);
    const detail = await api()
      .get(childrenPath(activeFamily, child.id))
      .set('Authorization', auth(removedMember.accessToken))
      .expect(404);
    expect((list.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect((detail.body as ApiEnvelope<unknown>).code).toBe(40400);
  });

  it('rejects invalid permission metadata and does not physically delete children', async () => {
    const owner = await createUserSession();
    const familyId = await createFamily(owner.accessToken, 'Metadata Family');
    const child = await createChild(owner.accessToken, familyId, 'Kept Child');

    const invalidMetadata = await api()
      .get(`/api/v1/__family_probe__/${familyId}/invalid-permission`)
      .set('Authorization', auth(owner.accessToken))
      .expect(403);
    expect((invalidMetadata.body as ApiEnvelope<unknown>).code).toBe(40300);

    const deleteResponse = await api()
      .delete(childrenPath(familyId, child.id))
      .set('Authorization', auth(owner.accessToken))
      .expect(404);
    expect((deleteResponse.body as ApiEnvelope<unknown>).code).toBe(40400);

    const stored = await prisma().child.findUniqueOrThrow({
      where: { id: child.id },
    });
    expect(stored.nickname).toBe('Kept Child');
    expect(stored.status).toBe('active');
  });
});
