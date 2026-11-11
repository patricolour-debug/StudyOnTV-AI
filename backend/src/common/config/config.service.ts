import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NodeEnv } from './configuration.js';
import type { EnvironmentVariables } from './env.validation.js';

/**
 * Typed access to the validated application configuration.
 *
 * Feature modules must read configuration through this service instead of
 * touching `process.env` directly.
 */
@Injectable()
export class AppConfigService {
  constructor(
    private readonly configService: ConfigService<EnvironmentVariables, true>,
  ) {}

  get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] {
    return this.configService.get(key, { infer: true });
  }

  get nodeEnv(): NodeEnv {
    return this.get('NODE_ENV');
  }

  get port(): number {
    return this.get('PORT');
  }

  get apiPrefix(): string {
    return this.get('API_PREFIX');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get databaseUrl(): string | undefined {
    return this.get('DATABASE_URL');
  }

  get isDatabaseConfigured(): boolean {
    return this.databaseUrl !== undefined;
  }
}
