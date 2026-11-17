import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { FamilyAccessService } from './family-access.service.js';
import {
  FAMILY_ACCESS_OPTIONAL_METADATA,
  FAMILY_PERMISSION_METADATA,
} from './family-access.decorator.js';
import {
  FAMILY_FORBIDDEN_MESSAGE,
  FAMILY_ID_PATTERN,
  FAMILY_INVALID_MESSAGE,
} from './family.constants.js';
import {
  hasFamilyPermission,
  isFamilyPermission,
  type FamilyPermission,
} from './family-permissions.js';
import type { RequestWithFamily } from './interfaces/request-with-family.interface.js';

/**
 * Reusable authorization guard for family-scoped routes.
 *
 * ParentAuthGuard must run first. This guard never parses or verifies a JWT; it
 * only consumes request.auth.userId and the validated family target.
 */
@Injectable()
export class FamilyAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: FamilyAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithFamily>();
    const userId = request.auth?.userId;
    if (!userId) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        '未认证或凭证无效',
      );
    }

    const permission = this.reflector.getAllAndOverride<FamilyPermission>(
      FAMILY_PERMISSION_METADATA,
      [context.getHandler(), context.getClass()],
    );

    // A route protected by this guard must declare a valid permission. Missing
    // or malformed metadata is a configuration error and must fail closed.
    if (!isFamilyPermission(permission)) {
      throw this.forbidden();
    }

    const familyId = this.resolveFamilyId(request);
    const optional = this.reflector.getAllAndOverride<boolean>(
      FAMILY_ACCESS_OPTIONAL_METADATA,
      [context.getHandler(), context.getClass()],
    );

    if (!familyId) {
      // Optional only permits a route to omit a target; it never removes the
      // permission declaration requirement above.
      if (optional) {
        return true;
      }
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        FAMILY_INVALID_MESSAGE,
      );
    }

    const familyContext = await this.access.getActiveFamilyContext(
      userId,
      familyId,
    );

    if (!hasFamilyPermission(familyContext.member.role, permission)) {
      throw this.forbidden();
    }

    request.familyContext = familyContext;
    request.familyAccess = { permission };
    return true;
  }

  private resolveFamilyId(request: RequestWithFamily): string | undefined {
    const params = request.params as Record<string, unknown>;
    const query = request.query as Record<string, unknown>;
    const values: string[] = [];

    const consider = (value: unknown): void => {
      if (value === undefined) {
        return;
      }
      if (typeof value !== 'string') {
        throw this.invalidFamilyId();
      }
      const normalized = value.trim();
      if (!normalized) {
        throw this.invalidFamilyId();
      }
      values.push(normalized);
    };

    consider(params.familyId);
    consider(params.family_id);
    consider(query.family_id);

    if (values.length === 0) {
      return undefined;
    }
    if (new Set(values).size > 1) {
      throw this.invalidFamilyId();
    }

    const familyId = values[0];
    if (!familyId || !FAMILY_ID_PATTERN.test(familyId)) {
      throw this.invalidFamilyId();
    }
    return familyId;
  }

  private invalidFamilyId(): AppException {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.BAD_REQUEST,
      FAMILY_INVALID_MESSAGE,
    );
  }

  private forbidden(): AppException {
    return new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.FORBIDDEN,
      FAMILY_FORBIDDEN_MESSAGE,
    );
  }
}
