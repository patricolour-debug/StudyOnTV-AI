import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { getTestDatabaseUrl } from './support/test-database.js';

const backendRoot = process.cwd();
const prismaCli = createRequire(import.meta.url).resolve(
  'prisma/build/index.js',
);

/**
 * Proves that all migrations (baseline + DB-01 + AUTH-02 + CHILD-01 + DEV-01) can be
 * applied to a brand-new, empty database, and that applying the auth migration on a
 * database that already contains identity/family data preserves that data.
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
        expect(migrations.rows[0]?.count).toBe('5');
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

describe('Incremental migration data preservation', () => {
  it('keeps existing users, families and members when auth tables are added', async () => {
    const databaseName = `studyontv_upgrade_${randomBytes(4).toString('hex')}_test`;
    const baseUrl = new URL(getTestDatabaseUrl());
    const adminUrl = new URL(baseUrl);
    adminUrl.pathname = '/postgres';
    const temporaryUrl = new URL(baseUrl);
    temporaryUrl.pathname = `/${databaseName}`;

    const migrationsDir = resolve(backendRoot, 'prisma', 'migrations');
    const baseline = readFileSync(
      join(migrationsDir, '20261111000000_init', 'migration.sql'),
      'utf8',
    );
    const core = readFileSync(
      join(
        migrationsDir,
        '20261111073927_add_user_family_membership_models',
        'migration.sql',
      ),
      'utf8',
    );
    const auth = readFileSync(
      join(
        migrationsDir,
        '20261117083605_add_auth_sessions_refresh_tokens',
        'migration.sql',
      ),
      'utf8',
    );

    const admin = new Client({ connectionString: adminUrl.toString() });
    await admin.connect();

    try {
      await admin.query(`CREATE DATABASE "${databaseName}"`);
      const client = new Client({
        connectionString: temporaryUrl.toString(),
      });
      await client.connect();

      try {
        await client.query(baseline);
        await client.query(core);

        const userId = randomUUID();
        const familyId = randomUUID();
        const memberId = randomUUID();
        await client.query(
          'INSERT INTO users (id, wechat_openid_encrypted, wechat_openid_hash, updated_at) VALUES ($1::uuid, $2, $3, now())',
          [userId, 'enc:upgrade-test', 'hash-upgrade-test'],
        );
        await client.query(
          'INSERT INTO families (id, name, created_by_user_id, updated_at) VALUES ($1::uuid, $2, $3::uuid, now())',
          [familyId, 'Upgrade test family', userId],
        );
        await client.query(
          "INSERT INTO family_members (id, family_id, user_id, role, updated_at) VALUES ($1::uuid, $2::uuid, $3::uuid, 'owner', now())",
          [memberId, familyId, userId],
        );

        await client.query(auth);

        const counts = await client.query<{
          users: string;
          families: string;
          members: string;
        }>(
          'SELECT (SELECT count(*)::text FROM users) AS users, (SELECT count(*)::text FROM families) AS families, (SELECT count(*)::text FROM family_members) AS members',
        );
        expect(counts.rows[0]).toEqual({
          users: '1',
          families: '1',
          members: '1',
        });

        const authTables = await client.query<{ table_name: string }>(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('auth_sessions', 'refresh_tokens', 'auth_security_events') ORDER BY table_name",
        );
        expect(authTables.rows.map((row) => row.table_name)).toEqual([
          'auth_security_events',
          'auth_sessions',
          'refresh_tokens',
        ]);
      } finally {
        await client.end();
      }
    } finally {
      await admin.query(
        `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
      );
      await admin.end();
    }
  }, 30000);
});
