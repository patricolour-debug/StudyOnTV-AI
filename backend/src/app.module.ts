import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AppConfigModule } from './common/config/config.module.js';
import { DatabaseModule } from './common/database/database.module.js';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { ResponseInterceptor } from './common/http/response.interceptor.js';
import { LoggingModule } from './common/logging/logging.module.js';
import { AppValidationPipe } from './common/validation/app-validation.pipe.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { FamiliesModule } from './modules/families/families.module.js';
import { ChildrenModule } from './modules/children/children.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { DevicePairingModule } from './modules/device-pairing/device-pairing.module.js';

/**
 * Root module of the StudyOnTV AI backend.
 *
 * It only wires application-wide infrastructure (configuration, validation,
 * response envelope, exception handling, logging). Feature modules are added
 * here as they are implemented.
 */
@Module({
  imports: [
    AppConfigModule.forRoot(),
    LoggingModule,
    DatabaseModule,
    AuthModule,
    FamiliesModule,
    ChildrenModule,
    DevicesModule,
    DevicePairingModule,
  ],
  providers: [
    AppValidationPipe,
    { provide: APP_PIPE, useExisting: AppValidationPipe },
    ResponseInterceptor,
    { provide: APP_INTERCEPTOR, useExisting: ResponseInterceptor },
    AllExceptionsFilter,
    { provide: APP_FILTER, useExisting: AllExceptionsFilter },
  ],
})
export class AppModule {}
