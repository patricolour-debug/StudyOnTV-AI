import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfigService } from '../../src/common/config/config.service.js';
import { DatabaseService } from '../../src/common/database/database.service.js';
import { JsonLogger } from '../../src/common/logging/json.logger.js';
import type {
  Family,
  PrismaClient,
  User,
} from '../../src/generated/prisma/client.js';
import { MemoryLogWriter } from '../support/test-app.js';
import { getTestDatabaseUrl } from './support/test-database.js';

const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TEST_HMAC_KEY = 'db01-test-only-hmac-key';
const MIGRATION_NAME = '20261111073927_add_user_family_membership_models';

let database: DatabaseService;
let prisma: PrismaClient;
const createdUserIds: string[] = [];
const createdFamilyIds: string[] = [];

function mockCipher(seed: string): string {
  return `enc:v1:${Buffer.from(seed, 'utf8').toString('base64')}`;
}

function mockHash(seed: string): string {
  return createHmac('sha256', TEST_HMAC_KEY).update(seed).digest('hex');
}

const createUser = async (seed = randomUUID()): Promise<User> => {
  const user = await prisma.user.create({
    data: {
      wechatOpenidEncrypted: mockCipher(`openid:${seed}`),
      wechatOpenidHash: mockHash(`openid:${seed}`),
    },
  });
  createdUserIds.push(user.id);
  return user;
};

const createFamily = async (
  createdByUserId: string,
  name = 'Test family',
): Promise<Family> => {
  const family = await prisma.family.create({
    data: { name, createdByUserId },
  });
  createdFamilyIds.push(family.id);
  return family;
};

async function expectDatabaseError(
  operation: Promise<unknown>,
  code: string,
): Promise<void> {
  try {
    await operation;
    throw new Error(
      `Expected database error ${code}, but the operation succeeded`,
    );
  } catch (error) {
    const actualCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : undefined;

    if (actualCode !== code) {
      throw error;
    }
  }
}

beforeAll(async () => {
  const config = {
    databaseUrl: getTestDatabaseUrl(),
  } as unknown as AppConfigService;

  database = new DatabaseService(config, new JsonLogger(new MemoryLogWriter()));
  await database.onModuleInit();
  prisma = database.prisma;
});

afterAll(async () => {
  if (!prisma) {
    return;
  }

  await prisma.familyMember.deleteMany({
    where: { familyId: { in: createdFamilyIds } },
  });
  await prisma.family.deleteMany({
    where: { id: { in: createdFamilyIds } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: createdUserIds } },
  });

  const [remainingMembers, remainingFamilies, remainingUsers] =
    await Promise.all([
      prisma.familyMember.count({
        where: { familyId: { in: createdFamilyIds } },
      }),
      prisma.family.count({ where: { id: { in: createdFamilyIds } } }),
      prisma.user.count({ where: { id: { in: createdUserIds } } }),
    ]);

  expect(remainingMembers).toBe(0);
  expect(remainingFamilies).toBe(0);
  expect(remainingUsers).toBe(0);

  await database.onModuleDestroy();
});

describe('Database migrations', () => {
  it('applies the baseline and the DB-01 migration', async () => {
    const rows = await prisma.$queryRawUnsafe<{ migration_name: string }[]>(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY started_at ASC',
    );

    const names = rows.map((row) => row.migration_name);
    expect(names).toContain('20261111000000_init');
    expect(names).toContain(MIGRATION_NAME);
  });

  it('creates the three core tables', async () => {
    const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'families', 'family_members') ORDER BY table_name",
    );

    expect(rows.map((row) => row.table_name)).toEqual([
      'families',
      'family_members',
      'users',
    ]);
  });

  it('uses PostgreSQL uuid columns for primary keys', async () => {
    const rows = await prisma.$queryRawUnsafe<
      { table_name: string; data_type: string }[]
    >(
      "SELECT table_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id' AND table_name IN ('users', 'families', 'family_members')",
    );

    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.data_type).toBe('uuid');
    }
  });

  it('creates the expected enum types and values', async () => {
    const rows = await prisma.$queryRawUnsafe<
      { typname: string; enumlabel: string }[]
    >(
      "SELECT t.typname, e.enumlabel FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typname IN ('user_status', 'family_status', 'family_member_role', 'family_member_status') ORDER BY t.typname, e.enumsortorder",
    );

    const enums: Record<string, string[]> = {};
    for (const row of rows) {
      (enums[row.typname] ??= []).push(row.enumlabel);
    }

    expect(enums).toEqual({
      user_status: ['active', 'disabled'],
      family_status: ['active', 'archived'],
      family_member_role: ['owner', 'parent', 'viewer'],
      family_member_status: ['active', 'removed'],
    });
  });

  it('creates the required indexes', async () => {
    const rows = await prisma.$queryRawUnsafe<{ indexname: string }[]>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('users', 'families', 'family_members')",
    );
    const names = rows.map((row) => row.indexname);

    for (const expected of [
      'users_wechat_openid_hash_key',
      'users_wechat_unionid_hash_idx',
      'families_created_by_user_id_idx',
      'families_status_idx',
      'family_members_family_id_user_id_key',
      'family_members_family_id_status_idx',
      'family_members_user_id_status_idx',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('defines restrict delete and cascade update foreign keys', async () => {
    const rows = await prisma.$queryRawUnsafe<
      { conname: string; confdeltype: string; confupdtype: string }[]
    >(
      "SELECT conname, confdeltype::text AS confdeltype, confupdtype::text AS confupdtype FROM pg_constraint WHERE conname IN ('families_created_by_user_id_fkey', 'family_members_family_id_fkey', 'family_members_user_id_fkey')",
    );

    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.confdeltype).toBe('r');
      expect(row.confupdtype).toBe('c');
    }
  });
});

