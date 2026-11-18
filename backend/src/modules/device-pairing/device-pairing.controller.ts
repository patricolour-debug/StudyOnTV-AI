import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RequestWithContext } from '../../common/logging/request-context.js';
import { ParentAuthGuard } from '../auth/auth.guard.js';
import { FamilyAccessGuard } from '../families/family-access.guard.js';
import { RequireFamilyPermission } from '../families/family-access.decorator.js';
import type { RequestWithFamily } from '../families/interfaces/request-with-family.interface.js';
import { ConfirmDevicePairingDto } from './dto/confirm-device-pairing.dto.js';
import { ExchangeDevicePairingDto } from './dto/exchange-device-pairing.dto.js';
import { InitDevicePairingDto } from './dto/init-device-pairing.dto.js';
import {
  DevicePairingService,
  type ConfirmPairingResult,
  type ExchangePairingResult,
  type InitPairingResult,
} from './device-pairing.service.js';

@Controller('devices/pairing')
export class DevicePairingController {
  constructor(private readonly pairing: DevicePairingService) {}

  @Post('init')
  @HttpCode(HttpStatus.CREATED)
  async init(
    @Body() dto: InitDevicePairingDto,
    @Req() request: RequestWithContext,
  ): Promise<{
    device_id: string;
    pairing_id: string;
    pairing_code: string;
    challenge: string;
    expires_at: string;
  }> {
    const result: InitPairingResult = await this.pairing.init(
      dto,
      request.ip ?? request.socket.remoteAddress ?? 'unknown',
      request.requestId,
    );
    return {
      device_id: result.device_id,
      pairing_id: result.pairing_id,
      pairing_code: result.pairing_code,
      challenge: result.challenge,
      expires_at: result.expires_at.toISOString(),
    };
  }

  @Post('confirm')
  @UseGuards(ParentAuthGuard, FamilyAccessGuard)
  @RequireFamilyPermission('family:manage_content')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Body() dto: ConfirmDevicePairingDto,
    @Req() request: RequestWithFamily,
  ): Promise<{ device_id: string; status: 'confirmed'; expires_at: string }> {
    if (!request.auth || !request.familyContext) {
      throw new Error('Authentication/family context missing');
    }
    const result: ConfirmPairingResult = await this.pairing.confirm(
      dto.pairing_code,
      request.familyContext.family.id,
      request.auth.userId,
      request.requestId,
    );
    return {
      device_id: result.device_id,
      status: result.status,
      expires_at: result.expires_at.toISOString(),
    };
  }

  @Post('exchange')
  @HttpCode(HttpStatus.OK)
  async exchange(
    @Body() dto: ExchangeDevicePairingDto,
    @Req() request: RequestWithContext,
  ): Promise<{
    device_id: string;
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    refresh_token: string;
    credential_expires_at: string;
  }> {
    const result: ExchangePairingResult = await this.pairing.exchange(
      dto.pairing_code,
      dto.signature,
      request.ip ?? request.socket.remoteAddress ?? 'unknown',
      request.requestId,
    );
    return {
      device_id: result.device_id,
      access_token: result.access_token,
      token_type: result.token_type,
      expires_in: result.expires_in,
      refresh_token: result.refresh_token,
      credential_expires_at: result.credential_expires_at.toISOString(),
    };
  }
}
