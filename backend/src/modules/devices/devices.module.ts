import { Module } from '@nestjs/common';
import { FamiliesModule } from '../families/families.module.js';
import { DeviceAuthGuard } from './device-auth.guard.js';
import { DeviceRateLimiter } from './device-rate-limiter.service.js';
import { DeviceTokenService } from './device-token.service.js';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';

@Module({
  imports: [FamiliesModule],
  controllers: [DevicesController],
  providers: [
    DeviceTokenService,
    {
      provide: DeviceRateLimiter,
      useFactory: () => new DeviceRateLimiter(),
    },
    DeviceAuthGuard,
    DevicesService,
  ],
  exports: [DeviceTokenService, DeviceRateLimiter],
})
export class DevicesModule {}
