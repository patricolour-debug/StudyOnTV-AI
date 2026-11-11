import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import { AppConfigService } from './config.service.js';
import { DEFAULT_ENV_FILE_PATHS } from './configuration.js';
import { validateEnvironment } from './env.validation.js';

export interface AppConfigModuleOptions {
  /** Overrides the environment files loaded at bootstrap (mainly for tests). */
  envFilePath?: string | string[];
  ignoreEnvFile?: boolean;
}

/**
 * Global configuration module.
 *
 * Precedence (highest first):
 * 1. `process.env`
 * 2. `.env.local`
 * 3. `.env`
 * 4. defaults declared in {@link EnvironmentVariables}
 *
 * The whole configuration is validated before the application starts.
 */
@Module({})
export class AppConfigModule {
  static async forRoot(
    options: AppConfigModuleOptions = {},
  ): Promise<DynamicModule> {
    const configModule = await NestConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: options.envFilePath ?? [...DEFAULT_ENV_FILE_PATHS],
      ignoreEnvFile: options.ignoreEnvFile ?? false,
      expandVariables: false,
      validate: validateEnvironment,
    });

    return {
      module: AppConfigModule,
      global: true,
      imports: [configModule],
      providers: [AppConfigService],
      exports: [AppConfigService],
    };
  }
}
