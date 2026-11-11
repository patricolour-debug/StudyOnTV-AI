#!/usr/bin/env node
/**
 * Destructive local-only database reset.
 *
 * Safety is enforced here, not just by the command name:
 * - NODE_ENV must be "development";
 * - DATABASE_URL must point at localhost/loopback;
 * - the target database name must end with "_dev";
 * - the caller must pass --confirm-local-reset.
 */
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { formatTarget, parseLocalPostgresUrl } from './lib/database-safety.mjs';

const require = createRequire(import.meta.url);
const prismaCli = require.resolve('prisma/build/index.js');

function abort(message) {
  console.error(`[db-reset] Refused: ${message}`);
  process.exit(1);
}

try {
  if (process.env.NODE_ENV !== 'development') {
    abort('NODE_ENV must be "development" for a local database reset');
  }

  if (!process.argv.includes('--confirm-local-reset')) {
    abort('pass --confirm-local-reset to confirm the destructive reset');
  }

  const target = parseLocalPostgresUrl(process.env.DATABASE_URL);

  if (!target.database.endsWith('_dev')) {
    abort(
      `database "${target.database}" is not a development database (expected a "_dev" suffix)`,
    );
  }

  console.log(
    `[db-reset] Resetting ${formatTarget(target)} (NODE_ENV=development)`,
  );

  const result = spawnSync(
    process.execPath,
    [prismaCli, 'migrate', 'reset', '--force'],
    { stdio: 'inherit', env: { ...process.env } },
  );

  if (result.error) {
    abort(result.error.message);
  }

  process.exit(result.status ?? 1);
} catch (error) {
  abort(error instanceof Error ? error.message : String(error));
}
