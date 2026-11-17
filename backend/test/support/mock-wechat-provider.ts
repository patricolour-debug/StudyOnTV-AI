import type {
  WeChatAuthProvider,
  WeChatIdentity,
} from '../../src/modules/auth/wechat/wechat-auth.provider.js';

export class MockWeChatAuthProvider implements WeChatAuthProvider {
  receivedCodes: string[] = [];

  handler: (code: string) => Promise<WeChatIdentity> = () =>
    Promise.reject(
      new Error('Mock WeChat provider handler was not configured'),
    );

  async exchangeCode(code: string): Promise<WeChatIdentity> {
    this.receivedCodes.push(code);
    return this.handler(code);
  }
}
