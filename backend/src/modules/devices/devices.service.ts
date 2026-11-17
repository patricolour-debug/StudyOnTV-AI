import { HttpStatus, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../common/config/config.service.js';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import { DeviceRateLimiter } from './device-rate-limiter.service.js';
import { DeviceTokenService } from './device-token.service.js';

export interface DeviceListItem {
  id: string;
  displayName: string;
  deviceType: string;
  platform: string;
  model: string | null;
  appVersion: string;
  status: string;
  onlineStatus: 'online' | 'offline';
  lastSeenAt: Date | null;
  pairedAt: Date | null;
}

export interface DeviceTokenResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

class DeviceRefreshReplayError extends Error {}

const DEVICE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class DevicesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly tokens: DeviceTokenService,
    private readonly rateLimiter: DeviceRateLimiter,
    private readonly logger: JsonLogger,
  ) {}

  async listDevices(familyId: string): Promise<DeviceListItem[]> {
    const devices = await this.database.prisma.device.findMany({
      where: { familyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const now = Date.now();
    const threshold = this.config.deviceOnlineThresholdSeconds * 1000;

    return devices.map((device) => ({
      id: device.id,
      displayName: device.displayName,
      deviceType: device.deviceType,
      platform: device.platform,
      model: device.model,
      appVersion: device.appVersion,
      status: device.status,
      onlineStatus:
        device.status === 'active' &&
        device.lastSeenAt !== null &&
        now - device.lastSeenAt.getTime() <= threshold
          ? 'online'
          : 'offline',
      lastSeenAt: device.lastSeenAt,
      pairedAt: device.pairedAt,
    }));
  }

  async revokeDevice(
    deviceId: string,
    familyId: string,
    requestId?: string | null,
  ): Promise<{ revoked: true; deviceId: string }> {
    if (!DEVICE_ID_PATTERN.test(deviceId)) {
      throw this.notFound();
    }
    const now = new Date();
    const result = await this.database.prisma.$transaction(async (tx) => {
      const device = await tx.device.findFirst({
        where: { id: deviceId, familyId },
      });
      if (!device) {
        throw this.notFound();
      }

      await tx.device.updateMany({
        where: { id: deviceId, familyId, status: 'active' },
        data: { status: 'revoked', revokedAt: now },
      });
      await tx.deviceCredential.updateMany({
        where: { deviceId, status: 'active' },
        data: { status: 'revoked', revokedAt: now },
      });
      await tx.devicePairing.updateMany({
        where: { deviceId, status: { in: ['pending', 'confirmed'] } },
        data: { status: 'cancelled' },
      });

      return device.id;
    });

    this.logger.write('info', 'Device revoked', 'Devices', {
      request_id: requestId ?? null,
      device_id: result,
      family_id: familyId,
    });
    return { revoked: true, deviceId: result };
  }

  async heartbeat(
    deviceId: string,
    appVersion: string | undefined,
    requestId?: string | null,
  ): Promise<{ deviceId: string; lastSeenAt: Date }> {
    if (!this.rateLimiter.allow(`device-heartbeat:${deviceId}`, 60, 60_000)) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        '请求过于频繁',
      );
    }

    const lastSeenAt = new Date();
    const updated = await this.database.prisma.device.updateMany({
      where: { id: deviceId, status: 'active' },
      data: {
        lastSeenAt,
        ...(appVersion === undefined ? {} : { appVersion }),
      },
    });
    if (updated.count !== 1) {
      throw this.unauthorized();
    }

    this.logger.write('info', 'Device heartbeat', 'Devices', {
      request_id: requestId ?? null,
      device_id: deviceId,
    });
    return { deviceId, lastSeenAt };
  }

  async refresh(
    refreshToken: string,
    requestId?: string | null,
  ): Promise<DeviceTokenResult> {
    const tokenHash = this.tokens.hashRefreshToken(refreshToken);
    const credential = await this.database.prisma.deviceCredential.findUnique({
      where: { tokenHash },
      include: { device: { include: { family: true } } },
    });
    const now = new Date();

    if (!credential) {
      throw this.unauthorized();
    }

    if (credential.status === 'rotated') {
      await this.revokeActiveCredentials(credential.deviceId, now);
      this.logger.write('warn', 'Device refresh replay detected', 'Devices', {
        request_id: requestId ?? null,
        device_id: credential.deviceId,
        reason: 'refresh_token_replay',
      });
      throw this.unauthorized();
    }

    if (
      credential.status !== 'active' ||
      credential.expiresAt <= now ||
      credential.device.status !== 'active' ||
      !credential.device.family ||
      credential.device.family.status !== 'active'
    ) {
      throw this.unauthorized();
    }

    const nextRefreshToken = this.tokens.generateRefreshToken();
    const nextExpiresAt = new Date(
      now.getTime() +
        this.config.deviceRefreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );

    try {
      return await this.database.prisma.$transaction(async (tx) => {
        const consumed = await tx.deviceCredential.updateMany({
          where: {
            id: credential.id,
            deviceId: credential.deviceId,
            status: 'active',
            expiresAt: { gt: now },
          },
          data: { status: 'rotated', usedAt: now },
        });
        if (consumed.count !== 1) {
          throw new DeviceRefreshReplayError();
        }

        const next = await tx.deviceCredential.create({
          data: {
            deviceId: credential.deviceId,
            tokenHash: this.tokens.hashRefreshToken(nextRefreshToken),
            status: 'active',
            expiresAt: nextExpiresAt,
          },
        });
        await tx.deviceCredential.update({
          where: { id: credential.id },
          data: { replacedByCredentialId: next.id },
        });

        return {
          accessToken: await this.tokens.signAccessToken(
            credential.deviceId,
            next.id,
          ),
          tokenType: 'Bearer' as const,
          expiresIn: this.config.deviceAccessTokenTtlSeconds,
          refreshToken: nextRefreshToken,
        };
      });
    } catch (error) {
      if (error instanceof DeviceRefreshReplayError) {
        await this.revokeActiveCredentials(credential.deviceId, now);
        this.logger.write('warn', 'Device refresh replay detected', 'Devices', {
          request_id: requestId ?? null,
          device_id: credential.deviceId,
          reason: 'refresh_token_replay',
        });
        throw this.unauthorized();
      }
      throw error;
    }
  }

  private async revokeActiveCredentials(
    deviceId: string,
    now: Date,
  ): Promise<void> {
    await this.database.prisma.deviceCredential.updateMany({
      where: { deviceId, status: 'active' },
      data: { status: 'revoked', revokedAt: now },
    });
  }

  private notFound(): AppException {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
      '设备不存在或无权访问',
    );
  }

  private unauthorized(): AppException {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.UNAUTHORIZED,
      '设备未认证或凭证无效',
    );
  }
}
