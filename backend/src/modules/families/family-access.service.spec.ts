/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { FamilyMemberRole } from '../../generated/prisma/enums.js';
import type { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { FamilyAccessService } from './family-access.service.js';
import type { FamilyContext } from './interfaces/family-context.interface.js';

interface FakeDatabase {
  user: { findUnique: ReturnType<typeof vi.fn> };
  familyMember: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
}

function createHarness(): {
  service: FamilyAccessService;
  database: FakeDatabase;
} {
  const database: FakeDatabase = {
    user: {
      findUnique: vi.fn(async () => ({ status: 'active' })),
    },
    familyMember: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  };

  return {
    service: new FamilyAccessService({
      prisma: database,
    } as unknown as DatabaseService),
    database,
  };
}

function memberRecord(
  userId: string,
  familyId: string,
  role: FamilyMemberRole,
): Record<string, unknown> {
  const now = new Date('2026-11-17T12:00:00.000Z');
  return {
    id: randomUUID(),
    familyId,
    userId,
    role,
    status: 'active',
    joinedAt: now,
    createdAt: now,
    updatedAt: now,
    family: {
      id: familyId,
      name: 'Test Family',
      createdByUserId: userId,
      status: 'active',
      createdAt: now,
      updatedAt: now,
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

describe('FamilyAccessService', () => {
  it.each(['owner', 'parent', 'viewer'] as const)(
    'returns an active context for an active %s member',
    async (role) => {
      const harness = createHarness();
      const userId = randomUUID();
      const familyId = randomUUID();
      harness.database.familyMember.findFirst.mockResolvedValue(
        memberRecord(userId, familyId, role),
      );

      const context = await harness.service.getActiveFamilyContext(
        userId,
        familyId,
      );

      expect(context.member.role).toBe(role);
      expect(context.family.id).toBe(familyId);
      const [query] = harness.database.familyMember.findFirst.mock.calls[0] as [
        { where: Record<string, unknown> },
      ];
      expect(query.where).toMatchObject({
        userId,
        familyId,
        status: 'active',
        family: { status: 'active' },
      });
    },
  );

  it('rejects non-members and missing families with the same 404', async () => {
    const harness = createHarness();
    harness.database.familyMember.findFirst.mockResolvedValue(null);

    const nonMember = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), randomUUID()),
    );
    const missing = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), randomUUID()),
    );

    expect(nonMember.getStatus()).toBe(404);
    expect(nonMember.code).toBe(40400);
    expect(nonMember.message).toBe(missing.message);
    expect(nonMember.message).not.toContain('Test Family');
  });

  it('rejects removed memberships and archived families as not found', async () => {
    const harness = createHarness();
    harness.database.familyMember.findFirst.mockResolvedValue(null);

    const removed = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), randomUUID()),
    );
    const archived = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), randomUUID()),
    );

    expect(removed.code).toBe(40400);
    expect(archived.code).toBe(40400);
    expect(removed.message).toBe(archived.message);
  });

  it('rejects disabled users before querying memberships', async () => {
    const harness = createHarness();
    harness.database.user.findUnique.mockResolvedValue({
      status: 'disabled',
    });

    const error = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), randomUUID()),
    );

    expect(error.getStatus()).toBe(403);
    expect(error.code).toBe(40300);
    expect(harness.database.familyMember.findFirst).not.toHaveBeenCalled();
  });

  it('rejects invalid family IDs without querying the database', async () => {
    const harness = createHarness();

    const error = await captureError(
      harness.service.getActiveFamilyContext(randomUUID(), 'not-a-uuid'),
    );

    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe(40000);
    expect(harness.database.user.findUnique).not.toHaveBeenCalled();
  });

  it('enforces permissions from the central matrix', async () => {
    const harness = createHarness();
    const userId = randomUUID();
    const familyId = randomUUID();
    harness.database.familyMember.findFirst.mockResolvedValue(
      memberRecord(userId, familyId, 'viewer'),
    );

    const read = await harness.service.assertFamilyPermission(
      userId,
      familyId,
      'family:read',
    );
    expect(read.member.role).toBe('viewer');

    const denied = await captureError(
      harness.service.assertFamilyPermission(
        userId,
        familyId,
        'family:manage_settings',
      ),
    );
    expect(denied.getStatus()).toBe(403);
    expect(denied.code).toBe(40300);
  });

  it('lists only active memberships of active families', async () => {
    const harness = createHarness();
    const userId = randomUUID();
    const familyId = randomUUID();
    harness.database.familyMember.findMany.mockResolvedValue([
      memberRecord(userId, familyId, 'parent'),
    ]);

    const families = await harness.service.listActiveFamilies(userId);

    expect(families).toHaveLength(1);
    expect(families[0]).toMatchObject({
      id: familyId,
      name: 'Test Family',
      role: 'parent',
    });
    expect(harness.database.familyMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId,
          status: 'active',
          family: { status: 'active' },
          user: { status: 'active' },
        },
      }),
    );
  });

  it('returns a stable context shape', async () => {
    const harness = createHarness();
    const userId = randomUUID();
    const familyId = randomUUID();
    harness.database.familyMember.findFirst.mockResolvedValue(
      memberRecord(userId, familyId, 'owner'),
    );

    const context: FamilyContext = await harness.service.getActiveFamilyContext(
      userId,
      familyId,
    );

    expect(Object.keys(context).sort()).toEqual(['family', 'member', 'userId']);
    expect(context.userId).toBe(userId);
  });
});
