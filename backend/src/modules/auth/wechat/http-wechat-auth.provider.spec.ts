/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthConfig } from '../../../../test/support/auth-test-config.js';
import {
  WechatProviderError,
  WechatProviderErrorKind,
} from './wechat-auth.provider.js';
import { HttpWechatAuthProvider } from './http-wechat-auth.provider.js';

const code = 'test-wechat-login-code-123';
const appSecret = 'test-only-wechat-app-secret';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function createProvider(timeoutMs = 5000): HttpWechatAuthProvider {
  return new HttpWechatAuthProvider(
    createAuthConfig({ wechatApiTimeoutMs: timeoutMs }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HttpWechatAuthProvider', () => {
  it('returns OpenID and optional UnionID without session_key', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        openid: 'openid-1',
        unionid: 'unionid-1',
        session_key: 'must-not-leak',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const identity = await createProvider().exchangeCode(code);

    expect(identity).toEqual({ openid: 'openid-1', unionid: 'unionid-1' });
    expect(identity).not.toHaveProperty('session_key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('allows a missing UnionID', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ openid: 'openid-1' })),
    );

    await expect(createProvider().exchangeCode(code)).resolves.toEqual({
      openid: 'openid-1',
      unionid: null,
    });
  });

  it('maps invalid/used codes to invalid_code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ errcode: 40029, errmsg: 'invalid code' }),
      ),
    );

    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.INVALID_CODE,
    });
  });

  it('maps WeChat system busy to unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ errcode: -1, errmsg: 'system busy' })),
    );

    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.UNAVAILABLE,
    });
  });

  it('maps WeChat rate limits to rate_limited', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ errcode: 45011, errmsg: 'rate limited' }),
      ),
    );

    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.RATE_LIMITED,
    });
  });

  it('maps HTTP failures to controlled provider errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'unavailable' }, 500)),
    );
    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.UNAVAILABLE,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'rate' }, 429)),
    );
    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.RATE_LIMITED,
    });
  });

  it('maps network failures to unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('socket closed');
      }),
    );

    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.UNAVAILABLE,
    });
  });

  it('maps timeouts to a timeout error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const error = new Error('aborted');
              error.name = 'TimeoutError';
              reject(error);
            });
          }),
      ),
    );

    await expect(createProvider(20).exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.TIMEOUT,
    });
  });

  it('maps invalid JSON to invalid_response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('invalid json');
        },
      })),
    );

    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.INVALID_RESPONSE,
    });
  });

  it('rejects missing or wrongly typed fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ unionid: 'u' })),
    );
    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.INVALID_RESPONSE,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ openid: 42 })),
    );
    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.INVALID_RESPONSE,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ openid: 'o', unionid: 42 })),
    );
    await expect(createProvider().exchangeCode(code)).rejects.toMatchObject({
      kind: WechatProviderErrorKind.INVALID_RESPONSE,
    });
  });

  it('never includes code, AppSecret, OpenID or UnionID in errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          errcode: -1,
          errmsg: 'secret errmsg with openid',
        }),
      ),
    );

    try {
      await createProvider().exchangeCode(code);
    } catch (error) {
      expect(error).toBeInstanceOf(WechatProviderError);
      const serialized = `${String(error)} ${(error as Error).message}`;
      expect(serialized).not.toContain(code);
      expect(serialized).not.toContain(appSecret);
      expect(serialized).not.toContain('openid');
      expect(serialized).not.toContain('session_key');
    }
  });

  it('fails closed without AppID or AppSecret', async () => {
    const noAppId = new HttpWechatAuthProvider(
      createAuthConfig({ wechatAppId: undefined }),
    );
    await expect(noAppId.exchangeCode(code)).rejects.toThrow(/WECHAT_APP_ID/);

    const noSecret = new HttpWechatAuthProvider(
      createAuthConfig({ wechatAppSecret: undefined }),
    );
    await expect(noSecret.exchangeCode(code)).rejects.toThrow(
      /WECHAT_APP_SECRET/,
    );
  });
});
