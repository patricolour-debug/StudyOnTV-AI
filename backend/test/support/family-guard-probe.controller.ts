import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ParentAuthGuard } from '../../src/modules/auth/auth.guard.js';
import { FamilyAccessGuard } from '../../src/modules/families/family-access.guard.js';
import { RequireFamilyPermission } from '../../src/modules/families/family-access.decorator.js';
import type { RequestWithFamily } from '../../src/modules/families/interfaces/request-with-family.interface.js';

/** Test-only routes used to exercise FamilyAccessGuard and its metadata. */
@Controller('__family_probe__')
@UseGuards(ParentAuthGuard)
export class FamilyGuardProbeController {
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
