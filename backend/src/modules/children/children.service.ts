import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import type { ChildGrade } from '../../generated/prisma/enums.js';
import {
  CHILD_ID_PATTERN,
  CHILD_INVALID_MESSAGE,
  CHILD_NICKNAME_INVALID_MESSAGE,
  CHILD_NOT_FOUND_MESSAGE,
  CHILD_UPDATE_EMPTY_MESSAGE,
  isChildGrade,
  isChildStatus,
} from './children.constants.js';
import type {
  ChildRecord,
  UpdateChildInput,
} from './interfaces/child.interface.js';

@Injectable()
export class ChildrenService {
  constructor(private readonly database: DatabaseService) {}

  async createChild(
    familyId: string,
    nickname: string,
    grade: ChildGrade,
  ): Promise<ChildRecord> {
    this.assertId(familyId);
    const normalizedNickname = this.normalizeNickname(nickname);
    if (!isChildGrade(grade)) {
      throw this.invalid(CHILD_INVALID_MESSAGE);
    }

    return this.database.prisma.child.create({
      data: {
        familyId,
        nickname: normalizedNickname,
        grade,
        status: 'active',
      },
    });
  }

  async listChildren(
    familyId: string,
    includeInactive = false,
  ): Promise<ChildRecord[]> {
    this.assertId(familyId);

    return this.database.prisma.child.findMany({
      where: {
        familyId,
        ...(includeInactive ? {} : { status: 'active' }),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async getChild(familyId: string, childId: string): Promise<ChildRecord> {
    this.assertId(familyId);
    this.assertId(childId, CHILD_INVALID_MESSAGE);

    const child = await this.database.prisma.child.findFirst({
      where: { id: childId, familyId },
    });
    if (!child) {
      throw this.notFound();
    }
    return child;
  }

  async updateChild(
    familyId: string,
    childId: string,
    input: UpdateChildInput,
  ): Promise<ChildRecord> {
    this.assertId(familyId);
    this.assertId(childId, CHILD_INVALID_MESSAGE);

    if (
      input.nickname === undefined &&
      input.grade === undefined &&
      input.status === undefined
    ) {
      throw this.invalid(CHILD_UPDATE_EMPTY_MESSAGE);
    }

    const data: UpdateChildInput = {};
    if (input.nickname !== undefined) {
      data.nickname = this.normalizeNickname(input.nickname);
    }
    if (input.grade !== undefined) {
      if (!isChildGrade(input.grade)) {
        throw this.invalid(CHILD_INVALID_MESSAGE);
      }
      data.grade = input.grade;
    }
    if (input.status !== undefined) {
      if (!isChildStatus(input.status)) {
        throw this.invalid(CHILD_INVALID_MESSAGE);
      }
      data.status = input.status;
    }

    // The WHERE clause contains both the child ID and the authorized family ID.
    const updated = await this.database.prisma.child.updateMany({
      where: { id: childId, familyId },
      data,
    });
    if (updated.count === 0) {
      throw this.notFound();
    }

    const child = await this.database.prisma.child.findFirst({
      where: { id: childId, familyId },
    });
    if (!child) {
      throw this.notFound();
    }
    return child;
  }

  private normalizeNickname(nickname: string): string {
    const normalized = typeof nickname === 'string' ? nickname.trim() : '';
    if (normalized.length < 1 || normalized.length > 50) {
      throw this.invalid(CHILD_NICKNAME_INVALID_MESSAGE);
    }
    return normalized;
  }

  private assertId(value: string, message = CHILD_INVALID_MESSAGE): void {
    if (!CHILD_ID_PATTERN.test(value)) {
      throw this.invalid(message);
    }
  }

  private invalid(message: string): AppException {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.BAD_REQUEST,
      message,
    );
  }

  private notFound(): AppException {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
      CHILD_NOT_FOUND_MESSAGE,
    );
  }
}
