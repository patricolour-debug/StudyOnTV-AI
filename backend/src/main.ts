import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { getApiPrefix, getPort } from './common/config/app-config.js';

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  const port = getPort();
  await app.listen(port);

  logger.log(
    `StudyOnTV AI backend is running at http://localhost:${port}/${getApiPrefix()}`,
  );
  logger.log(`NODE_ENV=${process.env.NODE_ENV ?? 'development'}`);
}

bootstrap().catch((error: unknown) => {
  logger.error(
    'Application failed to start',
    error instanceof Error ? error.stack : String(error),
  );
  process.exitCode = 1;
});
