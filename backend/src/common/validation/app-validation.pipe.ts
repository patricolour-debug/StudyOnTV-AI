import { Injectable, ValidationPipe } from '@nestjs/common';
import { ValidationFailedException } from '../errors/validation.exception.js';

/**
 * Global request validation.
 *
 * - `whitelist` strips undeclared properties.
 * - `forbidNonWhitelisted` rejects a request that contains them.
 * - `transform` is enabled, but implicit type conversion is disabled so only
 *   explicit `@Type()` / `@Transform()` declarations change values.
 */
@Injectable()
export class AppValidationPipe extends ValidationPipe {
  constructor() {
    super({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      validationError: { target: false, value: false },
      exceptionFactory: (errors) => new ValidationFailedException(errors),
    });
  }
}
