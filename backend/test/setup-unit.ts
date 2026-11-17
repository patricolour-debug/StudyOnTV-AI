// NestJS decorators rely on Reflect metadata; load the polyfill before any
// decorated class is imported by a unit test.
import 'reflect-metadata';
import { applyTestAuthEnv } from './support/auth-test-config.js';

// Unit tests must never depend on a database. An empty value disables the
// database module even when a developer has a local .env with DATABASE_URL.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = '';

applyTestAuthEnv();
