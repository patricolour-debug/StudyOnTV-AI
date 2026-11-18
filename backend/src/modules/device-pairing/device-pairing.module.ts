import { Module } from '@nestjs/common';
import { FamiliesModule } from '../families/families.module.js';
import { DevicesModule } from '../devices/devices.module.js';
import { DevicePairingController } from './device-pairing.controller.js';
import { DevicePairingService } from './device-pairing.service.js';

@Module({
  imports: [FamiliesModule, DevicesModule],
  controllers: [DevicePairingController],
  providers: [DevicePairingService],
})
export class DevicePairingModule {}
