// NestJS decorators rely on Reflect metadata; load the polyfill before any
// decorated class is imported by a unit test.
import 'reflect-metadata';
