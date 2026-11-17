export interface WeChatIdentity {
  openid: string;
  unionid?: string | null;
}

export interface WeChatAuthProvider {
  exchangeCode(code: string): Promise<WeChatIdentity>;
}

export const WECHAT_AUTH_PROVIDER = Symbol('WECHAT_AUTH_PROVIDER');

export const WechatProviderErrorKind = {
  INVALID_CODE: 'invalid_code',
  RATE_LIMITED: 'rate_limited',
  TIMEOUT: 'timeout',
  UNAVAILABLE: 'unavailable',
  INVALID_RESPONSE: 'invalid_response',
} as const;

export type WechatProviderErrorKindValue =
  (typeof WechatProviderErrorKind)[keyof typeof WechatProviderErrorKind];

/** Provider failure with a controlled category; never contains upstream data. */
export class WechatProviderError extends Error {
  constructor(readonly kind: WechatProviderErrorKindValue) {
    super(`WeChat authentication provider failed: ${kind}`);
    this.name = 'WechatProviderError';
  }
}
