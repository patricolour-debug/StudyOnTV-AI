import { Controller, Get, UseGuards } from '@nestjs/common';
import { ParentAuthGuard } from '../../src/modules/auth/auth.guard.js';
import { CurrentUser } from '../../src/modules/auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../src/modules/auth/interfaces/authenticated-user.interface.js';

/** Test-only protected controller used to exercise ParentAuthGuard. */
@Controller('__auth_probe__')
@UseGuards(ParentAuthGuard)
export class AuthProbeController {
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): Record<string, string> {
    return {
      user_id: user.userId,
      session_id: user.sessionId,
      token_id: user.tokenId,
      token_type: user.tokenType,
    };
  }
}
