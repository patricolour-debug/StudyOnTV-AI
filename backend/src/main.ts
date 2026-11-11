import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { AppConfigService } from './common/config/config.service.js';
import { JsonLogger } from './common/logging/json.logger.js';

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);

  const config = app.get(AppConfigService);
  await app.listen(config.port);

  logger.log(
    `StudyOnTV AI backend is running at http://localhost:${config.port}/${config.apiPrefix}`,
  );
  logger.log(`NODE_ENV=${config.nodeEnv}`);
}

bootstrap().catch((error: unknown) => {
  // Use a plain logger instance here: the DI container may not be available
  // when configuration validation fails during bootstrap.
  new JsonLogger().write(
    'error',
    error instanceof Error ? error.message : String(error),
    'Bootstrap',
    error instanceof Error && error.stack ? { stack: error.stack } : {},
  );
  process.exitCode = 1;
});
