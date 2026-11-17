import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RequestWithContext } from '../../common/logging/request-context.js';
import { ParentAuthGuard } from '../auth/auth.guard.js';
import { FamilyAccessGuard } from '../families/family-access.guard.js';
import { RequireFamilyPermission } from '../families/family-access.decorator.js';
import type { RequestWithFamily } from '../families/interfaces/request-with-family.interface.js';
import { DeviceAuthGuard } from './device-auth.guard.js';
import { DeviceHeartbeatDto } from './dto/device-heartbeat.dto.js';
import { DeviceRefreshDto } from './dto/device-refresh.dto.js';
import type { RequestWithDevice } from './interfaces/device-auth.interface.js';
import { DevicesService } from './devices.service.js';

interface DeviceListResponse {
  devices: Array<{
    device_id: string;
    display_name: string;
    device_type: string;
    platform: string;
    model: string | null;
    app_version: string;
    status: string;
    online_status: string;
    last_seen_at: string | null;
    paired_at: string | null;
  }>;
}

@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  @UseGuards(ParentAuthGuard, FamilyAccessGuard)
  @RequireFamilyPermission('family:read')
  async list(@Req() request: RequestWithFamily): Promise<DeviceListResponse> {
    if (!request.familyContext) {
      throw new Error('Family context missing');
    }
    const devices = await this.devices.listDevices(
      request.familyContext.family.id,
    );
    return {
      devices: devices.map((device) => ({
        device_id: device.id,
        display_name: device.displayName,
        device_type: device.deviceType,
        platform: device.platform,
        model: device.model,
        app_version: device.appVersion,
        status: device.status,
        online_status: device.onlineStatus,
        last_seen_at: device.lastSeenAt?.toISOString() ?? null,
        paired_at: device.pairedAt?.toISOString() ?? null,
      })),
    };
  }

  @Post('me/heartbeat')
  @UseGuards(DeviceAuthGuard)
  @HttpCode(HttpStatus.OK)
  async heartbeat(
    @Body() dto: DeviceHeartbeatDto,
    @Req() request: RequestWithDevice,
  ): Promise<{ device_id: string; last_seen_at: string }> {
    if (!request.deviceAuth) {
      throw new Error('Device context missing');
    }
    const result = await this.devices.heartbeat(
      request.deviceAuth.deviceId,
      dto.app_version,
      request.requestId,
    );
    return {
      device_id: result.deviceId,
      last_seen_at: result.lastSeenAt.toISOString(),
    };
  }

  @Post('me/refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: DeviceRefreshDto,
    @Req() request: RequestWithContext,
  ): Promise<{
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    refresh_token: string;
  }> {
    const result = await this.devices.refresh(
      dto.refresh_token,
      request.requestId,
    );
    return {
      access_token: result.accessToken,
      token_type: 'Bearer',
      expires_in: result.expiresIn,
      refresh_token: result.refreshToken,
    };
  }

  @Post(':id/revoke')
  @UseGuards(ParentAuthGuard, FamilyAccessGuard)
  @RequireFamilyPermission('family:manage_content')
  @HttpCode(HttpStatus.OK)
  async revoke(
    @Param('id') id: string,
    @Req() request: RequestWithFamily,
  ): Promise<{ revoked: true; device_id: string }> {
    if (!request.familyContext) {
      throw new Error('Family context missing');
    }
    const result = await this.devices.revokeDevice(
      id,
      request.familyContext.family.id,
      request.requestId,
    );
    return { revoked: true, device_id: result.deviceId };
  }
}
