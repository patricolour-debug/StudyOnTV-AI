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
import { AuthConfigurationError } from '../auth/errors/auth-error-codes.js';
import { DeviceTokenService } from './device-token.service.js';
import type { RequestWithDevice } from './interfaces/device-auth.interface.js';

@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: DeviceTokenService,
    private readonly database: DatabaseService,
    private readonly logger: JsonLogger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithDevice>();
    const authorization = request.headers.authorization;
    const match =
      typeof authorization === 'string'
        ? /^Bearer\s+(.+)$/i.exec(authorization)
        : null;

    if (!match?.[1]) {
      this.reject(request.requestId ?? null, 'device_token_missing');
    }

    let claims;
    try {
      claims = await this.tokens.verifyAccessToken(match[1]);
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        this.logger.write(
          'error',
          'Device auth configuration invalid',
          'Device',
          {
            request_id: request.requestId ?? null,
            reason: 'configuration_missing',
          },
        );
        throw new AppException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCode.INTERNAL_SERVER_ERROR,
          '服务器内部错误',
        );
      }
      this.reject(request.requestId ?? null, 'device_token_invalid');
    }

    const now = new Date();
    const device = await this.database.prisma.device.findUnique({
      where: { id: claims.deviceId },
      include: { family: true },
    });
    const credential = await this.database.prisma.deviceCredential.findFirst({
      where: {
        id: claims.credentialId,
        deviceId: claims.deviceId,
        status: 'active',
        expiresAt: { gt: now },
      },
    });

    if (
      !device ||
      device.status !== 'active' ||
      !device.familyId ||
      !device.family ||
      device.family.status !== 'active' ||
      !credential
    ) {
      this.reject(request.requestId ?? null, 'device_or_credential_inactive');
    }

    request.deviceAuth = {
      deviceId: device.id,
      credentialId: credential.id,
      familyId: device.familyId,
    };
    return true;
  }

  private reject(requestId: string | null, reason: string): never {
    this.logger.write('warn', 'Device access rejected', 'Device', {
      request_id: requestId,
      reason,
    });
    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.UNAUTHORIZED,
      '设备未认证或凭证无效',
    );
  }
}
