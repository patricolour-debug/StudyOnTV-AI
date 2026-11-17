// NestJS relies on Reflect metadata; make sure it is loaded before the
// application modules are imported by the test file.
import 'reflect-metadata';
import { applyTestAuthEnv } from './support/auth-test-config.js';

/**
 * Deterministic environment for the e2e suite. Process environment variables
 * take precedence over `.env` files, so these values also protect the tests
 * from a developer's local configuration.
 */
process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.API_PREFIX = 'api/v1';
// HTTP e2e tests do not require a database; an empty value disables the
// DatabaseModule (health readiness reports 503).
process.env.DATABASE_URL = '';

applyTestAuthEnv();
