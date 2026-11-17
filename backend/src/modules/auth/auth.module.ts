import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { ParentAuthGuard } from './auth.guard.js';
import { AuthSessionService } from './auth-session.service.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { TokenService } from './token.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    TokenService,
    AuthSessionService,
    RefreshTokenService,
    ParentAuthGuard,
  ],
  exports: [TokenService, AuthSessionService, ParentAuthGuard],
})
export class AuthModule {}
