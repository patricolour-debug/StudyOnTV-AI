import { HttpStatus, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../common/config/config.service.js';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  AuthConfigurationError,
  AuthEventType,
  AuthFailureReason,
  AuthTokenError,
  type AuthEventTypeValue,
} from './errors/auth-error-codes.js';
import { TokenService } from './token.service.js';

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionExpiresAt: Date;
}

interface LogoutResult {
  loggedOut: true;
}

interface SecurityEventInput {
  userId: string | null;
  sessionId: string | null;
  eventType: AuthEventTypeValue;
  requestId: string | null;
  metadata?: Prisma.InputJsonValue;
}

class RefreshReplaySignal extends Error {
  constructor(
    readonly sessionId: string,
    readonly userId: string,
  ) {
    super('Refresh token replay detected');
    this.name = 'RefreshReplaySignal';
  }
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
 * Opaque refresh-token rotation, replay detection and logout.
 *
 * The old token is consumed with a conditional UPDATE inside a transaction;
 * only one concurrent request can win. The loser re-reads the rotated token
 * and triggers the replay response, which revokes the whole session.
 */
@Injectable()
export class RefreshTokenService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly tokens: TokenService,
    private readonly logger: JsonLogger,
  ) {}

  async rotate(
    rawRefreshToken: string,
    requestId?: string | null,
  ): Promise<RefreshResult> {
    const normalizedRequestId = normalizeRequestId(requestId);

    try {
      const tokenHash = this.tokens.hashRefreshToken(rawRefreshToken);

      return await this.database.prisma.$transaction(async (tx) => {
        const now = new Date();
        const current = await tx.refreshToken.findUnique({
          where: { tokenHash },
          include: { session: true },
        });

        if (!current) {
          throw new AuthTokenError(AuthFailureReason.REFRESH_TOKEN_INVALID);
        }

        if (
          !this.tokens.refreshTokenHashMatches(tokenHash, current.tokenHash)
        ) {
          throw new AuthTokenError(AuthFailureReason.REFRESH_TOKEN_INVALID);
        }

        if (current.status === 'rotated') {
          throw new RefreshReplaySignal(
            current.sessionId,
            current.session.userId,
          );
        }

        if (current.status !== 'active') {
          throw new AuthTokenError(AuthFailureReason.REFRESH_TOKEN_INVALID);
        }

        if (current.expiresAt <= now) {
          throw new AuthTokenError(AuthFailureReason.REFRESH_TOKEN_EXPIRED);
        }

        if (current.session.status !== 'active') {
          throw new AuthTokenError(AuthFailureReason.SESSION_REVOKED);
        }

        if (current.session.expiresAt <= now) {
          throw new AuthTokenError(AuthFailureReason.SESSION_EXPIRED);
        }

        const user = await tx.user.findUnique({
          where: { id: current.session.userId },
        });
        if (!user || user.status !== 'active') {
          throw new AuthTokenError(AuthFailureReason.USER_DISABLED);
        }

        // Atomic consumption: the WHERE clause is re-evaluated after a
        // concurrent transaction commits, so only one request can update it.
        const consumed = await tx.refreshToken.updateMany({
          where: {
            id: current.id,
            status: 'active',
            expiresAt: { gt: now },
          },
          data: { status: 'rotated', usedAt: now },
        });

        if (consumed.count !== 1) {
          throw new RefreshReplaySignal(
            current.sessionId,
            current.session.userId,
          );
        }

        const sessionUpdated = await tx.authSession.updateMany({
          where: {
            id: current.sessionId,
            status: 'active',
            expiresAt: { gt: now },
          },
          data: { lastRefreshedAt: now },
        });

        if (sessionUpdated.count !== 1) {
          throw new AuthTokenError(AuthFailureReason.SESSION_REVOKED);
        }

        const newRefreshToken = this.tokens.generateRefreshToken();
        const newTokenHash = this.tokens.hashRefreshToken(newRefreshToken);
        const newTokenExpiresAt = new Date(
          Math.min(
            addDays(now, this.config.authRefreshTokenTtlDays).getTime(),
            current.session.expiresAt.getTime(),
          ),
        );

        const replacement = await tx.refreshToken.create({
          data: {
            sessionId: current.sessionId,
            tokenHash: newTokenHash,
            expiresAt: newTokenExpiresAt,
            createdRequestId: normalizedRequestId,
          },
        });

        await tx.refreshToken.update({
          where: { id: current.id },
          data: { replacedByTokenId: replacement.id },
        });

        // Signing inside the transaction means a missing secret rolls the
        // rotation back instead of consuming the token without issuing a new
        // access token.
        const accessToken = await this.tokens.signAccessToken(
          user.id,
          current.sessionId,
        );

        return {
          accessToken: accessToken.token,
          refreshToken: newRefreshToken,
          tokenType: 'Bearer' as const,
          expiresIn: accessToken.expiresIn,
          sessionExpiresAt: current.session.expiresAt,
        };
      });
    } catch (error) {
      if (error instanceof RefreshReplaySignal) {
        await this.revokeForReplay(
          error.sessionId,
          error.userId,
          normalizedRequestId,
        );
        throw this.unauthorized();
      }

      if (error instanceof AuthConfigurationError) {
        this.logConfigurationError(error, normalizedRequestId);
        throw error;
      }

      if (error instanceof AuthTokenError) {
        this.logger.write('warn', 'Refresh token rejected', 'Auth', {
          request_id: normalizedRequestId,
          reason: error.reason,
        });
        throw this.unauthorized();
      }

      throw error;
    }
  }

  async logout(
    rawRefreshToken: string,
    requestId?: string | null,
  ): Promise<LogoutResult> {
    const normalizedRequestId = normalizeRequestId(requestId);

    try {
      const tokenHash = this.tokens.hashRefreshToken(rawRefreshToken);
      const token = await this.database.prisma.refreshToken.findUnique({
        where: { tokenHash },
        include: { session: true },
      });

      if (!token) {
        return { loggedOut: true };
      }

      if (!this.tokens.refreshTokenHashMatches(tokenHash, token.tokenHash)) {
        return { loggedOut: true };
      }

      const revoked = await this.database.prisma.$transaction(async (tx) => {
        const now = new Date();
        const sessionUpdate = await tx.authSession.updateMany({
          where: { id: token.sessionId, status: 'active' },
          data: {
            status: 'revoked',
            revokedAt: now,
            revokeReason: 'logout',
          },
        });
        const tokenUpdate = await tx.refreshToken.updateMany({
          where: { sessionId: token.sessionId, status: 'active' },
          data: { status: 'revoked', revokedAt: now },
        });

        return {
          sessionRevoked: sessionUpdate.count === 1,
          tokensRevoked: tokenUpdate.count,
        };
      });

      if (revoked.sessionRevoked || revoked.tokensRevoked > 0) {
        await this.writeSecurityEvent({
          userId: token.session.userId,
          sessionId: token.sessionId,
          eventType: AuthEventType.SESSION_REVOKED,
          requestId: normalizedRequestId,
          metadata: { refresh_tokens_revoked: revoked.tokensRevoked },
        });

        this.logger.write('info', 'Parent auth session revoked', 'Auth', {
          request_id: normalizedRequestId,
          session_id: token.sessionId,
          event_type: AuthEventType.SESSION_REVOKED,
        });
      }

      return { loggedOut: true };
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        this.logConfigurationError(error, normalizedRequestId);
        throw error;
      }
      throw error;
    }
  }

  private async revokeForReplay(
    sessionId: string,
    userId: string,
    requestId: string | null,
  ): Promise<void> {
    await this.database.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.authSession.updateMany({
        where: { id: sessionId, status: 'active' },
        data: {
          status: 'revoked',
          revokedAt: now,
          revokeReason: 'refresh_token_replay',
        },
      });
      await tx.refreshToken.updateMany({
        where: { sessionId, status: 'active' },
        data: { status: 'revoked', revokedAt: now },
      });
    });

    // The revocation is committed before the audit write. If audit storage is
    // unavailable the security state stays revoked and a controlled 500 is
    // raised, rather than rolling the revocation back or silently succeeding.
    await this.writeSecurityEvent({
      userId,
      sessionId,
      eventType: AuthEventType.REFRESH_TOKEN_REPLAY_DETECTED,
      requestId,
      metadata: { reason: 'refresh_token_replay' },
    });

    this.logger.write('warn', 'Refresh token replay detected', 'Auth', {
      request_id: requestId,
      session_id: sessionId,
      event_type: AuthEventType.REFRESH_TOKEN_REPLAY_DETECTED,
    });
  }

  private async writeSecurityEvent(input: SecurityEventInput): Promise<void> {
    try {
      await this.database.prisma.authSecurityEvent.create({
        data: {
          userId: input.userId,
          sessionId: input.sessionId,
          eventType: input.eventType,
          requestId: input.requestId,
          metadata: input.metadata,
        },
      });
    } catch {
      this.logger.write('error', 'Auth security event write failed', 'Auth', {
        request_id: input.requestId,
        session_id: input.sessionId,
        event_type: input.eventType,
      });
      throw new AppException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCode.INTERNAL_SERVER_ERROR,
        '服务器内部错误',
      );
    }
  }

  private logConfigurationError(
    error: AuthConfigurationError,
    requestId: string | null,
  ): void {
    this.logger.write(
      'error',
      AuthFailureReason.AUTH_CONFIGURATION_MISSING,
      'Auth',
      { request_id: requestId, variable: error.variable },
    );
  }

  private unauthorized(): AppException {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.UNAUTHORIZED,
      '未认证或凭证无效',
    );
  }
}
