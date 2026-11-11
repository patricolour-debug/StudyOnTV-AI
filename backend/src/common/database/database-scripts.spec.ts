import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const backendRoot = process.cwd();

interface ScriptResult {
  status: number | null;
  stderr: string;
}

function runScript(
  script: string,
  args: string[],
  env: Record<string, string>,
): ScriptResult {
  const result = spawnSync(
    process.execPath,
    [resolve(backendRoot, 'scripts', script), ...args],
    {
      cwd: backendRoot,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: '',
        TEST_DATABASE_URL: '',
        ...env,
      },
      encoding: 'utf8',
    },
  );

  return { status: result.status, stderr: result.stderr };
}

const LOCAL_DEV_URL =
  'postgresql://user:super-secret-password@127.0.0.1:5432/studyontv_dev';
const LOCAL_TEST_URL =
  'postgresql://user:super-secret-password@127.0.0.1:5432/studyontv_test';

describe('db-reset safety checks', () => {
  it('refuses to run outside development', () => {
    const result = runScript('db-reset.mjs', ['--confirm-local-reset'], {
      NODE_ENV: 'production',
      DATABASE_URL: LOCAL_DEV_URL,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('NODE_ENV must be "development"');
  });

  it('requires the explicit confirmation flag', () => {
    const result = runScript('db-reset.mjs', [], {
      NODE_ENV: 'development',
      DATABASE_URL: LOCAL_DEV_URL,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('--confirm-local-reset');
  });

  it('refuses a non-local database host', () => {
    const result = runScript('db-reset.mjs', ['--confirm-local-reset'], {
      NODE_ENV: 'development',
      DATABASE_URL:
        'postgresql://user:super-secret-password@db.example.com:5432/studyontv_dev',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('non-local');
    expect(result.stderr).not.toContain('super-secret-password');
  });

  it('refuses a database without the _dev suffix', () => {
    const result = runScript('db-reset.mjs', ['--confirm-local-reset'], {
      NODE_ENV: 'development',
      DATABASE_URL:
        'postgresql://user:super-secret-password@127.0.0.1:5432/studyontv',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('_dev');
    expect(result.stderr).not.toContain('super-secret-password');
  });
});

describe('db-test-setup safety checks', () => {
  it('refuses to run in production/staging', () => {
    const result = runScript('db-test-setup.mjs', [], {
      NODE_ENV: 'production',
      TEST_DATABASE_URL: LOCAL_TEST_URL,
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('production/staging');
  });

  it('refuses a database without the _test suffix', () => {
    const result = runScript('db-test-setup.mjs', [], {
      NODE_ENV: 'test',
      TEST_DATABASE_URL:
        'postgresql://user:super-secret-password@127.0.0.1:5432/studyontv_dev',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('_test');
    expect(result.stderr).not.toContain('super-secret-password');
  });

  it('refuses a non-local test database host', () => {
    const result = runScript('db-test-setup.mjs', [], {
      NODE_ENV: 'test',
      TEST_DATABASE_URL:
        'postgresql://user:super-secret-password@10.0.0.5:5432/studyontv_test',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('non-local');
  });
});
