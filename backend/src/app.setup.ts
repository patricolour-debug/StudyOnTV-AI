import type { INestApplication } from '@nestjs/common';
import { AppConfigService } from './common/config/config.service.js';
import { JsonLogger } from './common/logging/json.logger.js';
import { RequestIdMiddleware } from './common/logging/request-id.middleware.js';
import { RequestLoggingMiddleware } from './common/logging/request-logging.middleware.js';

/**
 * Applies the HTTP configuration shared by every runtime entry point
 * (`main.ts` and the e2e tests).
 *
 * Must be called before the application is initialized so that the request
 * middleware is mounted before the route handlers.
 */
export function configureApp(app: INestApplication): INestApplication {
  const config = app.get(AppConfigService);
  const requestIdMiddleware = app.get(RequestIdMiddleware);
  const requestLoggingMiddleware = app.get(RequestLoggingMiddleware);

  app.setGlobalPrefix(config.apiPrefix);
  app.useLogger(app.get(JsonLogger));
  app.enableShutdownHooks();
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.use(requestLoggingMiddleware.use.bind(requestLoggingMiddleware));

  return app;
}
