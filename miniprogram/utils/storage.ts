import type { StoredTokens } from '../types/auth';

const TOKEN_KEY = 'studyontv.auth.tokens.v1';

export interface TokenStorage {
  load(): StoredTokens | null;
  save(tokens: StoredTokens): void;
  clear(): void;
}

function isStoredTokens(value: unknown): value is StoredTokens {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StoredTokens>;
  return (
    typeof candidate.accessToken === 'string' &&
    typeof candidate.refreshToken === 'string' &&
    typeof candidate.expiresAt === 'number' &&
    typeof candidate.sessionExpiresAt === 'string'
  );
}

export class WxTokenStorage implements TokenStorage {
  load(): StoredTokens | null {
    const value = wx.getStorageSync(TOKEN_KEY);
    return isStoredTokens(value) ? value : null;
  }

  save(tokens: StoredTokens): void {
    wx.setStorageSync(TOKEN_KEY, tokens);
  }

  clear(): void {
    wx.removeStorageSync(TOKEN_KEY);
  }
}

export class MemoryTokenStorage implements TokenStorage {
  private tokens: StoredTokens | null = null;

  load(): StoredTokens | null {
    return this.tokens ? { ...this.tokens } : null;
  }

  save(tokens: StoredTokens): void {
    this.tokens = { ...tokens };
  }

  clear(): void {
    this.tokens = null;
  }
}

export const TOKEN_STORAGE_KEY = TOKEN_KEY;
