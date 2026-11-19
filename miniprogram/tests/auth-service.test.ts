import { describe, expect, it } from 'vitest';
import { AuthService, AuthenticationRequiredError } from '../services/auth-service';
import { MemoryTokenStorage } from '../utils/storage';
import {
  apiWith,
  envelope,
  errorEnvelope,
  jsonResponse,
  networkFailure,
} from './helpers';
import type { HttpRequestOptions } from '../services/api-client';
import type { StoredTokens } from '../types/auth';

const NOW = 1_800_000_000_000;
const LOGIN_RESPONSE = {
  user: { id: 'user-1' },
  access_token: 'access-1',
  token_type: 'Bearer' as const,
  expires_in: 3600,
  refresh_token: 'refresh-1',
  session_expires_at: '2026-11-19T02:00:00.000Z',
};

function tokens(overrides: Partial<StoredTokens> = {}): StoredTokens {
  return {
    accessToken: 'access-old',
    refreshToken: 'refresh-old',
    expiresAt: NOW + 3600_000,
    sessionExpiresAt: '2026-11-19T02:00:00.000Z',
    user: { id: 'user-1' },
    ...overrides,
  };
}

describe('AuthService', () => {
  it('logs in and stores the complete token set', async () => {
    const { api } = apiWith(async () => jsonResponse(200, envelope(LOGIN_RESPONSE)));
    const storage = new MemoryTokenStorage();
    const auth = new AuthService(api, storage, async () => 'wx-code', () => NOW);

    await auth.login();

    expect(auth.isAuthenticated()).toBe(true);
    expect(storage.load()).toMatchObject({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: NOW + 3600_000,
      user: { id: 'user-1' },
    });
  });

  it('does not store tokens when login fails', async () => {
    const { api } = apiWith(networkFailure);
    const storage = new MemoryTokenStorage();
    const auth = new AuthService(api, storage, async () => 'wx-code', () => NOW);

    await expect(auth.login()).rejects.toThrow();
    expect(storage.load()).toBeNull();
  });

  it('refreshes once on 401 and retries with the new access token', async () => {
    let familyCalls = 0;
    const { api, transport } = apiWith(async (options: HttpRequestOptions) => {
      if (options.path === '/auth/refresh') {
        return jsonResponse(200, envelope({
          access_token: 'access-new',
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: 'refresh-new',
          session_expires_at: '2026-11-19T03:00:00.000Z',
        }));
      }
      familyCalls += 1;
      if (familyCalls === 1) {
        return jsonResponse(401, errorEnvelope(401, 40100, 'unauthorized'));
      }
      return jsonResponse(200, envelope({ families: [], selected_family: null }));
    });
    const storage = new MemoryTokenStorage();
    storage.save(tokens());
    const auth = new AuthService(api, storage, async () => 'unused', () => NOW);

    await auth.authorizedRequest('/families/current', 'GET');

    expect(transport.calls.filter((call) => call.path === '/auth/refresh')).toHaveLength(1);
    expect(storage.load()).toMatchObject({
      accessToken: 'access-new',
      refreshToken: 'refresh-new',
    });
  });

  it('clears login state when refresh fails', async () => {
    let familyCalls = 0;
    const { api } = apiWith(async (options: HttpRequestOptions) => {
      if (options.path === '/auth/refresh') {
        return jsonResponse(401, errorEnvelope(401, 40100, 'refresh invalid'));
      }
      familyCalls += 1;
      return jsonResponse(401, errorEnvelope(401, 40100, 'unauthorized'));
    });
    const storage = new MemoryTokenStorage();
    storage.save(tokens());
    const auth = new AuthService(api, storage, async () => 'unused', () => NOW);

    await expect(auth.authorizedRequest('/families/current', 'GET')).rejects.toBeInstanceOf(
      AuthenticationRequiredError,
    );
    expect(storage.load()).toBeNull();
    expect(familyCalls).toBe(1);
  });

  it('shares one refresh across concurrent 401 responses', async () => {
    let releaseRefresh!: () => void;
    let refreshCalls = 0;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let familyCalls = 0;
    const { api, transport } = apiWith(async (options: HttpRequestOptions) => {
      if (options.path === '/auth/refresh') {
        refreshCalls += 1;
        await refreshGate;
        return jsonResponse(200, envelope({
          access_token: 'access-new',
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: 'refresh-new',
          session_expires_at: '2026-11-19T03:00:00.000Z',
        }));
      }
      familyCalls += 1;
      if (familyCalls <= 2) {
        return jsonResponse(401, errorEnvelope(401, 40100, 'unauthorized'));
      }
      return jsonResponse(200, envelope({ families: [], selected_family: null }));
    });
    const storage = new MemoryTokenStorage();
    storage.save(tokens());
    const auth = new AuthService(api, storage, async () => 'unused', () => NOW);

    const first = auth.authorizedRequest('/families/current', 'GET');
    const second = auth.authorizedRequest('/families/current', 'GET');
    await Promise.resolve();
    releaseRefresh();
    await Promise.all([first, second]);

    expect(refreshCalls).toBe(1);
    expect(transport.calls.filter((call) => call.path === '/auth/refresh')).toHaveLength(1);
  });
});
