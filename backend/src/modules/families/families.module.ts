import { Module } from '@nestjs/common';
import { FamiliesController } from './families.controller.js';
import { FamiliesService } from './families.service.js';
import { FamilyAccessService } from './family-access.service.js';
import { FamilyAccessGuard } from './family-access.guard.js';

@Module({
  controllers: [FamiliesController],
  providers: [FamiliesService, FamilyAccessService, FamilyAccessGuard],
  exports: [FamiliesService, FamilyAccessService, FamilyAccessGuard],
})
export class FamiliesModule {}
