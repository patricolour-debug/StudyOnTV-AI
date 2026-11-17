/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { FamilyMemberRole } from '../../generated/prisma/enums.js';
import type { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { FamiliesService } from './families.service.js';
import type { FamilyAccessService } from './family-access.service.js';
import type { FamilyContext } from './interfaces/family-context.interface.js';

interface FakeUser {
  id: string;
  status: 'active' | 'disabled';
}

interface FakeFamily {
  id: string;
  name: string;
  createdByUserId: string;
  status: 'active';
  createdAt: Date;
  updatedAt: Date;
}

interface FakeMember {
  id: string;
  familyId: string;
  userId: string;
  role: FamilyMemberRole;
  status: 'active';
  joinedAt: Date;
}

function context(
  userId: string,
  familyId: string,
  role: FamilyMemberRole = 'owner',
): FamilyContext {
  const now = new Date('2026-11-17T12:00:00.000Z');
  return {
    userId,
    family: {
      id: familyId,
      name: 'Test Family',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    member: {
      id: randomUUID(),
      role,
      status: 'active',
      joinedAt: now,
    },
  };
}

function createHarness(userStatus: 'active' | 'disabled' = 'active'): {
  service: FamiliesService;
  access: {
    listActiveFamilies: ReturnType<typeof vi.fn>;
    getActiveFamilyContext: ReturnType<typeof vi.fn>;
  };
  prisma: {
    $transaction: ReturnType<typeof vi.fn>;
    family: { create: ReturnType<typeof vi.fn> };
  };
  families: FakeFamily[];
  members: FakeMember[];
  userId: string;
  failMemberCreate: (value: boolean) => void;
} {
  const userId = randomUUID();
  const users = new Map<string, FakeUser>([
    [userId, { id: userId, status: userStatus }],
  ]);
  const families: FakeFamily[] = [];
  const members: FakeMember[] = [];
  let failMember = false;
  const now = new Date('2026-11-17T12:00:00.000Z');

  const tx = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return users.get(where.id) ?? null;
      }),
    },
    family: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: { name: string; createdByUserId: string; status: 'active' };
        }) => {
          const family: FakeFamily = {
            id: randomUUID(),
            name: data.name,
            createdByUserId: data.createdByUserId,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          families.push(family);
          return family;
        },
      ),
    },
    familyMember: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            familyId: string;
            userId: string;
            role: FamilyMemberRole;
            status: 'active';
          };
        }) => {
          if (failMember) {
            throw new Error('forced member failure');
          }
          const member: FakeMember = {
            id: randomUUID(),
            ...data,
            joinedAt: now,
          };
          members.push(member);
          return member;
        },
      ),
    },
  };

  const prisma = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => {
      const familyCount = families.length;
      const memberCount = members.length;
      try {
        return await callback(tx);
      } catch (error) {
        families.splice(familyCount);
        members.splice(memberCount);
        throw error;
      }
    }),
    family: tx.family,
  };

  const access = {
    listActiveFamilies: vi.fn(),
    getActiveFamilyContext: vi.fn(),
  };

  return {
    service: new FamiliesService(
      { prisma } as unknown as DatabaseService,
      access as unknown as FamilyAccessService,
    ),
    access,
    prisma,
    families,
    members,
    userId,
    failMemberCreate: (value: boolean) => {
      failMember = value;
    },
  };
}

async function captureError(
  operation: Promise<unknown>,
): Promise<AppException> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof AppException) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected operation to fail');
}

