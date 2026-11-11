const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Parses a PostgreSQL URL and rejects anything that is not a local database.
 * Error messages never contain the URL itself, because it may include a
 * password.
 */
export function parseLocalPostgresUrl(raw, variableName = 'DATABASE_URL') {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(`${variableName} is not set`);
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${variableName} is not a valid URL`);
  }

  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error(`${variableName} must use postgres:// or postgresql://`);
  }

  if (!LOCAL_HOSTNAMES.has(url.hostname)) {
    throw new Error(
      `refusing non-local database host "${url.hostname}" from ${variableName}`,
    );
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) {
    throw new Error(`${variableName} does not name a database`);
  }

  return {
    host: url.hostname,
    port: url.port || '5432',
    database,
  };
}

export function formatTarget(target) {
  return `${target.database} at ${target.host}:${target.port}`;
}
