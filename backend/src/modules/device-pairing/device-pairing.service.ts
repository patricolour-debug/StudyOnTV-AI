import { HttpStatus, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../common/config/config.service.js';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { DeviceRateLimiter } from '../devices/device-rate-limiter.service.js';
import { DeviceTokenService } from '../devices/device-token.service.js';
import {
  buildDeviceSignaturePayload,
  generateChallenge,
  generatePairingCode,
  hashPairingCode,
  normalizeDevicePublicKey,
  verifyDeviceSignature,
} from '../devices/device-crypto.js';
import { InitDevicePairingDto } from './dto/init-device-pairing.dto.js';

export interface InitPairingResult {
  device_id: string;
  pairing_id: string;
  pairing_code: string;
  challenge: string;
  expires_at: Date;
}

export interface ConfirmPairingResult {
  device_id: string;
  status: 'confirmed';
  expires_at: Date;
}

export interface ExchangePairingResult {
  device_id: string;
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  credential_expires_at: Date;
}

@Injectable()
export class DevicePairingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: AppConfigService,
    private readonly tokens: DeviceTokenService,
    private readonly rateLimiter: DeviceRateLimiter,
    private readonly logger: JsonLogger,
  ) {}

  async init(
    dto: InitDevicePairingDto,
    ip: string,
    requestId?: string | null,
  ): Promise<InitPairingResult> {
    if (!this.rateLimiter.allow(`pairing-init:${ip}`, 30, 60_000)) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        '请求过于频繁',
      );
    }

    let publicKey;
    try {
      publicKey = normalizeDevicePublicKey(dto.public_key);
    } catch {
      throw this.badRequest('设备公钥不合法');
    }

    const pairingCode = generatePairingCode();
    const challenge = generateChallenge();
    const expiresAt = new Date(
      Date.now() + this.config.devicePairingTtlMinutes * 60_000,
    );

    const result = await this.database.prisma.$transaction(async (tx) => {
      const device = await tx.device.create({
        data: {
          displayName: dto.display_name,
          deviceType: dto.device_type,
          platform: dto.platform,
          model: dto.model ?? null,
          appVersion: dto.app_version,
          publicKey: publicKey as unknown as Prisma.InputJsonValue,
          status: 'pending_pairing',
        },
      });
      const pairing = await tx.devicePairing.create({
        data: {
          deviceId: device.id,
          pairingCodeHash: hashPairingCode(pairingCode),
          challenge,
          status: 'pending',
          expiresAt,
        },
      });
      return { device, pairing };
    });

    this.logger.write('info', 'Device pairing initialized', 'DevicePairing', {
      request_id: requestId ?? null,
      device_id: result.device.id,
      pairing_id: result.pairing.id,
    });

    return {
      device_id: result.device.id,
      pairing_id: result.pairing.id,
      pairing_code: pairingCode,
      challenge,
      expires_at: expiresAt,
    };
  }

  async confirm(
    pairingCode: string,
    familyId: string,
    userId: string,
    requestId?: string | null,
  ): Promise<ConfirmPairingResult> {
    const pairing = await this.database.prisma.devicePairing.findUnique({
      where: { pairingCodeHash: hashPairingCode(pairingCode) },
      include: { device: true },
    });
    const now = new Date();

    if (!pairing) {
      throw this.badRequest('配对码无效或已过期');
    }
    if (pairing.expiresAt <= now && pairing.status === 'pending') {
      await this.markExpired(pairing.id);
      throw this.badRequest('配对码无效或已过期');
    }
    if (
      pairing.status !== 'pending' ||
      pairing.device.status !== 'pending_pairing'
    ) {
      throw this.badRequest('配对码无效或已过期');
    }

    const updated = await this.database.prisma.devicePairing.updateMany({
      where: {
        id: pairing.id,
        status: 'pending',
        expiresAt: { gt: now },
        device: { status: 'pending_pairing' },
      },
      data: {
        status: 'confirmed',
        confirmedFamilyId: familyId,
        confirmedByUserId: userId,
        confirmedAt: now,
      },
    });
    if (updated.count !== 1) {
      throw this.badRequest('配对码无效或已过期');
    }

    this.logger.write('info', 'Device pairing confirmed', 'DevicePairing', {
      request_id: requestId ?? null,
      device_id: pairing.deviceId,
      pairing_id: pairing.id,
      family_id: familyId,
      user_id: userId,
    });

    return {
      device_id: pairing.deviceId,
      status: 'confirmed',
      expires_at: pairing.expiresAt,
    };
  }

  async exchange(
    pairingCode: string,
    signature: string,
    ip: string,
    requestId?: string | null,
  ): Promise<ExchangePairingResult> {
    if (!this.rateLimiter.allow(`pairing-exchange:${ip}`, 60, 60_000)) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        '请求过于频繁',
      );
    }

    const pairing = await this.database.prisma.devicePairing.findUnique({
      where: { pairingCodeHash: hashPairingCode(pairingCode) },
      include: { device: true },
    });
    const now = new Date();

    if (!pairing) {
      throw this.badRequest('配对失败');
    }
    if (pairing.expiresAt <= now && pairing.status === 'confirmed') {
      await this.markExpired(pairing.id);
      throw this.badRequest('配对失败');
    }
    if (
      pairing.status !== 'confirmed' ||
      pairing.device.status !== 'pending_pairing' ||
      !pairing.confirmedFamilyId
    ) {
      throw this.badRequest('配对失败');
    }

    if (pairing.attemptCount >= this.config.devicePairingMaxAttempts) {
      throw this.badRequest('配对失败');
    }

    const publicKey = pairing.device.publicKey as unknown as {
      kty: 'EC';
      crv: 'P-256';
      x: string;
      y: string;
    };
    const payload = buildDeviceSignaturePayload({
      deviceId: pairing.deviceId,
      pairingId: pairing.id,
      challenge: pairing.challenge,
      expiresAt: pairing.expiresAt,
    });

    if (!verifyDeviceSignature(publicKey, payload, signature)) {
      await this.database.prisma.devicePairing.updateMany({
        where: {
          id: pairing.id,
          status: 'confirmed',
          expiresAt: { gt: now },
          attemptCount: { lt: this.config.devicePairingMaxAttempts },
        },
        data: { attemptCount: { increment: 1 } },
      });
      this.logger.write(
        'warn',
        'Device pairing signature rejected',
        'DevicePairing',
        {
          request_id: requestId ?? null,
          device_id: pairing.deviceId,
          pairing_id: pairing.id,
        },
      );
      throw this.badRequest('配对失败');
    }

    const family = await this.database.prisma.family.findUnique({
      where: { id: pairing.confirmedFamilyId },
    });
    if (!family || family.status !== 'active') {
      throw this.badRequest('配对失败');
    }

    const credentialExpiresAt = new Date(
      now.getTime() +
        this.config.deviceRefreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );
    const refreshToken = this.tokens.generateRefreshToken();

    const result = await this.database.prisma.$transaction(async (tx) => {
      const pairingUpdated = await tx.devicePairing.updateMany({
        where: {
          id: pairing.id,
          status: 'confirmed',
          expiresAt: { gt: new Date() },
        },
        data: { status: 'exchanged', exchangedAt: new Date() },
      });
      if (pairingUpdated.count !== 1) {
        throw this.badRequest('配对失败');
      }

      const deviceUpdated = await tx.device.updateMany({
        where: {
          id: pairing.deviceId,
          status: 'pending_pairing',
          familyId: null,
        },
        data: {
          status: 'active',
          familyId: pairing.confirmedFamilyId,
          pairedAt: new Date(),
        },
      });
      if (deviceUpdated.count !== 1) {
        throw this.badRequest('配对失败');
      }

      const credential = await tx.deviceCredential.create({
        data: {
          deviceId: pairing.deviceId,
          tokenHash: this.tokens.hashRefreshToken(refreshToken),
          status: 'active',
          expiresAt: credentialExpiresAt,
        },
      });
      const accessToken = await this.tokens.signAccessToken(
        pairing.deviceId,
        credential.id,
      );

      return { credential, accessToken };
    });

    this.logger.write('info', 'Device pairing exchanged', 'DevicePairing', {
      request_id: requestId ?? null,
      device_id: pairing.deviceId,
      pairing_id: pairing.id,
      family_id: pairing.confirmedFamilyId,
    });

    return {
      device_id: pairing.deviceId,
      access_token: result.accessToken,
      token_type: 'Bearer',
      expires_in: this.config.deviceAccessTokenTtlSeconds,
      refresh_token: refreshToken,
      credential_expires_at: credentialExpiresAt,
    };
  }

  private async markExpired(pairingId: string): Promise<void> {
    await this.database.prisma.devicePairing.updateMany({
      where: {
        id: pairingId,
        status: { in: ['pending', 'confirmed'] },
        expiresAt: { lte: new Date() },
      },
      data: { status: 'expired' },
    });
  }

  private badRequest(message: string): AppException {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.BAD_REQUEST,
      message,
    );
  }
}
