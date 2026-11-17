/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ChildGrade, ChildStatus } from '../../generated/prisma/enums.js';
import type { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ChildrenService } from './children.service.js';
import type { ChildRecord } from './interfaces/child.interface.js';

function createHarness(): {
  service: ChildrenService;
  children: ChildRecord[];
  childModel: {
    create: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
} {
  const children: ChildRecord[] = [];
  const now = new Date('2026-11-17T12:00:00.000Z');

  const childModel = {
    create: vi.fn(
      async ({
        data,
      }: {
        data: {
          familyId: string;
          nickname: string;
          grade: ChildGrade;
          status: ChildStatus;
        };
      }) => {
        const child: ChildRecord = {
          id: randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        children.push(child);
        return child;
      },
    ),
    findMany: vi.fn(
      async ({
        where,
      }: {
        where: { familyId: string; status?: ChildStatus };
      }) => {
        return children.filter(
          (child) =>
            child.familyId === where.familyId &&
            (where.status === undefined || child.status === where.status),
        );
      },
    ),
    findFirst: vi.fn(
      async ({ where }: { where: { id: string; familyId: string } }) => {
        return (
          children.find(
            (child) =>
              child.id === where.id && child.familyId === where.familyId,
          ) ?? null
        );
      },
    ),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string; familyId: string };
        data: Partial<Pick<ChildRecord, 'nickname' | 'grade' | 'status'>>;
      }) => {
        const child = children.find(
          (item) => item.id === where.id && item.familyId === where.familyId,
        );
        if (!child) {
          return { count: 0 };
        }
        Object.assign(child, data, { updatedAt: new Date() });
        return { count: 1 };
      },
    ),
  };

  const database = {
    prisma: { child: childModel },
  } as unknown as DatabaseService;

  return {
    service: new ChildrenService(database),
    children,
    childModel,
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

describe('ChildrenService', () => {
  it('creates an active child owned by the supplied family', async () => {
    const harness = createHarness();
    const familyId = randomUUID();

    const child = await harness.service.createChild(
      familyId,
      '  小明  ',
      'primary_3',
    );

    expect(child.familyId).toBe(familyId);
    expect(child.nickname).toBe('小明');
    expect(child.grade).toBe('primary_3');
    expect(child.status).toBe('active');
    expect(harness.children).toHaveLength(1);
  });

  it('rejects empty or overlong nicknames and invalid grades', async () => {
    const harness = createHarness();
    const familyId = randomUUID();

    for (const nickname of ['', '   ', 'x'.repeat(51)]) {
      const error = await captureError(
        harness.service.createChild(familyId, nickname, 'primary_1'),
      );
      expect(error.code).toBe(40000);
    }

    const invalidGrade = await captureError(
      harness.service.createChild(familyId, '小明', 'primary_99' as ChildGrade),
    );
    expect(invalidGrade.code).toBe(40000);
    expect(harness.children).toHaveLength(0);
  });

  it('updates nickname and grade with childId + familyId in the WHERE clause', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const child = await harness.service.createChild(
      familyId,
      '小明',
      'primary_1',
    );

    const updated = await harness.service.updateChild(familyId, child.id, {
      nickname: ' 小红 ',
      grade: 'primary_2',
    });

    expect(updated.nickname).toBe('小红');
    expect(updated.grade).toBe('primary_2');
    expect(harness.childModel.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: child.id, familyId },
      }),
    );
    expect(harness.childModel.findFirst).toHaveBeenLastCalledWith({
      where: { id: child.id, familyId },
    });
  });

  it('scopes detail reads by both child id and family id', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const child = await harness.service.createChild(
      familyId,
      'Detail Child',
      'primary_1',
    );

    await harness.service.getChild(familyId, child.id);

    expect(harness.childModel.findFirst).toHaveBeenLastCalledWith({
      where: { id: child.id, familyId },
    });
  });

  it('deactivates and reactivates a child', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const child = await harness.service.createChild(
      familyId,
      '小明',
      'primary_3',
    );

    const inactive = await harness.service.updateChild(familyId, child.id, {
      status: 'inactive',
    });
    expect(inactive.status).toBe('inactive');

    const active = await harness.service.updateChild(familyId, child.id, {
      status: 'active',
    });
    expect(active.status).toBe('active');
  });

  it('lists only active children by default and supports include_inactive', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const active = await harness.service.createChild(
      familyId,
      'Active',
      'primary_1',
    );
    const inactive = await harness.service.createChild(
      familyId,
      'Inactive',
      'primary_2',
    );
    await harness.service.updateChild(familyId, inactive.id, {
      status: 'inactive',
    });

    const defaultList = await harness.service.listChildren(familyId);
    expect(defaultList.map((child) => child.id)).toEqual([active.id]);

    const all = await harness.service.listChildren(familyId, true);
    expect(all.map((child) => child.id).sort()).toEqual(
      [active.id, inactive.id].sort(),
    );
    expect(harness.childModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { familyId, status: 'active' },
      }),
    );
    expect(harness.childModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { familyId } }),
    );
  });

  it('returns a uniform 404 for missing or cross-family children', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const otherFamilyId = randomUUID();
    const child = await harness.service.createChild(
      otherFamilyId,
      'Other',
      'primary_1',
    );

    const missing = await captureError(
      harness.service.getChild(familyId, randomUUID()),
    );
    const crossFamily = await captureError(
      harness.service.getChild(familyId, child.id),
    );

    expect(missing.code).toBe(40400);
    expect(crossFamily.code).toBe(40400);
    expect(missing.message).toBe(crossFamily.message);
    expect(missing.message).not.toContain('Other');
  });

  it('does not update a child from another family', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const otherFamilyId = randomUUID();
    const child = await harness.service.createChild(
      otherFamilyId,
      'Other',
      'primary_1',
    );

    const error = await captureError(
      harness.service.updateChild(familyId, child.id, { nickname: 'Changed' }),
    );

    expect(error.code).toBe(40400);
    expect(harness.children[0]?.nickname).toBe('Other');
  });

  it('rejects empty updates and invalid child IDs', async () => {
    const harness = createHarness();
    const familyId = randomUUID();
    const child = await harness.service.createChild(
      familyId,
      '小明',
      'primary_1',
    );

    const empty = await captureError(
      harness.service.updateChild(familyId, child.id, {}),
    );
    expect(empty.code).toBe(40000);

    const invalidId = await captureError(
      harness.service.getChild(familyId, 'not-a-uuid'),
    );
    expect(invalidId.code).toBe(40000);
    expect(harness.childModel.findFirst).not.toHaveBeenCalled();
  });
});