describe('users', () => {
  it('creates an internal user with UUIDv7 id and default status', async () => {
    const user = await createUser();

    expect(user.id).toMatch(UUID_V7_PATTERN);
    expect(user.status).toBe('active');
    expect(user.wechatUnionidEncrypted).toBeNull();
    expect(user.wechatUnionidHash).toBeNull();
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('rejects a duplicate wechat openid hash', async () => {
    const seed = randomUUID();
    const hash = mockHash(`openid:${seed}`);

    const user = await prisma.user.create({
      data: {
        wechatOpenidEncrypted: mockCipher(`openid:${seed}`),
        wechatOpenidHash: hash,
      },
    });
    createdUserIds.push(user.id);

    await expectDatabaseError(
      prisma.user.create({
        data: {
          wechatOpenidEncrypted: mockCipher(`openid:duplicate:${seed}`),
          wechatOpenidHash: hash,
        },
      }),
      'P2002',
    );
  });

  it('allows the same unionid hash on multiple internal users', async () => {
    const unionidHash = mockHash(`unionid:${randomUUID()}`);

    const first = await prisma.user.create({
      data: {
        wechatOpenidEncrypted: mockCipher(`openid:${randomUUID()}`),
        wechatOpenidHash: mockHash(`openid:${randomUUID()}`),
        wechatUnionidEncrypted: mockCipher(`unionid:${randomUUID()}`),
        wechatUnionidHash: unionidHash,
      },
    });
    const second = await prisma.user.create({
      data: {
        wechatOpenidEncrypted: mockCipher(`openid:${randomUUID()}`),
        wechatOpenidHash: mockHash(`openid:${randomUUID()}`),
        wechatUnionidEncrypted: mockCipher(`unionid:${randomUUID()}`),
        wechatUnionidHash: unionidHash,
      },
    });
    createdUserIds.push(first.id, second.id);

    expect(first.wechatUnionidHash).toBe(unionidHash);
    expect(second.wechatUnionidHash).toBe(unionidHash);
  });

  it('rejects inserting a user without the required openid hash', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        'INSERT INTO users (id, wechat_openid_encrypted, updated_at) VALUES ($1::uuid, $2, now())',
        randomUUID(),
        'enc:v1:required-field-test',
      ),
    ).rejects.toThrow(/null value|not-null/i);
  });

  it('rejects an invalid user status at the database level', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        "INSERT INTO users (id, wechat_openid_encrypted, wechat_openid_hash, status, updated_at) VALUES ($1::uuid, 'enc:v1:status-test', $2, 'deleted', now())",
        randomUUID(),
        mockHash(`openid:${randomUUID()}`),
      ),
    ).rejects.toThrow(/invalid input value for enum|invalid enum/i);
  });
});

describe('families', () => {
  it('creates a family linked to its creator', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id, 'Example family');

    expect(family.createdByUserId).toBe(owner.id);
    expect(family.status).toBe('active');

    const found = await prisma.family.findUnique({
      where: { id: family.id },
      include: { createdBy: true },
    });
    expect(found?.createdBy.id).toBe(owner.id);
  });

  it('rejects a family whose creator does not exist', async () => {
    await expectDatabaseError(
      prisma.family.create({
        data: {
          name: 'Orphan family',
          createdByUserId: randomUUID(),
        },
      }),
      'P2003',
    );
  });

  it('prevents deleting a user who created a family', async () => {
    const owner = await createUser();
    await createFamily(owner.id);

    await expectDatabaseError(
      prisma.user.delete({ where: { id: owner.id } }),
      'P2003',
    );
  });
});

describe('family_members', () => {
  it('creates an owner membership with default status and joinedAt', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);

    const member = await prisma.familyMember.create({
      data: { familyId: family.id, userId: owner.id, role: 'owner' },
    });

    expect(member.familyId).toBe(family.id);
    expect(member.userId).toBe(owner.id);
    expect(member.role).toBe('owner');
    expect(member.status).toBe('active');
    expect(member.joinedAt).toBeInstanceOf(Date);
  });

  it('rejects duplicate membership of the same user in one family', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);
    const user = await createUser();

    await prisma.familyMember.create({
      data: { familyId: family.id, userId: user.id, role: 'parent' },
    });

    await expectDatabaseError(
      prisma.familyMember.create({
        data: { familyId: family.id, userId: user.id, role: 'viewer' },
      }),
      'P2002',
    );
  });

  it('rejects a membership for a non-existent user', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);

    await expectDatabaseError(
      prisma.familyMember.create({
        data: { familyId: family.id, userId: randomUUID(), role: 'parent' },
      }),
      'P2003',
    );
  });

  it('rejects a membership for a non-existent family', async () => {
    const user = await createUser();

    await expectDatabaseError(
      prisma.familyMember.create({
        data: { familyId: randomUUID(), userId: user.id, role: 'parent' },
      }),
      'P2003',
    );
  });

  it('prevents deleting a user who is still a family member', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);
    const user = await createUser();
    await prisma.familyMember.create({
      data: { familyId: family.id, userId: user.id, role: 'parent' },
    });

    await expectDatabaseError(
      prisma.user.delete({ where: { id: user.id } }),
      'P2003',
    );
  });

  it('prevents deleting a family that still has members', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);
    await prisma.familyMember.create({
      data: { familyId: family.id, userId: owner.id, role: 'owner' },
    });

    await expectDatabaseError(
      prisma.family.delete({ where: { id: family.id } }),
      'P2003',
    );
  });

  it('allows deleting a family without members', async () => {
    const owner = await createUser();
    const family = await createFamily(owner.id);

    await prisma.family.delete({ where: { id: family.id } });

    const found = await prisma.family.findUnique({ where: { id: family.id } });
    expect(found).toBeNull();
  });
});
