import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import {
  FAMILY_ACCOUNT_DISABLED_MESSAGE,
  FAMILY_FORBIDDEN_MESSAGE,
  FAMILY_NAME_INVALID_MESSAGE,
} from './family.constants.js';
import { FamilyAccessService } from './family-access.service.js';
import { hasFamilyPermission } from './family-permissions.js';
import type { FamilyContext } from './interfaces/family-context.interface.js';

export interface CreatedFamily {
  family: {
    id: string;
    name: string;
    status: 'active';
    createdAt: Date;
    updatedAt: Date;
  };
  member: {
    id: string;
    role: 'owner';
    status: 'active';
    joinedAt: Date;
  };
}

export interface CurrentFamilyDetail {
  id: string;
  name: string;
  status: string;
  role: string;
  joinedAt: Date;
  createdAt: Date;
}

export interface CurrentFamiliesResult {
  families: Array<{
    id: string;
    name: string;
    role: string;
    joinedAt: Date;
  }>;
  selectedFamily: CurrentFamilyDetail | null;
}

@Injectable()
export class FamiliesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: FamilyAccessService,
  ) {}

  async createFamily(userId: string, name: string): Promise<CreatedFamily> {
    const normalizedName = typeof name === 'string' ? name.trim() : '';
    if (normalizedName.length < 1 || normalizedName.length > 100) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        FAMILY_NAME_INVALID_MESSAGE,
      );
    }

    return this.database.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.status !== 'active') {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.FORBIDDEN,
          FAMILY_ACCOUNT_DISABLED_MESSAGE,
        );
      }

      const family = await tx.family.create({
        data: {
          name: normalizedName,
          createdByUserId: userId,
          status: 'active',
        },
      });

      const member = await tx.familyMember.create({
        data: {
          familyId: family.id,
          userId,
          role: 'owner',
          status: 'active',
        },
      });

      return {
        family: {
          id: family.id,
          name: family.name,
          status: 'active' as const,
          createdAt: family.createdAt,
          updatedAt: family.updatedAt,
        },
        member: {
          id: member.id,
          role: 'owner' as const,
          status: 'active' as const,
          joinedAt: member.joinedAt,
        },
      };
    });
  }

  async getCurrentFamilies(
    userId: string,
    familyId?: string,
  ): Promise<CurrentFamiliesResult> {
    const families = await this.access.listActiveFamilies(userId);

    let selectedFamily: CurrentFamilyDetail | null = null;
    if (familyId) {
      const context = await this.access.getActiveFamilyContext(
        userId,
        familyId,
      );
      if (!hasFamilyPermission(context.member.role, 'family:read')) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.FORBIDDEN,
          FAMILY_FORBIDDEN_MESSAGE,
        );
      }
      selectedFamily = this.toDetail(context);
    } else if (families.length === 1 && families[0]) {
      const context = await this.access.getActiveFamilyContext(
        userId,
        families[0].id,
      );
      selectedFamily = this.toDetail(context);
    }

    return {
      families: families.map((family) => ({
        id: family.id,
        name: family.name,
        role: family.role,
        joinedAt: family.joinedAt,
      })),
      selectedFamily,
    };
  }

  private toDetail(context: FamilyContext): CurrentFamilyDetail {
    return {
      id: context.family.id,
      name: context.family.name,
      status: context.family.status,
      role: context.member.role,
      joinedAt: context.member.joinedAt,
      createdAt: context.family.createdAt,
    };
  }
}
