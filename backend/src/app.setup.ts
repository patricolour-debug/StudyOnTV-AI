import type { INestApplication } from '@nestjs/common';
import { getApiPrefix } from './common/config/app-config.js';

/**
 * Applies the HTTP configuration shared by every runtime entry point
 * (`main.ts` and the e2e tests).
 */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix(getApiPrefix());
  return app;
}
