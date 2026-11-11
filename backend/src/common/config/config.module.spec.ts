import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppConfigModule } from './config.module.js';
import { AppConfigService } from './config.service.js';

const TRACKED_ENV_KEYS = [
  'NODE_ENV',
  'PORT',
  'API_PREFIX',
  'DATABASE_URL',
  'REDIS_HOST',
  'REDIS_PORT',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'WECHAT_APP_ID',
  'WECHAT_APP_SECRET',
  'AI_PROVIDER',
  'AI_API_KEY',
] as const;

let originalEnv: Record<string, string | undefined> = {};
let tempDir: string | undefined;

function writeEnvFile(name: string, content: string): string {
  if (!tempDir) {
    tempDir = mkdtempSync(join(tmpdir(), 'studyontv-config-'));
  }
  const filePath = join(tempDir, name);
  writeFileSync(filePath, content, 'utf8');
  return filePath;
}

async function loadConfig(
  envFilePath: string | string[],
): Promise<AppConfigService> {
  const moduleRef = await Test.createTestingModule({
    imports: [await AppConfigModule.forRoot({ envFilePath })],
  }).compile();

  return moduleRef.get(AppConfigService);
}

beforeEach(() => {
  originalEnv = {};
  for (const key of TRACKED_ENV_KEYS) {
    originalEnv[key] = process.env[key];
  }
});

afterEach(() => {
  for (const key of TRACKED_ENV_KEYS) {
    if (originalEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnv[key];
    }
  }

  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

describe('AppConfigModule', () => {
  it('loads values from the .env file', async () => {
    const envFile = writeEnvFile(
      '.env',
      ['NODE_ENV=test', 'PORT=4123', 'API_PREFIX=v9'].join('\n'),
    );
    delete process.env.NODE_ENV;
    delete process.env.PORT;
    delete process.env.API_PREFIX;

    const config = await loadConfig(envFile);

    expect(config.nodeEnv).toBe('test');
    expect(config.port).toBe(4123);
    expect(config.apiPrefix).toBe('v9');
  });

  it('gives process.env precedence over .env values', async () => {
    const envFile = writeEnvFile(
      '.env',
      ['NODE_ENV=test', 'PORT=4200', 'API_PREFIX=v-file'].join('\n'),
    );
    process.env.NODE_ENV = 'test';
    process.env.PORT = '4300';
    process.env.API_PREFIX = 'v-process';

    const config = await loadConfig(envFile);

    expect(config.port).toBe(4300);
    expect(config.apiPrefix).toBe('v-process');
  });

  it('gives the first environment file precedence', async () => {
    const localFile = writeEnvFile(
      '.env.local',
      ['NODE_ENV=test', 'API_PREFIX=v-local'].join('\n'),
    );
    const baseFile = writeEnvFile(
      '.env',
      ['NODE_ENV=test', 'API_PREFIX=v-base'].join('\n'),
    );
    delete process.env.NODE_ENV;
    delete process.env.API_PREFIX;

    const config = await loadConfig([localFile, baseFile]);

    expect(config.apiPrefix).toBe('v-local');
  });

  it('fails fast when a required value is missing', async () => {
    delete process.env.NODE_ENV;

    await expect(
      AppConfigModule.forRoot({ ignoreEnvFile: true }),
    ).rejects.toThrow(/NODE_ENV/);
  });

  it('fails fast when a value is invalid', async () => {
    process.env.NODE_ENV = 'test';
    process.env.PORT = 'not-a-port';

    await expect(
      AppConfigModule.forRoot({ ignoreEnvFile: true }),
    ).rejects.toThrow(/PORT/);
  });
});
