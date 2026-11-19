export interface LoginUser {
  id: string;
}

export interface LoginData {
  user: LoginUser;
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

export interface RefreshData {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  session_expires_at: string;
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  sessionExpiresAt: string;
  user: LoginUser | null;
}
