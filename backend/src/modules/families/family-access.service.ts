import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import {
  FAMILY_ACCOUNT_DISABLED_MESSAGE,
  FAMILY_FORBIDDEN_MESSAGE,
  FAMILY_ID_PATTERN,
  FAMILY_INVALID_MESSAGE,
  FAMILY_NOT_FOUND_MESSAGE,
} from './family.constants.js';
import {
  hasFamilyPermission,
  type FamilyPermission,
} from './family-permissions.js';
import type {
  FamilyContext,
  FamilySummary,
} from './interfaces/family-context.interface.js';

/**
 * Authoritative family authorization service.
 *
 * Every lookup includes both userId and familyId; a family is never considered
 * accessible merely because its UUID is known. Missing/inaccessible families
 * share one 404 so callers cannot distinguish "not found" from "not a member".
 */
@Injectable()
export class FamilyAccessService {
  constructor(private readonly database: DatabaseService) {}

  async listActiveFamilies(userId: string): Promise<FamilySummary[]> {
    await this.ensureActiveUser(userId);

    const members = await this.database.prisma.familyMember.findMany({
      where: {
        userId,
        status: 'active',
        family: { status: 'active' },
        user: { status: 'active' },
      },
      include: { family: true },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    });

    return members.map((member) => ({
      id: member.family.id,
      name: member.family.name,
      role: member.role,
      joinedAt: member.joinedAt,
    }));
  }

  async getActiveFamilyContext(
    userId: string,
    familyId: string,
  ): Promise<FamilyContext> {
    this.assertFamilyId(familyId);
    await this.ensureActiveUser(userId);

    const member = await this.database.prisma.familyMember.findFirst({
      where: {
        userId,
        familyId,
        status: 'active',
        family: { status: 'active' },
        user: { status: 'active' },
      },
      include: { family: true },
    });

    if (!member) {
      throw this.notFound();
    }

    return {
      userId,
      family: {
        id: member.family.id,
        name: member.family.name,
        status: member.family.status,
        createdAt: member.family.createdAt,
        updatedAt: member.family.updatedAt,
      },
      member: {
        id: member.id,
        role: member.role,
        status: member.status,
        joinedAt: member.joinedAt,
      },
    };
  }

  async assertFamilyPermission(
    userId: string,
    familyId: string,
    permission: FamilyPermission,
  ): Promise<FamilyContext> {
    const context = await this.getActiveFamilyContext(userId, familyId);
    if (!hasFamilyPermission(context.member.role, permission)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        FAMILY_FORBIDDEN_MESSAGE,
      );
    }
    return context;
  }

  private assertFamilyId(familyId: string): void {
    if (!FAMILY_ID_PATTERN.test(familyId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        FAMILY_INVALID_MESSAGE,
      );
    }
  }

  private async ensureActiveUser(userId: string): Promise<void> {
    const user = await this.database.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true },
    });

    if (!user || user.status !== 'active') {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        FAMILY_ACCOUNT_DISABLED_MESSAGE,
      );
    }
  }

  private notFound(): AppException {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
      FAMILY_NOT_FOUND_MESSAGE,
    );
  }
}
