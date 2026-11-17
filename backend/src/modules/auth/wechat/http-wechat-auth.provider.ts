import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../../common/config/config.service.js';
import { AuthConfigurationError } from '../errors/auth-error-codes.js';
import {
  WechatProviderError,
  WechatProviderErrorKind,
  type WeChatAuthProvider,
  type WeChatIdentity,
  type WechatProviderErrorKindValue,
} from './wechat-auth.provider.js';

const JSCODE2SESSION_URL = 'https://api.weixin.qq.com/sns/jscode2session';

interface Jscode2SessionResponse {
  openid?: unknown;
  unionid?: unknown;
  session_key?: unknown;
  errcode?: unknown;
  errmsg?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorKindForErrcode(errcode: number): WechatProviderErrorKindValue {
  if ([40029, 40163, 40226].includes(errcode)) {
    return WechatProviderErrorKind.INVALID_CODE;
  }
  if ([45009, 45011].includes(errcode)) {
    return WechatProviderErrorKind.RATE_LIMITED;
  }
  return WechatProviderErrorKind.UNAVAILABLE;
}

/**
 * WeChat's official jscode2session client.
 *
 * The request URL contains the AppSecret and the one-time login code, so it is
 * never logged. Upstream errmsg/response bodies are never propagated.
 */
@Injectable()
export class HttpWechatAuthProvider implements WeChatAuthProvider {
  constructor(private readonly config: AppConfigService) {}

  async exchangeCode(code: string): Promise<WeChatIdentity> {
    const appId = this.config.wechatAppId;
    const appSecret = this.config.wechatAppSecret;
    if (!appId) {
      throw new AuthConfigurationError('WECHAT_APP_ID');
    }
    if (!appSecret) {
      throw new AuthConfigurationError('WECHAT_APP_SECRET');
    }

    const url = new URL(JSCODE2SESSION_URL);
    url.searchParams.set('appid', appId);
    url.searchParams.set('secret', appSecret);
    url.searchParams.set('js_code', code);
    url.searchParams.set('grant_type', 'authorization_code');

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.config.wechatApiTimeoutMs),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new WechatProviderError(WechatProviderErrorKind.TIMEOUT);
      }
      throw new WechatProviderError(WechatProviderErrorKind.UNAVAILABLE);
    }

    if (!response.ok) {
      if (response.status === 429) {
        throw new WechatProviderError(WechatProviderErrorKind.RATE_LIMITED);
      }
      throw new WechatProviderError(WechatProviderErrorKind.UNAVAILABLE);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_RESPONSE);
    }

    if (!isRecord(payload)) {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_RESPONSE);
    }

    const data = payload as Jscode2SessionResponse;
    if (data.errcode !== undefined) {
      if (typeof data.errcode !== 'number') {
        throw new WechatProviderError(WechatProviderErrorKind.INVALID_RESPONSE);
      }
      if (data.errcode !== 0) {
        throw new WechatProviderError(errorKindForErrcode(data.errcode));
      }
    }

    if (typeof data.openid !== 'string' || data.openid.length === 0) {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_RESPONSE);
    }

    if (
      data.unionid !== undefined &&
      data.unionid !== null &&
      typeof data.unionid !== 'string'
    ) {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_RESPONSE);
    }

    return {
      openid: data.openid,
      unionid:
        typeof data.unionid === 'string' && data.unionid.length > 0
          ? data.unionid
          : null,
    };
  }
}
