import { describe, expect, it } from 'vitest';
import {
  TEST_WECHAT_ALTERNATE_ENCRYPTION_KEY,
  TEST_WECHAT_APP_ID,
  TEST_WECHAT_ENCRYPTION_KEY,
  TEST_WECHAT_ENCRYPTION_KEY_ID,
  TEST_WECHAT_ID_HASH_PEPPER,
  createAuthConfig,
} from '../../../../test/support/auth-test-config.js';
import { AuthConfigurationError } from '../errors/auth-error-codes.js';
import {
  WechatIdentityCryptoService,
  WechatIdentityDecryptionError,
} from './wechat-identity-crypto.service.js';

function service(overrides = {}): WechatIdentityCryptoService {
  return new WechatIdentityCryptoService(createAuthConfig(overrides));
}

describe('WechatIdentityCryptoService encryption', () => {
  it('round-trips OpenID and UnionID with AES-256-GCM', () => {
    const crypto = service();
    const openid = 'openid-example-123';
    const unionid = 'unionid-example-456';

    const openidCipher = crypto.encryptIdentity(openid);
    const unionidCipher = crypto.encryptIdentity(unionid);

    expect(openidCipher).not.toContain(openid);
    expect(unionidCipher).not.toContain(unionid);
    expect(openidCipher.split('.')).toHaveLength(5);
    expect(
      openidCipher.startsWith(`v1.${TEST_WECHAT_ENCRYPTION_KEY_ID}.`),
    ).toBe(true);
    expect(crypto.decryptIdentity(openidCipher)).toBe(openid);
    expect(crypto.decryptIdentity(unionidCipher)).toBe(unionid);
  });

  it('uses a fresh nonce for each encryption', () => {
    const crypto = service();
    const first = crypto.encryptIdentity('same-openid');
    const second = crypto.encryptIdentity('same-openid');

    expect(first).not.toBe(second);
    expect(first.split('.')[2]).not.toBe(second.split('.')[2]);
    expect(crypto.decryptIdentity(first)).toBe('same-openid');
    expect(crypto.decryptIdentity(second)).toBe('same-openid');
  });

  it('rejects tampered ciphertext and authentication tags', () => {
    const crypto = service();
    const parts = crypto.encryptIdentity('tamper-me').split('.');

    const tamperedCipher = [...parts];
    tamperedCipher[3] = `${tamperedCipher[3]?.slice(0, -2)}AA`;
    expect(() => crypto.decryptIdentity(tamperedCipher.join('.'))).toThrow(
      WechatIdentityDecryptionError,
    );

    const tamperedTag = [...parts];
    tamperedTag[4] = `${tamperedTag[4]?.slice(0, -2)}AA`;
    expect(() => crypto.decryptIdentity(tamperedTag.join('.'))).toThrow(
      WechatIdentityDecryptionError,
    );
  });

  it('rejects a ciphertext encrypted with another key ID', () => {
    const first = service();
    const second = service({
      wechatIdentityEncryptionKeyId: 'another-key-id',
    });
    const cipher = first.encryptIdentity('key-id-test');

    expect(() => second.decryptIdentity(cipher)).toThrow(
      WechatIdentityDecryptionError,
    );
  });

  it('rejects malformed ciphertext formats', () => {
    const crypto = service();

    expect(() => crypto.decryptIdentity('garbage')).toThrow(
      WechatIdentityDecryptionError,
    );
    expect(() => crypto.decryptIdentity('v2.test.a.b.c')).toThrow(
      WechatIdentityDecryptionError,
    );
  });

  it('fails closed when encryption configuration is missing or invalid', () => {
    const missingKey = service({ wechatIdentityEncryptionKey: undefined });
    expect(() => missingKey.encryptIdentity('openid')).toThrow(
      AuthConfigurationError,
    );

    const missingKeyId = service({ wechatIdentityEncryptionKeyId: undefined });
    expect(() => missingKeyId.encryptIdentity('openid')).toThrow(
      /WECHAT_ID_ENCRYPTION_KEY_ID/,
    );

    const shortKey = service({ wechatIdentityEncryptionKey: 'short' });
    expect(() => shortKey.encryptIdentity('openid')).toThrow(
      AuthConfigurationError,
    );

    const alternate = service({
      wechatIdentityEncryptionKey: TEST_WECHAT_ALTERNATE_ENCRYPTION_KEY,
    });
    expect(alternate.encryptIdentity('openid')).not.toContain('openid');
  });
});

describe('WechatIdentityCryptoService HMAC', () => {
  it('hashes the same OpenID + AppID deterministically', () => {
    const crypto = service();
    const first = crypto.hashOpenid('openid-123');
    const second = crypto.hashOpenid('openid-123');

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(second);
  });

  it('scopes OpenID hashes by AppID', () => {
    const first = service();
    const second = service({ wechatAppId: 'wx-other-app-id' });

    expect(first.hashOpenid('openid-123')).not.toBe(
      second.hashOpenid('openid-123'),
    );
    expect(TEST_WECHAT_APP_ID).not.toBe('wx-other-app-id');
  });

  it('uses different domains for OpenID and UnionID', () => {
    const crypto = service();

    expect(crypto.hashOpenid('same-value')).not.toBe(
      crypto.hashUnionid('same-value'),
    );
  });

  it('fails closed when the HMAC pepper or AppID is missing', () => {
    const noPepper = service({ wechatIdHashPepper: undefined });
    expect(() => noPepper.hashOpenid('openid')).toThrow(
      /WECHAT_ID_HASH_PEPPER/,
    );

    const noAppId = service({ wechatAppId: undefined });
    expect(() => noAppId.hashOpenid('openid')).toThrow(/WECHAT_APP_ID/);
    expect(() => noAppId.hashUnionid('unionid')).not.toThrow();
  });

  it('uses the configured test pepper and never returns the raw identifier', () => {
    const crypto = service();
    const hash = crypto.hashOpenid('openid-sensitive');
    expect(hash).not.toContain('openid-sensitive');
    expect(TEST_WECHAT_ID_HASH_PEPPER.length).toBe(43);
    expect(TEST_WECHAT_ENCRYPTION_KEY.length).toBe(43);
  });
});
