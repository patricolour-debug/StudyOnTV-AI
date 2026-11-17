import 'dotenv/config';
import 'reflect-metadata';
import { applyTestAuthEnv } from './support/auth-test-config.js';
import { assertSafeTestDatabaseUrl } from './db/support/test-database.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    'TEST_DATABASE_URL is required for database integration tests. Start the local PostgreSQL container and set TEST_DATABASE_URL.',
  );
}

assertSafeTestDatabaseUrl(testDatabaseUrl);

// The application module reads DATABASE_URL at import time. Point it at the
// dedicated test database so the integration suite exercises the real
// DatabaseModule while HTTP-only suites keep running with the database
// disabled.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl;
process.env.PORT = '3000';
process.env.API_PREFIX = 'api/v1';

applyTestAuthEnv();
