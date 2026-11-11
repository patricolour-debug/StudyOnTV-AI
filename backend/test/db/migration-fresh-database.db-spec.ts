import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { getTestDatabaseUrl } from './support/test-database.js';

const backendRoot = process.cwd();
const prismaCli = createRequire(import.meta.url).resolve(
  'prisma/build/index.js',
);

/**
 * Proves that all migrations (baseline + DB-01) can be applied to a brand-new,
 * empty database. The temporary database is created on the same local server
 * as TEST_DATABASE_URL and is dropped afterwards.
 */
describe('Fresh database migration', () => {
  it('applies every migration to an empty database', async () => {
    const databaseName = `studyontv_fresh_${randomBytes(4).toString('hex')}_test`;
    const baseUrl = new URL(getTestDatabaseUrl());
    const adminUrl = new URL(baseUrl);
    adminUrl.pathname = '/postgres';
    const temporaryUrl = new URL(baseUrl);
    temporaryUrl.pathname = `/${databaseName}`;

    const admin = new Client({ connectionString: adminUrl.toString() });
    await admin.connect();

    try {
      await admin.query(`CREATE DATABASE "${databaseName}"`);

      const deploy = spawnSync(
        process.execPath,
        [prismaCli, 'migrate', 'deploy'],
        {
          cwd: backendRoot,
          env: {
            ...process.env,
            DATABASE_URL: temporaryUrl.toString(),
            NODE_ENV: 'test',
          },
          encoding: 'utf8',
        },
      );

      expect(
        deploy.status,
        `prisma migrate deploy failed:\n${deploy.stdout}\n${deploy.stderr}`,
      ).toBe(0);

      const temporary = new Client({
        connectionString: temporaryUrl.toString(),
      });
      await temporary.connect();

      try {
        const tables = await temporary.query<{ table_name: string }>(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'families', 'family_members') ORDER BY table_name",
        );
        expect(tables.rows.map((row) => row.table_name)).toEqual([
          'families',
          'family_members',
          'users',
        ]);

        const migrations = await temporary.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL',
        );
        expect(migrations.rows[0]?.count).toBe('2');
      } finally {
        await temporary.end();
      }
    } finally {
      await admin.query(
        `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
      );
      await admin.end();
    }
  }, 30000);
});
