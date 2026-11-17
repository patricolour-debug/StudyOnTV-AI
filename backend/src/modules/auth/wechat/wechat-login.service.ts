import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../common/database/database.service.js';
import { AppException } from '../../../common/errors/app.exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import { JsonLogger } from '../../../common/logging/json.logger.js';
import { AuthSessionService } from '../auth-session.service.js';
import { AuthConfigurationError } from '../errors/auth-error-codes.js';
import { WechatIdentityCryptoService } from './wechat-identity-crypto.service.js';
import {
  WECHAT_AUTH_PROVIDER,
  WechatProviderError,
  WechatProviderErrorKind,
  type WeChatAuthProvider,
  type WeChatIdentity,
} from './wechat-auth.provider.js';

export interface WechatLoginResult {
  user: { id: string };
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionExpiresAt: Date;
}

function normalizeRequestId(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value.slice(0, 128);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/**
 * Resolves a verified WeChat identity to an internal user and delegates all
 * credential issuance to AuthSessionService (AUTH-02). It never signs tokens,
 * generates refresh tokens, or creates sessions itself.
 */
@Injectable()
export class WechatLoginService {
  constructor(
    @Inject(WECHAT_AUTH_PROVIDER)
    private readonly provider: WeChatAuthProvider,
    private readonly crypto: WechatIdentityCryptoService,
    private readonly database: DatabaseService,
    private readonly sessions: AuthSessionService,
    private readonly logger: JsonLogger,
  ) {}

  async login(
    code: string,
    requestId?: string | null,
  ): Promise<WechatLoginResult> {
    const normalizedRequestId = normalizeRequestId(requestId);

    let identity: WeChatIdentity;
    try {
      identity = await this.provider.exchangeCode(code);
    } catch (error) {
      if (error instanceof WechatProviderError) {
        this.logger.write('warn', 'WeChat login rejected', 'Auth', {
          request_id: normalizedRequestId,
          reason: error.kind,
        });
        throw this.mapProviderError(error);
      }
      if (error instanceof AuthConfigurationError) {
        this.logConfigurationError(normalizedRequestId);
        throw this.unavailable();
      }
      throw error;
    }

    let openidHash: string;
    let openidEncrypted: string;
    let unionidHash: string | null = null;
    let unionidEncrypted: string | null = null;

    try {
      openidHash = this.crypto.hashOpenid(identity.openid);
      openidEncrypted = this.crypto.encryptIdentity(identity.openid);
      if (identity.unionid) {
        unionidHash = this.crypto.hashUnionid(identity.unionid);
        unionidEncrypted = this.crypto.encryptIdentity(identity.unionid);
      }
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        this.logConfigurationError(normalizedRequestId);
        throw this.unavailable();
      }
      throw error;
    }

    let user = await this.database.prisma.user.findUnique({
      where: { wechatOpenidHash: openidHash },
    });
    let userState: 'created' | 'existing' = 'existing';

    if (!user) {
      try {
        user = await this.database.prisma.user.create({
          data: {
            wechatOpenidEncrypted: openidEncrypted,
            wechatOpenidHash: openidHash,
            wechatUnionidEncrypted: unionidEncrypted,
            wechatUnionidHash: unionidHash,
          },
        });
        userState = 'created';
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }

        // Concurrent first login: another request created this identity.
        user = await this.database.prisma.user.findUnique({
          where: { wechatOpenidHash: openidHash },
        });
        if (!user) {
          throw new AppException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            ErrorCode.INTERNAL_SERVER_ERROR,
            '服务器内部错误',
          );
        }
      }
    }

    if (user.wechatUnionidHash === null && identity.unionid && unionidHash) {
      try {
        const updated = await this.database.prisma.user.updateMany({
          where: { id: user.id, wechatUnionidHash: null },
          data: {
            wechatUnionidEncrypted: unionidEncrypted,
            wechatUnionidHash: unionidHash,
          },
        });

        if (updated.count === 0) {
          const refreshed = await this.database.prisma.user.findUnique({
            where: { id: user.id },
          });
          if (refreshed) {
            user = refreshed;
          }
        }
      } catch (error) {
        if (error instanceof AuthConfigurationError) {
          this.logConfigurationError(normalizedRequestId);
          throw this.unavailable();
        }
        throw error;
      }
    } else if (
      user.wechatUnionidHash !== null &&
      identity.unionid &&
      unionidHash
    ) {
      if (user.wechatUnionidHash !== unionidHash) {
        this.logger.write('warn', 'WeChat UnionID mismatch ignored', 'Auth', {
          request_id: normalizedRequestId,
          user_id: user.id,
        });
      }
    }

    // AUTH-02 is the only place that validates active user status, creates the
    // session/refresh token, and signs the access token.
    let session;
    try {
      session = await this.sessions.createParentSession(user.id, {
        requestId: normalizedRequestId,
      });
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        this.logConfigurationError(normalizedRequestId);
        throw this.unavailable();
      }
      throw error;
    }

    this.logger.write('info', 'WeChat login completed', 'Auth', {
      request_id: normalizedRequestId,
      user_id: user.id,
      user_state: userState,
    });

    return {
      user: { id: user.id },
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      tokenType: session.tokenType,
      expiresIn: session.expiresIn,
      sessionExpiresAt: session.sessionExpiresAt,
    };
  }

  private mapProviderError(error: WechatProviderError): AppException {
    if (error.kind === WechatProviderErrorKind.INVALID_CODE) {
      return new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        '微信登录凭证无效',
      );
    }
    if (error.kind === WechatProviderErrorKind.RATE_LIMITED) {
      return new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        '请求过于频繁',
      );
    }
    return this.unavailable();
  }

  private unavailable(): AppException {
    return new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.INTERNAL_SERVER_ERROR,
      '登录服务暂时不可用',
    );
  }

  private logConfigurationError(requestId: string | null): void {
    this.logger.write(
      'error',
      'WeChat login configuration unavailable',
      'Auth',
      { request_id: requestId, reason: 'configuration_missing' },
    );
  }
}
