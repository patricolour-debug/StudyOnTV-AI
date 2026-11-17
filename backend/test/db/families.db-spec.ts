import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { AuthSessionService } from '../../src/modules/auth/auth-session.service.js';
import { FamilyAccessService } from '../../src/modules/families/family-access.service.js';
import { FamiliesService } from '../../src/modules/families/families.service.js';
import type { FamilyMemberRole } from '../../src/generated/prisma/enums.js';
import { FamilyGuardProbeController } from '../support/family-guard-probe.controller.js';
import { createTestApp, type TestAppContext } from '../support/test-app.js';

interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

interface CreatedFamily {
  id: string;
  name: string;
  status: 'active';
  role: 'owner';
  created_at: string;
}

interface FamilySummary {
  id: string;
  name: string;
  role: string;
  joined_at: string;
}

interface SelectedFamily extends FamilySummary {
  status: string;
  created_at: string;
}

interface CurrentFamilies {
  families: FamilySummary[];
  selected_family: SelectedFamily | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Families HTTP and PostgreSQL integration', () => {
  let ctx: TestAppContext;
  let database: DatabaseService;
  let sessions: AuthSessionService;
  let familiesService: FamiliesService;
  let access: FamilyAccessService;
  const createdUserIds: string[] = [];
  const createdFamilyIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp([FamilyGuardProbeController]);
    database = ctx.app.get(DatabaseService);
    sessions = ctx.app.get(AuthSessionService);
    familiesService = ctx.app.get(FamiliesService);
    access = ctx.app.get(FamilyAccessService);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }

    await dropFailMemberTrigger();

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
        wechatOpenidEncrypted: `enc:family-test:${randomUUID()}`,
        wechatOpenidHash: createHmac('sha256', 'family-db-test')
          .update(randomUUID())
          .digest('hex'),
      },
    });
    createdUserIds.push(user.id);

    const session = await sessions.createParentSession(user.id, {
      requestId: 'family-db-test',
    });

    return { id: user.id, token: session.accessToken };
  }

  async function createFamilyHttp(
    token: string,
    name = 'Test Family',
    requestId = `family-create-${randomUUID()}`,
  ): Promise<CreatedFamily> {
    const response = await api()
      .post('/api/v1/families')
      .set('Authorization', auth(token))
      .set('X-Request-Id', requestId)
      .send({ name })
      .expect(201);

    const body = response.body as ApiEnvelope<CreatedFamily>;
    expect(body.code).toBe(0);
    createdFamilyIds.push(body.data.id);
    return body.data;
  }

  async function createFamilyDirect(
    ownerId: string,
    name = 'Direct Family',
  ): Promise<string> {
    const result = await familiesService.createFamily(ownerId, name);
    createdFamilyIds.push(result.family.id);
    return result.family.id;
  }

  async function addMember(
    familyId: string,
    userId: string,
    role: FamilyMemberRole,
    status: 'active' | 'removed' = 'active',
  ): Promise<string> {
    const member = await prisma().familyMember.create({
      data: { familyId, userId, role, status },
    });
    return member.id;
  }

  async function getCurrent(
    token: string,
    familyId?: string,
    requestId = `family-current-${randomUUID()}`,
  ): Promise<ApiEnvelope<CurrentFamilies>> {
    const query = familyId ? `?family_id=${encodeURIComponent(familyId)}` : '';
    const response = await api()
      .get(`/api/v1/families/current${query}`)
      .set('Authorization', auth(token))
      .set('X-Request-Id', requestId)
      .expect(200);
    return response.body as ApiEnvelope<CurrentFamilies>;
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

  async function createFailMemberTrigger(): Promise<void> {
    await prisma().$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION _fail_family_member() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'forced family member failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await prisma().$executeRawUnsafe(`
      DROP TRIGGER IF EXISTS _fail_family_member_trigger ON family_members;
      CREATE TRIGGER _fail_family_member_trigger
      BEFORE INSERT ON family_members
      FOR EACH ROW EXECUTE FUNCTION _fail_family_member();
    `);
  }

  async function dropFailMemberTrigger(): Promise<void> {
    try {
      await database.prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS _fail_family_member_trigger ON family_members',
      );
      await database.prisma.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS _fail_family_member()',
      );
    } catch {
      // Best effort; the test database is disposable in CI.
    }
  }

  it('rejects unauthenticated family requests with 401', async () => {
    const create = await api()
      .post('/api/v1/families')
      .send({ name: 'No Auth' })
      .expect(401);
    expect((create.body as ApiEnvelope<unknown>).code).toBe(40100);

    const current = await api().get('/api/v1/families/current').expect(401);
    expect((current.body as ApiEnvelope<unknown>).code).toBe(40100);
  });

  it('creates a family and owner membership with the unified envelope', async () => {
    const owner = await createUser();
    const response = await api()
      .post('/api/v1/families')
      .set('Authorization', auth(owner.token))
      .set('X-Request-Id', 'family-create-request-0001')
      .send({ name: '  My Family  ' })
      .expect(201);

    const body = response.body as ApiEnvelope<CreatedFamily>;
    expect(body.code).toBe(0);
    expect(body.message).toBe('success');
    expect(body.data.id).toMatch(UUID_PATTERN);
    expect(body.data.name).toBe('My Family');
    expect(body.data.status).toBe('active');
    expect(body.data.role).toBe('owner');
    expect(body.data.created_at).toBeTruthy();
    expect(body.request_id).toBe('family-create-request-0001');
    expect(response.headers['x-request-id']).toBe('family-create-request-0001');
    expect(JSON.stringify(body.data)).not.toContain('user_id');
    expect(JSON.stringify(body.data)).not.toContain('created_by_user_id');
    createdFamilyIds.push(body.data.id);

    const family = await prisma().family.findUniqueOrThrow({
      where: { id: body.data.id },
    });
    expect(family.createdByUserId).toBe(owner.id);
    expect(family.name).toBe('My Family');
    expect(family.status).toBe('active');

    const member = await prisma().familyMember.findUniqueOrThrow({
      where: {
        familyId_userId: {
          familyId: body.data.id,
          userId: owner.id,
        },
      },
    });
    expect(member.role).toBe('owner');
    expect(member.status).toBe('active');
  });

  it('rejects forged identity, role, status and family fields', async () => {
    const owner = await createUser();
    const other = await createUser();

    const response = await api()
      .post('/api/v1/families')
      .set('Authorization', auth(owner.token))
      .send({
        name: 'Forged',
        user_id: other.id,
        role: 'parent',
        status: 'archived',
        created_by_user_id: other.id,
        family_id: randomUUID(),
      })
      .expect(400);

    expect((response.body as ApiEnvelope<unknown>).code).toBe(40000);
    for (const name of ['   ', 'x'.repeat(101)]) {
      await api()
        .post('/api/v1/families')
        .set('Authorization', auth(owner.token))
        .send({ name })
        .expect(400);
    }

    expect(
      await prisma().family.count({
        where: { createdByUserId: owner.id, name: 'Forged' },
      }),
    ).toBe(0);
  });

  it('lists one family and auto-selects it', async () => {
    const owner = await createUser();
    const family = await createFamilyHttp(owner.token, 'Only Family');

    const body = await getCurrent(
      owner.token,
      undefined,
      'family-current-request-0001',
    );
    expect(body.request_id).toBe('family-current-request-0001');
    expect(body.data.families).toHaveLength(1);
    expect(body.data.families[0]?.id).toBe(family.id);
    expect(body.data.families[0]?.role).toBe('owner');
    expect(body.data.selected_family?.id).toBe(family.id);
    expect(body.data.selected_family?.status).toBe('active');
    expect(body.data.selected_family?.role).toBe('owner');
    expect(body.data.selected_family?.created_at).toBe(family.created_at);
  });

  it('returns all families without selecting when multiple exist and supports explicit selection', async () => {
    const owner = await createUser();
    const first = await createFamilyHttp(owner.token, 'Family A');
    const second = await createFamilyHttp(owner.token, 'Family B');

    const unselected = await getCurrent(owner.token);
    expect(unselected.data.families).toHaveLength(2);
    expect(unselected.data.families.map((family) => family.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect(unselected.data.selected_family).toBeNull();

    const selected = await getCurrent(owner.token, second.id);
    expect(selected.data.families).toHaveLength(2);
    expect(selected.data.selected_family?.id).toBe(second.id);
    expect(selected.data.selected_family?.role).toBe('owner');
  });

  it("returns the same 404 for another user's family and a missing family", async () => {
    const owner = await createUser();
    const outsider = await createUser();
    const family = await createFamilyHttp(owner.token, 'Private Family');
    const missingFamilyId = randomUUID();

    const foreign = await api()
      .get(`/api/v1/families/current?family_id=${family.id}`)
      .set('Authorization', auth(outsider.token))
      .expect(404);
    const missing = await api()
      .get(`/api/v1/families/current?family_id=${missingFamilyId}`)
      .set('Authorization', auth(outsider.token))
      .expect(404);

    const foreignBody = foreign.body as ApiEnvelope<unknown>;
    const missingBody = missing.body as ApiEnvelope<unknown>;
    expect(foreignBody.code).toBe(40400);
    expect(missingBody.code).toBe(40400);
    expect(foreignBody.message).toBe(missingBody.message);
    expect(foreignBody.message).not.toContain('Private Family');
    expect(JSON.stringify(foreign.body)).not.toContain('Private Family');

    const own = await getCurrent(outsider.token);
    expect(own.data.families).toEqual([]);
    expect(own.data.selected_family).toBeNull();
  });

  it('rejects invalid family IDs and conflicting path/query IDs', async () => {
    const owner = await createUser();
    const first = await createFamilyHttp(owner.token, 'Family A');
    const second = await createFamilyHttp(owner.token, 'Family B');

    const invalid = await api()
      .get('/api/v1/families/current?family_id=not-a-uuid')
      .set('Authorization', auth(owner.token))
      .expect(400);
    expect((invalid.body as ApiEnvelope<unknown>).code).toBe(40000);

    const conflict = await api()
      .get(`/api/v1/__family_probe__/${first.id}?family_id=${second.id}`)
      .set('Authorization', auth(owner.token))
      .expect(400);
    expect((conflict.body as ApiEnvelope<unknown>).code).toBe(40000);

    const same = await api()
      .get(`/api/v1/__family_probe__/${first.id}?family_id=${first.id}`)
      .set('Authorization', auth(owner.token))
      .expect(200);
    expect(
      (same.body as ApiEnvelope<{ family_id: string }>).data.family_id,
    ).toBe(first.id);
  });

  it('requires a valid permission declaration and keeps optional routes protected', async () => {
    const owner = await createUser();
    const familyId = await createFamilyDirect(owner.id, 'Metadata Family');

    const noPermission = await api()
      .get(`/api/v1/__family_probe__/${familyId}/no-permission`)
      .set('Authorization', auth(owner.token))
      .expect(403);
    expect((noPermission.body as ApiEnvelope<unknown>).code).toBe(40300);

    const withPermission = await api()
      .get(`/api/v1/__family_probe__/${familyId}`)
      .set('Authorization', auth(owner.token))
      .expect(200);
    expect(
      (withPermission.body as ApiEnvelope<{ role: string }>).data.role,
    ).toBe('owner');

    const optionalRead = await api()
      .get('/api/v1/__family_probe__/optional/read')
      .set('Authorization', auth(owner.token))
      .expect(200);
    expect((optionalRead.body as ApiEnvelope<{ ok: boolean }>).data.ok).toBe(
      true,
    );

    const optionalNoPermission = await api()
      .get('/api/v1/__family_probe__/optional/no-permission')
      .set('Authorization', auth(owner.token))
      .expect(403);
    expect((optionalNoPermission.body as ApiEnvelope<unknown>).code).toBe(
      40300,
    );
  });

  it('enforces viewer read and denied manage-settings permissions through the guard', async () => {
    const owner = await createUser();
    const viewer = await createUser();
    const familyId = await createFamilyDirect(owner.id, 'Viewer Family');
    await addMember(familyId, viewer.id, 'viewer');

    const read = await api()
      .get(`/api/v1/__family_probe__/${familyId}`)
      .set('Authorization', auth(viewer.token))
      .expect(200);
    expect((read.body as ApiEnvelope<{ role: string }>).data.role).toBe(
      'viewer',
    );

    const denied = await api()
      .get(`/api/v1/__family_probe__/${familyId}/settings`)
      .set('Authorization', auth(viewer.token))
      .expect(403);
    expect((denied.body as ApiEnvelope<unknown>).code).toBe(40300);
  });

  it('enforces owner, parent and viewer permissions against real memberships', async () => {
    const owner = await createUser();
    const parent = await createUser();
    const viewer = await createUser();
    const familyId = await createFamilyDirect(owner.id, 'Permissions Family');
    await addMember(familyId, parent.id, 'parent');
    await addMember(familyId, viewer.id, 'viewer');

    await expect(
      access.assertFamilyPermission(
        owner.id,
        familyId,
        'family:manage_members',
      ),
    ).resolves.toMatchObject({ member: { role: 'owner' } });
    await expect(
      access.assertFamilyPermission(
        parent.id,
        familyId,
        'family:manage_content',
      ),
    ).resolves.toMatchObject({ member: { role: 'parent' } });
    await expect(
      access.assertFamilyPermission(viewer.id, familyId, 'family:read'),
    ).resolves.toMatchObject({ member: { role: 'viewer' } });

    await expect(
      access.assertFamilyPermission(
        parent.id,
        familyId,
        'family:manage_members',
      ),
    ).rejects.toMatchObject({ code: 40300 });
    await expect(
      access.assertFamilyPermission(
        viewer.id,
        familyId,
        'family:manage_content',
      ),
    ).rejects.toMatchObject({ code: 40300 });
  });

  it('rejects archived families, removed members and disabled users', async () => {
    const owner = await createUser();
    const removedUser = await createUser();
    const familyId = await createFamilyDirect(owner.id, 'Status Family');
    await addMember(familyId, removedUser.id, 'parent');

    await prisma().family.update({
      where: { id: familyId },
      data: { status: 'archived' },
    });
    await expect(
      access.getActiveFamilyContext(owner.id, familyId),
    ).rejects.toMatchObject({ code: 40400 });
    const archived = await api()
      .get(`/api/v1/families/current?family_id=${familyId}`)
      .set('Authorization', auth(owner.token))
      .expect(404);
    expect((archived.body as ApiEnvelope<unknown>).code).toBe(40400);

    const ownerCurrent = await getCurrent(owner.token);
    expect(ownerCurrent.data.families).toEqual([]);
    expect(ownerCurrent.data.selected_family).toBeNull();

    const activeFamilyId = await createFamilyDirect(owner.id, 'Active Family');
    await addMember(activeFamilyId, removedUser.id, 'parent');
    const member = await prisma().familyMember.findUniqueOrThrow({
      where: {
        familyId_userId: {
          familyId: activeFamilyId,
          userId: removedUser.id,
        },
      },
    });
    await prisma().familyMember.update({
      where: { id: member.id },
      data: { status: 'removed' },
    });
    await expect(
      access.getActiveFamilyContext(removedUser.id, activeFamilyId),
    ).rejects.toMatchObject({ code: 40400 });

    await prisma().user.update({
      where: { id: removedUser.id },
      data: { status: 'disabled' },
    });
    await expect(
      access.getActiveFamilyContext(removedUser.id, activeFamilyId),
    ).rejects.toMatchObject({ code: 40300 });
    await api()
      .get('/api/v1/families/current')
      .set('Authorization', auth(removedUser.token))
      .expect(401);
  });

  it('enforces the unique family member constraint', async () => {
    const owner = await createUser();
    const familyId = await createFamilyDirect(owner.id, 'Unique Family');

    await expectDbError(
      prisma().familyMember.create({
        data: { familyId, userId: owner.id, role: 'parent', status: 'active' },
      }),
      'P2002',
    );
  });

  it('rolls back the family when owner membership creation fails', async () => {
    const owner = await createUser();
    await createFailMemberTrigger();

    try {
      await expect(
        familiesService.createFamily(owner.id, 'Rollback Family'),
      ).rejects.toThrow();
    } finally {
      await dropFailMemberTrigger();
    }

    expect(
      await prisma().family.count({
        where: { createdByUserId: owner.id, name: 'Rollback Family' },
      }),
    ).toBe(0);
    expect(
      await prisma().familyMember.count({ where: { userId: owner.id } }),
    ).toBe(0);
  });
});
