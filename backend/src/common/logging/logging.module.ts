import { Global, Module } from '@nestjs/common';
import { JsonLogger } from './json.logger.js';
import { RequestIdMiddleware } from './request-id.middleware.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';

@Global()
@Module({
  providers: [JsonLogger, RequestIdMiddleware, RequestLoggingMiddleware],
  exports: [JsonLogger, RequestIdMiddleware, RequestLoggingMiddleware],
})
export class LoggingModule {}