describe('FamiliesService.createFamily', () => {
  it('creates a family and owner membership in one transaction', async () => {
    const harness = createHarness();

    const result = await harness.service.createFamily(
      harness.userId,
      '  My Family  ',
    );

    expect(result.family.name).toBe('My Family');
    expect(result.family.createdAt).toBeInstanceOf(Date);
    expect(result.member.role).toBe('owner');
    expect(result.member.status).toBe('active');
    expect(harness.families).toHaveLength(1);
    expect(harness.members).toHaveLength(1);
    expect(harness.members[0]).toMatchObject({
      familyId: result.family.id,
      userId: harness.userId,
      role: 'owner',
      status: 'active',
    });
    expect(harness.prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects creation for a disabled user without creating data', async () => {
    const harness = createHarness('disabled');

    const error = await captureError(
      harness.service.createFamily(harness.userId, 'Family'),
    );

    expect(error.getStatus()).toBe(403);
    expect(error.code).toBe(40300);
    expect(harness.families).toHaveLength(0);
    expect(harness.members).toHaveLength(0);
  });

  it.each(['', '   ', 'x'.repeat(101)])(
    'rejects an invalid family name without a transaction',
    async (name) => {
      const harness = createHarness();

      const error = await captureError(
        harness.service.createFamily(harness.userId, name),
      );

      expect(error.getStatus()).toBe(400);
      expect(error.code).toBe(40000);
      expect(harness.prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('rolls back the family if owner membership creation fails', async () => {
    const harness = createHarness();
    harness.failMemberCreate(true);

    await expect(
      harness.service.createFamily(harness.userId, 'Rollback Family'),
    ).rejects.toThrow('forced member failure');

    expect(harness.families).toHaveLength(0);
    expect(harness.members).toHaveLength(0);
  });
});

describe('FamiliesService.getCurrentFamilies', () => {
  it('returns no selection when the user has no families', async () => {
    const harness = createHarness();
    harness.access.listActiveFamilies.mockResolvedValue([]);

    const result = await harness.service.getCurrentFamilies(harness.userId);

    expect(result).toEqual({ families: [], selectedFamily: null });
    expect(harness.access.getActiveFamilyContext).not.toHaveBeenCalled();
  });

  it('auto-selects the only active family', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    harness.access.listActiveFamilies.mockResolvedValue([
      {
        id: familyId,
        name: 'Only Family',
        role: 'owner',
        joinedAt: new Date(),
      },
    ]);
    harness.access.getActiveFamilyContext.mockResolvedValue(
      context(harness.userId, familyId),
    );

    const result = await harness.service.getCurrentFamilies(harness.userId);

    expect(result.selectedFamily?.id).toBe(familyId);
    expect(result.families).toHaveLength(1);
  });

  it('does not select when multiple active families exist', async () => {
    const harness = createHarness();
    harness.access.listActiveFamilies.mockResolvedValue([
      {
        id: randomUUID(),
        name: 'A',
        role: 'owner',
        joinedAt: new Date(),
      },
      {
        id: randomUUID(),
        name: 'B',
        role: 'parent',
        joinedAt: new Date(),
      },
    ]);

    const result = await harness.service.getCurrentFamilies(harness.userId);

    expect(result.families).toHaveLength(2);
    expect(result.selectedFamily).toBeNull();
    expect(harness.access.getActiveFamilyContext).not.toHaveBeenCalled();
  });

  it('selects an explicitly requested family only after access lookup', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    harness.access.listActiveFamilies.mockResolvedValue([
      {
        id: familyId,
        name: 'Selected Family',
        role: 'viewer',
        joinedAt: new Date(),
      },
    ]);
    harness.access.getActiveFamilyContext.mockResolvedValue(
      context(harness.userId, familyId, 'viewer'),
    );

    const result = await harness.service.getCurrentFamilies(
      harness.userId,
      familyId,
    );

    expect(result.selectedFamily).toMatchObject({
      id: familyId,
      role: 'viewer',
      status: 'active',
    });
    expect(harness.access.getActiveFamilyContext).toHaveBeenCalledWith(
      harness.userId,
      familyId,
    );
  });

  it('propagates a not-found access error without leaking family data', async () => {
    const harness = createHarness();
    harness.access.listActiveFamilies.mockResolvedValue([]);
    harness.access.getActiveFamilyContext.mockRejectedValue(
      new AppException(404, 40400, '家庭不存在或无权访问'),
    );

    const error = await captureError(
      harness.service.getCurrentFamilies(harness.userId, randomUUID()),
    );

    expect(error.getStatus()).toBe(404);
    expect(error.code).toBe(40400);
    expect(error.message).not.toContain('Family');
  });
});
