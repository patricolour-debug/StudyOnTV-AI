/** Security event types written to `auth_security_events`. */
export const AuthEventType = {
  REFRESH_TOKEN_REPLAY_DETECTED: 'refresh_token_replay_detected',
  SESSION_REVOKED: 'session_revoked',
  REFRESH_TOKEN_REVOKED: 'refresh_token_revoked',
} as const;

export type AuthEventTypeValue =
  (typeof AuthEventType)[keyof typeof AuthEventType];

/**
 * Internal, controlled failure reasons. They are logged for security
 * observability but never exposed to clients: all token failures share the
 * same public 401 response.
 */
export const AuthFailureReason = {
  ACCESS_TOKEN_MISSING: 'access_token_missing',
  ACCESS_TOKEN_INVALID: 'access_token_invalid',
  ACCESS_TOKEN_EXPIRED: 'access_token_expired',
  SESSION_REVOKED: 'session_revoked',
  SESSION_EXPIRED: 'session_expired',
  REFRESH_TOKEN_INVALID: 'refresh_token_invalid',
  REFRESH_TOKEN_EXPIRED: 'refresh_token_expired',
  REFRESH_TOKEN_REPLAY: 'refresh_token_replay',
  USER_DISABLED: 'user_disabled',
  AUTH_CONFIGURATION_MISSING: 'auth_configuration_missing',
} as const;

export type AuthFailureReasonValue =
  (typeof AuthFailureReason)[keyof typeof AuthFailureReason];

/** A rejected access/refresh token. The message never contains the token. */
export class AuthTokenError extends Error {
  constructor(readonly reason: AuthFailureReasonValue) {
    super(`Authentication token rejected: ${reason}`);
    this.name = 'AuthTokenError';
  }
}

/**
 * Missing or invalid auth configuration. Only the variable name is stored;
 * values are never included.
 */
export class AuthConfigurationError extends Error {
  constructor(readonly variable: string) {
    super(`Authentication configuration is missing or invalid: ${variable}`);
    this.name = 'AuthConfigurationError';
  }
}
