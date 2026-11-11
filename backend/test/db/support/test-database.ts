const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Returns TEST_DATABASE_URL after verifying that it points at a local test
 * database. Integration tests never use DATABASE_URL directly, which keeps
 * them isolated from development and production data.
 */
export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is required for database integration tests',
    );
  }
  assertSafeTestDatabaseUrl(url);
  return url;
}

export function assertSafeTestDatabaseUrl(raw: string): void {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL');
  }

  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('TEST_DATABASE_URL must use postgres:// or postgresql://');
  }

  if (!LOCAL_HOSTNAMES.has(url.hostname)) {
    throw new Error(
      `TEST_DATABASE_URL must point at localhost/loopback, got "${url.hostname}"`,
    );
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database.endsWith('_test')) {
    throw new Error(
      `TEST_DATABASE_URL must target a database ending with "_test", got "${database}"`,
    );
  }

  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'staging'
  ) {
    throw new Error(
      'Database integration tests refuse to run in production/staging',
    );
  }
}
