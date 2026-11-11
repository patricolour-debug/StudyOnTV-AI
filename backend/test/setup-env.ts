// NestJS relies on Reflect metadata; make sure it is loaded before the
// application modules are imported by the test file.
import 'reflect-metadata';

/**
 * Deterministic environment for the e2e suite. Process environment variables
 * take precedence over `.env` files, so these values also protect the tests
 * from a developer's local configuration.
 */
process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.API_PREFIX = 'api/v1';
