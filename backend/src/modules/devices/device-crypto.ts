import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';

export interface DevicePublicKeyInput {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export function generatePairingCode(): string {
  return randomBytes(32).toString('base64url');
}

export function hashPairingCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

export function generateChallenge(): string {
  return randomBytes(32).toString('base64url');
}

export function buildDeviceSignaturePayload(input: {
  deviceId: string;
  pairingId: string;
  challenge: string;
  expiresAt: Date;
}): string {
  return [
    'studyontv-device-pairing:v1',
    `device_id:${input.deviceId}`,
    `pairing_id:${input.pairingId}`,
    `challenge:${input.challenge}`,
    `expires_at:${input.expiresAt.toISOString()}`,
  ].join('\n');
}

export function normalizeDevicePublicKey(
  input: DevicePublicKeyInput,
): DevicePublicKeyInput {
  const jwk = {
    kty: input.kty,
    crv: input.crv,
    x: input.x,
    y: input.y,
  } as JsonWebKey;

  let key;
  try {
    key = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    throw new Error('invalid device public key');
  }

  if (
    key.asymmetricKeyType !== 'ec' ||
    key.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
  ) {
    throw new Error('invalid device public key curve');
  }

  return {
    kty: 'EC',
    crv: 'P-256',
    x: input.x,
    y: input.y,
  };
}

export function verifyDeviceSignature(
  publicKey: DevicePublicKeyInput,
  payload: string,
  signatureBase64url: string,
): boolean {
  try {
    const key = createPublicKey({
      key: {
        kty: publicKey.kty,
        crv: publicKey.crv,
        x: publicKey.x,
        y: publicKey.y,
      },
      format: 'jwk',
    });
    const signature = Buffer.from(signatureBase64url, 'base64url');
    if (signature.length === 0) {
      return false;
    }
    return verify(
      'sha256',
      Buffer.from(payload, 'utf8'),
      { key, dsaEncoding: 'der' },
      signature,
    );
  } catch {
    return false;
  }
}
