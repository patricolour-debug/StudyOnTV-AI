import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { AuthSessionService } from '../../src/modules/auth/auth-session.service.js';
import { createTestApp, type TestAppContext } from '../support/test-app.js';

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

interface ChildData {
  id: string;
  nickname: string;
  grade: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ChildList {
  children: ChildData[];
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Children HTTP and PostgreSQL integration', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let sessions: AuthSessionService;
  const createdUserIds: string[] = [];
  const createdFamilyIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp([]);
    database = ctx.app.get(DatabaseService);
    sessions = ctx.app.get(AuthSessionService);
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

  async function createUser(): Promise<{ id: string; token: string }> {
    const user = await prisma().user.create({
      data: {
        wechatOpenidEncrypted: `enc:child-test:${randomUUID()}`,
        wechatOpenidHash: createHmac('sha256', 'child-db-test')
          .update(randomUUID())
          .digest('hex'),
      },
    });
    createdUserIds.push(user.id);

    const session = await sessions.createParentSession(user.id, {
      requestId: 'child-db-test',
    });
    return { id: user.id, token: session.accessToken };
  }

  async function createFamily(
    ownerToken: string,
    name = 'Test Family',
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

  function childPath(familyId: string, childId?: string): string {
    const query = `family_id=${encodeURIComponent(familyId)}`;
    return childId
      ? `/api/v1/children/${childId}?${query}`
      : `/api/v1/children?${query}`;
  }

  async function createChild(
    token: string,
    familyId: string,
    body: Record<string, unknown> = {
      nickname: '小明',
      grade: 'primary_3',
    },
    requestId = `child-create-${randomUUID()}`,
  ): Promise<ChildData> {
    const response = await api()
      .post(childPath(familyId))
      .set('Authorization', auth(token))
      .set('X-Request-Id', requestId)
      .send(body)
      .expect(201);
    const envelope = response.body as ApiEnvelope<ChildData>;
    expect(envelope.code).toBe(0);
    return envelope.data;
  }

  async function listChildren(
    token: string,
    familyId: string,
    includeInactive?: boolean,
  ): Promise<ApiEnvelope<ChildList>> {
    const suffix =
      includeInactive === undefined
        ? ''
        : `&include_inactive=${String(includeInactive)}`;
    const response = await api()
      .get(`${childPath(familyId)}${suffix}`)
      .set('Authorization', auth(token))
      .expect(200);
    return response.body as ApiEnvelope<ChildList>;
  }

  it('rejects unauthenticated child requests', async () => {
    const familyId = randomUUID();
    for (const [method, path] of [
      ['post', `/api/v1/children?family_id=${familyId}`],
      ['get', `/api/v1/children?family_id=${familyId}`],
      ['get', `/api/v1/children/${randomUUID()}?family_id=${familyId}`],
      ['patch', `/api/v1/children/${randomUUID()}?family_id=${familyId}`],
    ] as const) {
      const response = await api()[method](path).expect(401);
      expect((response.body as ApiEnvelope<unknown>).code).toBe(40100);
    }
  });

  it('requires a valid family_id query parameter', async () => {
    const owner = await createUser();

    for (const path of [
      '/api/v1/children',
      '/api/v1/children?family_id=not-a-uuid',
      `/api/v1/children/${randomUUID()}?family_id=not-a-uuid`,
    ]) {
      const response = await api()
        .get(path)
        .set('Authorization', auth(owner.token))
        .expect(400);
      expect((response.body as ApiEnvelope<unknown>).code).toBe(40000);
    }

    await api()
      .post('/api/v1/children')
      .set('Authorization', auth(owner.token))
      .send({ nickname: '小明', grade: 'primary_3' })
      .expect(400);
  });

  it('lets owner and parent create and update children while viewer can only read', async () => {
    const owner = await createUser();
    const parent = await createUser();
    const viewer = await createUser();
    const familyId = await createFamily(owner.token, 'Role Family');
    await addMember(familyId, parent.id, 'parent');
    await addMember(familyId, viewer.id, 'viewer');

    const child = await createChild(owner.token, familyId, {
      nickname: ' 小明 ',
      grade: 'primary_3',
    });
    expect(child.nickname).toBe('小明');
    expect(child.grade).toBe('primary_3');
    expect(child.status).toBe('active');
    expect(child.created_at).toBeTruthy();

    const stored = await prisma().child.findUniqueOrThrow({
      where: { id: child.id },
    });
    expect(stored.familyId).toBe(familyId);
    expect(stored.status).toBe('active');

    const updated = await api()
      .patch(childPath(familyId, child.id))
      .set('Authorization', auth(owner.token))
      .send({ nickname: '小明同学', grade: 'primary_4' })
      .expect(200);
    expect((updated.body as ApiEnvelope<ChildData>).data).toMatchObject({
      nickname: '小明同学',
      grade: 'primary_4',
    });

    const parentChild = await createChild(parent.token, familyId, {
      nickname: 'Parent Child',
      grade: 'primary_1',
    });
    await api()
      .patch(childPath(familyId, parentChild.id))
      .set('Authorization', auth(parent.token))
      .send({ grade: 'primary_2' })
      .expect(200);

    await api()
      .get(childPath(familyId, child.id))
      .set('Authorization', auth(viewer.token))
      .expect(200);

    const viewerCreate = await api()
      .post(childPath(familyId))
      .set('Authorization', auth(viewer.token))
      .send({ nickname: 'Viewer Child', grade: 'primary_1' })
      .expect(403);
    expect((viewerCreate.body as ApiEnvelope<unknown>).code).toBe(40300);

    const viewerUpdate = await api()
      .patch(childPath(familyId, child.id))
      .set('Authorization', auth(viewer.token))
      .send({ nickname: 'Changed' })
      .expect(403);
    expect((viewerUpdate.body as ApiEnvelope<unknown>).code).toBe(40300);
  });

  it('rejects unknown/forged fields and fixed status/ownership', async () => {
    const owner = await createUser();
    const other = await createUser();
    const familyId = await createFamily(owner.token, 'Forged Family');

    const response = await api()
      .post(childPath(familyId))
      .set('Authorization', auth(owner.token))
      .send({
        nickname: 'Forged',
        grade: 'primary_1',
        family_id: familyId,
        user_id: other.id,
        status: 'inactive',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .expect(400);
    expect((response.body as ApiEnvelope<unknown>).code).toBe(40000);
    expect(
      await prisma().child.count({ where: { familyId, nickname: 'Forged' } }),
    ).toBe(0);

    await api()
      .post(childPath(familyId))
      .set('Authorization', auth(owner.token))
      .send({ nickname: 'Bad Grade', grade: 'primary_99' })
      .expect(400);
    for (const nickname of ['   ', 'x'.repeat(51)]) {
      await api()
        .post(childPath(familyId))
        .set('Authorization', auth(owner.token))
        .send({ nickname, grade: 'primary_1' })
        .expect(400);
    }
  });

  it('filters inactive children by default and supports include_inactive', async () => {
    const owner = await createUser();
    const familyId = await createFamily(owner.token, 'Status Family');
    const active = await createChild(owner.token, familyId, {
      nickname: 'Active Child',
      grade: 'primary_1',
    });
    const inactive = await createChild(owner.token, familyId, {
      nickname: 'Inactive Child',
      grade: 'primary_2',
    });

    await api()
      .patch(childPath(familyId, inactive.id))
      .set('Authorization', auth(owner.token))
      .send({ status: 'inactive' })
      .expect(200);

    const defaultList = await listChildren(owner.token, familyId);
    expect(defaultList.data.children.map((child) => child.id)).toEqual([
      active.id,
    ]);

    const withInactive = await listChildren(owner.token, familyId, true);
    expect(withInactive.data.children.map((child) => child.id).sort()).toEqual(
      [active.id, inactive.id].sort(),
    );

    const detail = await api()
      .get(childPath(familyId, inactive.id))
      .set('Authorization', auth(owner.token))
      .expect(200);
    expect((detail.body as ApiEnvelope<ChildData>).data.status).toBe(
      'inactive',
    );

    const restored = await api()
      .patch(childPath(familyId, inactive.id))
      .set('Authorization', auth(owner.token))
      .send({ status: 'active' })
      .expect(200);
    expect((restored.body as ApiEnvelope<ChildData>).data.status).toBe(
      'active',
    );

    await api()
      .get(`${childPath(familyId)}&include_inactive=not-a-boolean`)
      .set('Authorization', auth(owner.token))
      .expect(400);
  });

  it('prevents same-user cross-family IDOR with family A and child B', async () => {
    const owner = await createUser();
    const familyA = await createFamily(owner.token, 'Family A');
    const familyB = await createFamily(owner.token, 'Family B');
    const childB = await createChild(owner.token, familyB, {
      nickname: 'Family B Child',
      grade: 'primary_5',
    });

    const listA = await listChildren(owner.token, familyA);
    expect(listA.data.children).toEqual([]);

    const read = await api()
      .get(childPath(familyA, childB.id))
      .set('Authorization', auth(owner.token))
      .expect(404);
    expect((read.body as ApiEnvelope<unknown>).code).toBe(40400);
    expect(JSON.stringify(read.body)).not.toContain('Family B Child');

    const update = await api()
      .patch(childPath(familyA, childB.id))
      .set('Authorization', auth(owner.token))
      .send({ nickname: 'Cross Changed' })
      .expect(404);
    expect((update.body as ApiEnvelope<unknown>).code).toBe(40400);

    const stored = await prisma().child.findUniqueOrThrow({
      where: { id: childB.id },
    });
    expect(stored.familyId).toBe(familyB);
    expect(stored.nickname).toBe('Family B Child');

    const missing = await api()
      .get(childPath(familyA, randomUUID()))
      .set('Authorization', auth(owner.token))
      .expect(404);
    expect((missing.body as ApiEnvelope<unknown>).code).toBe(40400);
  });

  it('prevents a member of family A from accessing a family B child', async () => {
    const ownerA = await createUser();
    const ownerB = await createUser();
    const familyA = await createFamily(ownerA.token, 'A Family');
    const familyB = await createFamily(ownerB.token, 'B Family');
    const childB = await createChild(ownerB.token, familyB, {
      nickname: 'B Child',
      grade: 'primary_2',
    });

    const withFamilyB = await api()
      .get(childPath(familyB, childB.id))
      .set('Authorization', auth(ownerA.token))
      .expect(404);
    expect((withFamilyB.body as ApiEnvelope<unknown>).code).toBe(40400);

    const withFamilyA = await api()
      .get(childPath(familyA, childB.id))
      .set('Authorization', auth(ownerA.token))
      .expect(404);
    expect((withFamilyA.body as ApiEnvelope<unknown>).code).toBe(40400);
  });

  it('returns 400 for invalid child IDs and 404 for unknown children', async () => {
    const owner = await createUser();
    const familyId = await createFamily(owner.token, 'ID Family');

    await api()
      .get(childPath(familyId, 'not-a-uuid'))
      .set('Authorization', auth(owner.token))
      .expect(400);

    await api()
      .get(childPath(familyId, randomUUID()))
      .set('Authorization', auth(owner.token))
      .expect(404);

    await api()
      .patch(childPath(familyId, randomUUID()))
      .set('Authorization', auth(owner.token))
      .send({ nickname: 'Missing' })
      .expect(404);
  });

  it('propagates request_id and returns only necessary child fields', async () => {
    const owner = await createUser();
    const familyId = await createFamily(owner.token, 'Request ID Family');
    const response = await api()
      .post(childPath(familyId))
      .set('Authorization', auth(owner.token))
      .set('X-Request-Id', 'child-create-request-0001')
      .send({ nickname: '小明', grade: 'primary_1' })
      .expect(201);

    const body = response.body as ApiEnvelope<ChildData>;
    expect(body.request_id).toBe('child-create-request-0001');
    expect(response.headers['x-request-id']).toBe('child-create-request-0001');
    expect(Object.keys(body.data).sort()).toEqual([
      'created_at',
      'grade',
      'id',
      'nickname',
      'status',
      'updated_at',
    ]);
    expect(JSON.stringify(body.data)).not.toContain('family_id');
    expect(body.data.id).toMatch(UUID_PATTERN);
  });
});
