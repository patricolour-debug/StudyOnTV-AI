import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { ParentAuthGuard } from './auth.guard.js';
import { AuthSessionService } from './auth-session.service.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { TokenService } from './token.service.js';
import { WECHAT_AUTH_PROVIDER } from './wechat/wechat-auth.provider.js';
import { HttpWechatAuthProvider } from './wechat/http-wechat-auth.provider.js';
import { WechatIdentityCryptoService } from './wechat/wechat-identity-crypto.service.js';
import { WechatLoginService } from './wechat/wechat-login.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    TokenService,
    AuthSessionService,
    RefreshTokenService,
    ParentAuthGuard,
    WechatIdentityCryptoService,
    WechatLoginService,
    HttpWechatAuthProvider,
    { provide: WECHAT_AUTH_PROVIDER, useExisting: HttpWechatAuthProvider },
  ],
  exports: [
    TokenService,
    AuthSessionService,
    ParentAuthGuard,
    WechatLoginService,
    WechatIdentityCryptoService,
  ],
})
export class AuthModule {}
