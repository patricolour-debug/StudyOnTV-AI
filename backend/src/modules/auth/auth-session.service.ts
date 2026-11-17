import { HttpStatus, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../common/config/config.service.js';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import { TokenService } from './token.service.js';

export interface CreateParentSessionContext {
  requestId?: string | null;
}

export interface ParentSessionResult {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionExpiresAt: Date;
  sessionId: string;
  user: { id: string };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function normalizeRequestId(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value.slice(0, 128);
}

/**
 * Creates and manages parent authentication sessions.
 *
 * The WeChat login issue (Issue #6) must call {@link createParentSession}
 * instead of signing JWTs or generating refresh tokens itself.
 */
@Injectable()
export class AuthSessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly tokens: TokenService,
    private readonly logger: JsonLogger,
  ) {}

  /**
   * Creates a session and its first refresh token in one transaction. The raw
   * refresh token is returned once and is never recoverable from the database.
   */
  async createParentSession(
    userId: string,
    context: CreateParentSessionContext = {},
  ): Promise<ParentSessionResult> {
    const requestId = normalizeRequestId(context.requestId);

    const result = await this.database.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.status !== 'active') {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.FORBIDDEN,
          '账号不可用',
        );
      }

      const now = new Date();
      const sessionExpiresAt = addDays(now, this.config.authSessionTtlDays);

      const session = await tx.authSession.create({
        data: {
          userId: user.id,
          expiresAt: sessionExpiresAt,
          createdRequestId: requestId,
        },
      });

      const refreshToken = this.tokens.generateRefreshToken();
      const refreshTokenExpiresAt = new Date(
        Math.min(
          addDays(now, this.config.authRefreshTokenTtlDays).getTime(),
          sessionExpiresAt.getTime(),
        ),
      );

      await tx.refreshToken.create({
        data: {
          sessionId: session.id,
          tokenHash: this.tokens.hashRefreshToken(refreshToken),
          expiresAt: refreshTokenExpiresAt,
          createdRequestId: requestId,
        },
      });

      // Sign inside the transaction: if auth configuration is missing, the
      // session and refresh token are rolled back instead of leaving a
      // half-created session.
      const accessToken = await this.tokens.signAccessToken(
        user.id,
        session.id,
      );

      return {
        accessToken: accessToken.token,
        refreshToken,
        tokenType: 'Bearer' as const,
        expiresIn: accessToken.expiresIn,
        sessionExpiresAt,
        sessionId: session.id,
        user: { id: user.id },
      };
    });

    this.logger.write('info', 'Parent auth session created', 'Auth', {
      request_id: requestId,
      session_id: result.sessionId,
      user_id: result.user.id,
    });

    return result;
  }
}
