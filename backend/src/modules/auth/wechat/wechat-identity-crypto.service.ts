import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../../common/config/config.service.js';
import { AuthConfigurationError } from '../errors/auth-error-codes.js';

const FORMAT_VERSION = 'v1';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export class WechatIdentityDecryptionError extends Error {
  constructor() {
    super('Identity ciphertext is invalid');
    this.name = 'WechatIdentityDecryptionError';
  }
}

function decodeKey(value: string | undefined, variable: string): Buffer {
  if (!value || !KEY_PATTERN.test(value)) {
    throw new AuthConfigurationError(variable);
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== KEY_BYTES) {
    throw new AuthConfigurationError(variable);
  }
  return decoded;
}

/**
 * Encrypts WeChat identifiers at rest and computes their HMAC lookup digests.
 *
 * Ciphertext format:
 * `v1.<key_id>.<nonce_base64url>.<ciphertext_base64url>.<tag_base64url>`
 *
 * AES-256-GCM provides confidentiality and integrity; the version and key ID
 * are bound as additional authenticated data (AAD).
 */
@Injectable()
export class WechatIdentityCryptoService {
  constructor(private readonly config: AppConfigService) {}

  encryptIdentity(plaintext: string): string {
    const key = decodeKey(
      this.config.wechatIdentityEncryptionKey,
      'WECHAT_ID_ENCRYPTION_KEY',
    );
    const keyId = this.getKeyId();
    const nonce = randomBytes(NONCE_BYTES);
    const aad = Buffer.from(`${FORMAT_VERSION}.${keyId}`, 'utf8');
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return [
      FORMAT_VERSION,
      keyId,
      nonce.toString('base64url'),
      ciphertext.toString('base64url'),
      tag.toString('base64url'),
    ].join('.');
  }

  decryptIdentity(serialized: string): string {
    const parts = serialized.split('.');
    if (parts.length !== 5 || parts[0] !== FORMAT_VERSION) {
      throw new WechatIdentityDecryptionError();
    }

    const [, keyId, noncePart, ciphertextPart, tagPart] = parts;
    if (!keyId || !noncePart || !ciphertextPart || !tagPart) {
      throw new WechatIdentityDecryptionError();
    }

    const key = decodeKey(
      this.config.wechatIdentityEncryptionKey,
      'WECHAT_ID_ENCRYPTION_KEY',
    );
    if (keyId !== this.getKeyId()) {
      throw new WechatIdentityDecryptionError();
    }

    const nonce = Buffer.from(noncePart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    const ciphertext = Buffer.from(ciphertextPart, 'base64url');
    if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) {
      throw new WechatIdentityDecryptionError();
    }

    try {
      const aad = Buffer.from(`${FORMAT_VERSION}.${keyId}`, 'utf8');
      const decipher = createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new WechatIdentityDecryptionError();
    }
  }

  /** OpenID HMAC, scoped to the configured WeChat AppID. */
  hashOpenid(openid: string): string {
    const appId = this.config.wechatAppId;
    if (!appId || appId.trim().length === 0) {
      throw new AuthConfigurationError('WECHAT_APP_ID');
    }
    const pepper = decodeKey(
      this.config.wechatIdHashPepper,
      'WECHAT_ID_HASH_PEPPER',
    );
    return createHmac('sha256', pepper)
      .update(`openid:${appId}:${openid}`, 'utf8')
      .digest('hex');
  }

  /** UnionID HMAC; UnionID is global across applications. */
  hashUnionid(unionid: string): string {
    const pepper = decodeKey(
      this.config.wechatIdHashPepper,
      'WECHAT_ID_HASH_PEPPER',
    );
    return createHmac('sha256', pepper)
      .update(`unionid:${unionid}`, 'utf8')
      .digest('hex');
  }

  private getKeyId(): string {
    const keyId = this.config.wechatIdentityEncryptionKeyId;
    if (!keyId || !/^[A-Za-z0-9_-]{1,64}$/.test(keyId)) {
      throw new AuthConfigurationError('WECHAT_ID_ENCRYPTION_KEY_ID');
    }
    return keyId;
  }
}
