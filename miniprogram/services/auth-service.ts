import { ApiClient, ApiError, NetworkError } from './api-client';
import type { LoginData, RefreshData, StoredTokens } from '../types/auth';
import type { TokenStorage } from '../utils/storage';

export class AuthenticationRequiredError extends Error {
  constructor(message = '登录状态已失效，请重新登录') {
    super(message);
    this.name = 'AuthenticationRequiredError';
  }
}

export type LoginCodeProvider = () => Promise<string>;

export class AuthService {
  private refreshPromise: Promise<void> | null = null;

  constructor(
    private readonly api: ApiClient,
    private readonly storage: TokenStorage,
    private readonly loginCodeProvider: LoginCodeProvider,
    private readonly now: () => number = Date.now,
  ) {}

  isAuthenticated(): boolean {
    return this.storage.load() !== null;
  }

  getStoredTokens(): StoredTokens | null {
    return this.storage.load();
  }

  async login(): Promise<void> {
    const code = await this.loginCodeProvider();
    if (!code) throw new AuthenticationRequiredError('微信登录失败');
    const data = await this.api.request<LoginData>({
      path: '/auth/wechat-login',
      method: 'POST',
      data: { code },
    });
    this.storage.save(this.toStoredTokens(data));
  }

  async logout(): Promise<void> {
    this.storage.clear();
  }

  async getAccessToken(): Promise<string> {
    const tokens = this.storage.load();
    if (!tokens) throw new AuthenticationRequiredError();
    if (tokens.expiresAt <= this.now() + 30_000) {
      await this.refresh();
      return this.requireAccessToken();
    }
    return tokens.accessToken;
  }

  /**
   * Authorized request helper with one refresh attempt on 401 and a
   * single-flight refresh to prevent concurrent token rotation storms.
   */
  async authorizedRequest<T>(path: string, method: 'GET' | 'POST' = 'GET', data?: unknown): Promise<T> {
    const token = await this.getAccessToken();
    try {
      return await this.api.request<T>({
        path,
        method,
        data,
        authToken: token,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.statusCode !== 401) throw error;
      await this.refresh();
      const retryToken = this.requireAccessToken();
      try {
        return await this.api.request<T>({
          path,
          method,
          data,
          authToken: retryToken,
        });
      } catch (retryError) {
        if (retryError instanceof ApiError && retryError.statusCode === 401) {
          await this.logout();
          throw new AuthenticationRequiredError();
        }
        throw retryError;
      }
    }
  }

  refresh(): Promise<void> {
    if (!this.refreshPromise) {
      this.refreshPromise = this.performRefresh().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  private async performRefresh(): Promise<void> {
    const tokens = this.storage.load();
    if (!tokens) throw new AuthenticationRequiredError();
    try {
      const data = await this.api.request<RefreshData>({
        path: '/auth/refresh',
        method: 'POST',
        data: { refresh_token: tokens.refreshToken },
      });
      if (
        typeof data.access_token !== 'string' ||
        typeof data.refresh_token !== 'string' ||
        typeof data.expires_in !== 'number'
      ) {
        throw new AuthenticationRequiredError('刷新登录状态失败');
      }
      this.storage.save({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: this.now() + data.expires_in * 1000,
        sessionExpiresAt: data.session_expires_at,
        user: tokens.user,
      });
    } catch (error) {
      await this.logout();
      if (error instanceof NetworkError) throw error;
      throw new AuthenticationRequiredError();
    }
  }

  private requireAccessToken(): string {
    const tokens = this.storage.load();
    if (!tokens) throw new AuthenticationRequiredError();
    return tokens.accessToken;
  }

  private toStoredTokens(data: LoginData): StoredTokens {
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: this.now() + data.expires_in * 1000,
      sessionExpiresAt: data.session_expires_at,
      user: data.user,
    };
  }
}
