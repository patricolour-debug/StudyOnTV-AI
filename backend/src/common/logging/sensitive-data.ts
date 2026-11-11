/**
 * Log sanitization helpers.
 *
 * Two complementary protections are applied:
 * 1. Sensitive object keys are replaced with `***` before serialization.
 * 2. Sensitive patterns inside free-form strings (Bearer tokens, JWT, API
 *    keys, database credentials, `password=...`) are masked and control
 *    characters are stripped to prevent log injection.
 */

const MASK = '***';
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LENGTH = 2000;

const SENSITIVE_KEY_PATTERNS: readonly RegExp[] = [
  /authorization/i,
  /cookie/i,
  /password/i,
  /passwd/i,
  /secret/i,
  /token/i,
  /api[-_]?key/i,
  /credential/i,
  /private[-_]?key/i,
  /database[-_]?url/i,
  /db[-_]?url/i,
  /^code$/i,
  /(wx|wechat|js|pairing|sms)[-_]?code/i,
];

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/** Masks sensitive patterns and removes control characters from a string. */
export function sanitizeString(value: string): string {
  let sanitized = value.replace(
    // eslint-disable-next-line no-control-regex
    /[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,
    ' ',
  );

  sanitized = sanitized.replace(
    /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    'Bearer ***',
  );
  sanitized = sanitized.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***');
  sanitized = sanitized.replace(
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    '[REDACTED_JWT]',
  );
  sanitized = sanitized.replace(
    /([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^:/@\s]+:[^@\s]+@/g,
    '$1***:***@',
  );
  sanitized = sanitized.replace(
    /((?:password|passwd|secret|token|api[-_]?key|app[-_]?secret)\s*[=:]\s*)[^\s,;&]+/gi,
    '$1***',
  );

  if (sanitized.length > MAX_STRING_LENGTH) {
    return `${sanitized.slice(0, MAX_STRING_LENGTH)}...[truncated]`;
  }

  return sanitized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Recursively sanitizes a value before it is written to a log entry.
 *
 * Never throws: circular references, unsupported values and excessive depth
 * are replaced with safe placeholders.
 */
export function sanitizeForLogging(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'function' || typeof value === 'symbol') {
    return `[${typeof value}]`;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
    };
  }

  if (depth >= MAX_DEPTH) {
    return '[Truncated]';
  }

  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeForLogging(item, depth + 1, seen));
  }

  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = isSensitiveKey(key)
        ? MASK
        : sanitizeForLogging(item, depth + 1, seen);
    }
    return result;
  }

  return '[Unserializable]';
}
