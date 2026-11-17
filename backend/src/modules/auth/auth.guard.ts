import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import {
  AuthConfigurationError,
  AuthFailureReason,
  AuthTokenError,
  type AuthFailureReasonValue,
} from './errors/auth-error-codes.js';
import type { RequestWithAuth } from './interfaces/request-with-auth.interface.js';
import { TokenService } from './token.service.js';

/**
 * Validates a parent access JWT and confirms that its session and user are
 * still valid. A valid, unexpired JWT alone is not sufficient: revoked
 * sessions, expired sessions and disabled users are rejected from the database.
 */
@Injectable()
export class ParentAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly database: DatabaseService,
    private readonly logger: JsonLogger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const requestId = request.requestId ?? null;
    const authorization = request.headers.authorization;
    const match =
      typeof authorization === 'string'
        ? /^Bearer\s+(.+)$/i.exec(authorization)
        : null;

    if (!match?.[1]) {
      this.reject(requestId, AuthFailureReason.ACCESS_TOKEN_MISSING);
    }

    let payload;
    try {
      payload = await this.tokens.verifyAccessToken(match[1]);
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        this.logger.write(
          'error',
          AuthFailureReason.AUTH_CONFIGURATION_MISSING,
          'Auth',
          { request_id: requestId, variable: error.variable },
        );
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCode.INTERNAL_SERVER_ERROR,
          '服务器内部错误',
        );
      }

      const reason =
        error instanceof AuthTokenError
          ? error.reason
          : AuthFailureReason.ACCESS_TOKEN_INVALID;
      this.reject(requestId, reason);
    }

    const session = await this.database.prisma.authSession.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });
    const now = new Date();

    let failure: AuthFailureReasonValue | undefined;
    if (!session || session.userId !== payload.sub) {
      failure = AuthFailureReason.ACCESS_TOKEN_INVALID;
    } else if (session.status !== 'active') {
      failure = AuthFailureReason.SESSION_REVOKED;
    } else if (session.expiresAt <= now) {
      failure = AuthFailureReason.SESSION_EXPIRED;
    } else if (session.user.status !== 'active') {
      failure = AuthFailureReason.USER_DISABLED;
    }

    if (failure) {
      this.reject(requestId, failure, session?.id);
    }

    request.auth = {
      userId: payload.sub,
      sessionId: payload.sid,
      tokenId: payload.jti,
      tokenType: payload.typ,
    };

    return true;
  }

  private reject(
    requestId: string | null,
    reason: AuthFailureReasonValue,
    sessionId?: string,
  ): never {
    this.logger.write('warn', 'Access token rejected', 'Auth', {
      request_id: requestId,
      session_id: sessionId,
      reason,
    });
    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.UNAUTHORIZED,
      '未认证或凭证无效',
    );
  }
}
