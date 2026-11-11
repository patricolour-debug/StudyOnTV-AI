#!/usr/bin/env node
/**
 * Applies migrations to the dedicated test database.
 *
 * Refuses to run unless TEST_DATABASE_URL points at a local database whose
 * name ends with "_test". This prevents test runs from touching development
 * or production data.
 */
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { formatTarget, parseLocalPostgresUrl } from './lib/database-safety.mjs';

const require = createRequire(import.meta.url);
const prismaCli = require.resolve('prisma/build/index.js');

function abort(message) {
  console.error(`[db-test-setup] Refused: ${message}`);
  process.exit(1);
}

try {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'staging'
  ) {
    abort('test database setup cannot run with production/staging NODE_ENV');
  }

  const rawUrl = process.env.TEST_DATABASE_URL;
  const target = parseLocalPostgresUrl(rawUrl, 'TEST_DATABASE_URL');

  if (!target.database.endsWith('_test')) {
    abort(
      `database "${target.database}" is not a test database (expected a "_test" suffix)`,
    );
  }

  console.log(`[db-test-setup] Applying migrations to ${formatTarget(target)}`);

  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: rawUrl },
  });

  if (result.error) {
    abort(result.error.message);
  }

  process.exit(result.status ?? 1);
} catch (error) {
  abort(error instanceof Error ? error.message : String(error));
}
