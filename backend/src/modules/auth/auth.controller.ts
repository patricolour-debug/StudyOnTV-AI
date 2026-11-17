import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { RequestWithContext } from '../../common/logging/request-context.js';
import { LogoutDto } from './dto/logout.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { WechatLoginDto } from './wechat/dto/wechat-login.dto.js';
import { WechatLoginService } from './wechat/wechat-login.service.js';

interface RefreshResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

interface LogoutResponse {
  logged_out: true;
}

interface WechatLoginResponse {
  user: { id: string };
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly refreshTokens: RefreshTokenService,
    private readonly wechatLogin: WechatLoginService,
  ) {}

  @Post('wechat-login')
  @HttpCode(HttpStatus.OK)
  async wechatLoginEndpoint(
    @Body() dto: WechatLoginDto,
    @Req() request: RequestWithContext,
  ): Promise<WechatLoginResponse> {
    const result = await this.wechatLogin.login(dto.code, request.requestId);

    return {
      user: result.user,
      access_token: result.accessToken,
      token_type: result.tokenType,
      expires_in: result.expiresIn,
      refresh_token: result.refreshToken,
      session_expires_at: result.sessionExpiresAt.toISOString(),
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() request: RequestWithContext,
  ): Promise<RefreshResponse> {
    const result = await this.refreshTokens.rotate(
      dto.refresh_token,
      request.requestId,
    );

    return {
      access_token: result.accessToken,
      token_type: result.tokenType,
      expires_in: result.expiresIn,
      refresh_token: result.refreshToken,
      session_expires_at: result.sessionExpiresAt.toISOString(),
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() dto: LogoutDto,
    @Req() request: RequestWithContext,
  ): Promise<LogoutResponse> {
    await this.refreshTokens.logout(dto.refresh_token, request.requestId);
    return { logged_out: true };
  }
}
