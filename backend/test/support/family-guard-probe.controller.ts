import { Controller, Get, Req, SetMetadata, UseGuards } from '@nestjs/common';
import { ParentAuthGuard } from '../../src/modules/auth/auth.guard.js';
import { FamilyAccessGuard } from '../../src/modules/families/family-access.guard.js';
import { FAMILY_PERMISSION_METADATA } from '../../src/modules/families/family-access.decorator.js';
import {
  FamilyAccessOptional,
  RequireFamilyPermission,
} from '../../src/modules/families/family-access.decorator.js';
import type { RequestWithFamily } from '../../src/modules/families/interfaces/request-with-family.interface.js';

/** Test-only routes used to exercise FamilyAccessGuard and its metadata. */
@Controller('__family_probe__')
@UseGuards(ParentAuthGuard)
export class FamilyGuardProbeController {
  @Get('optional/read')
  @UseGuards(FamilyAccessGuard)
  @FamilyAccessOptional()
  @RequireFamilyPermission('family:read')
  optionalRead(): { ok: true } {
    return { ok: true };
  }

  @Get('optional/no-permission')
  @UseGuards(FamilyAccessGuard)
  @FamilyAccessOptional()
  optionalNoPermission(): { ok: true } {
    return { ok: true };
  }

  @Get(':familyId/no-permission')
  @UseGuards(FamilyAccessGuard)
  noPermission(@Req() request: RequestWithFamily): Record<string, string> {
    return {
      family_id: request.familyContext?.family.id ?? '',
    };
  }

  @Get(':familyId/invalid-permission')
  @UseGuards(FamilyAccessGuard)
  @SetMetadata(FAMILY_PERMISSION_METADATA, 'family:not_a_permission')
  invalidPermission(@Req() request: RequestWithFamily): Record<string, string> {
    return {
      family_id: request.familyContext?.family.id ?? '',
    };
  }

  @Get(':familyId')
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:read')
  read(@Req() request: RequestWithFamily): Record<string, string> {
    if (!request.familyContext) {
      throw new Error('Family context was not attached');
    }
    return {
      family_id: request.familyContext.family.id,
      role: request.familyContext.member.role,
    };
  }

  @Get(':familyId/settings')
  @UseGuards(FamilyAccessGuard)
  @RequireFamilyPermission('family:manage_settings')
  settings(@Req() request: RequestWithFamily): Record<string, string> {
    return {
      family_id: request.familyContext?.family.id ?? '',
    };
  }
}
