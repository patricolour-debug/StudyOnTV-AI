/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAuthConfig } from '../../../test/support/auth-test-config.js';
import { MemoryLogWriter } from '../../../test/support/test-app.js';
import type { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import { DeviceRateLimiter } from '../devices/device-rate-limiter.service.js';
import { DeviceTokenService } from '../devices/device-token.service.js';
import { DevicePairingService } from './device-pairing.service.js';
import type { InitDevicePairingDto } from './dto/init-device-pairing.dto.js';

function makePublicKey(): InitDevicePairingDto['public_key'] {
  const { publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  return {
    kty: 'EC',
    crv: 'P-256',
    x: jwk.x ?? '',
    y: jwk.y ?? '',
  };
}

function dto(): InitDevicePairingDto {
  return {
    display_name: 'Test TV',
    device_type: 'tv',
    platform: 'android',
    model: 'TV',
    app_version: '0.1.0',
    public_key: makePublicKey(),
  };
}

function createHarness(): {
  service: DevicePairingService;
  deviceCreate: ReturnType<typeof vi.fn>;
  pairingCreate: ReturnType<typeof vi.fn>;
  pairingFindUnique: ReturnType<typeof vi.fn>;
  pairingUpdateMany: ReturnType<typeof vi.fn>;
} {
  const config = createAuthConfig();
  const deviceCreate = vi.fn(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: randomUUID(),
      ...data,
    }),
  );
  const pairingCreate = vi.fn(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: randomUUID(),
      ...data,
    }),
  );
  const pairingFindUnique = vi.fn();
  const pairingUpdateMany = vi.fn();
  const tx = {
    device: { create: deviceCreate },
    devicePairing: { create: pairingCreate },
  };
  const prisma = {
    device: { create: deviceCreate },
    devicePairing: {
      create: pairingCreate,
      findUnique: pairingFindUnique,
      updateMany: pairingUpdateMany,
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const service = new DevicePairingService(
    { prisma } as unknown as DatabaseService,
    config,
    new DeviceTokenService(config),
    new DeviceRateLimiter(),
    new JsonLogger(new MemoryLogWriter()),
  );
  return {
    service,
    deviceCreate,
    pairingCreate,
    pairingFindUnique,
    pairingUpdateMany,
  };
}

async function captureError(
  operation: Promise<unknown>,
): Promise<AppException> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof AppException) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected operation to fail');
}

describe('DevicePairingService', () => {
  it('creates a pending device and pairing without storing the raw code', async () => {
    const harness = createHarness();
    const request = dto();

    const result = await harness.service.init(
      request,
      `ip-${randomUUID()}`,
      'request-1',
    );

    expect(result.pairing_code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [deviceCall] = harness.deviceCreate.mock.calls[0] as [
      { data: Record<string, unknown> },
    ];
    expect(deviceCall.data).toMatchObject({
      displayName: 'Test TV',
      status: 'pending_pairing',
    });
    const pairingData = harness.pairingCreate.mock.calls[0]?.[0] as {
      data: { pairingCodeHash: string };
    };
    expect(pairingData.data.pairingCodeHash).toBe(
      createHash('sha256').update(result.pairing_code).digest('hex'),
    );
    expect(pairingData.data.pairingCodeHash).not.toContain(result.pairing_code);
  });

  it('rejects invalid public keys before creating a device', async () => {
    const harness = createHarness();
    const request = dto();
    request.public_key.x = 'not-a-coordinate';

    const error = await captureError(
      harness.service.init(request, `ip-${randomUUID()}`),
    );

    expect(error.getStatus()).toBe(400);
    expect(harness.deviceCreate).not.toHaveBeenCalled();
  });

  it('confirms only a pending, unexpired pairing', async () => {
    const harness = createHarness();
    const deviceId = randomUUID();
    const familyId = randomUUID();
    const userId = randomUUID();
    const pairingId = randomUUID();
    harness.pairingFindUnique.mockResolvedValue({
      id: pairingId,
      deviceId,
      status: 'pending',
      expiresAt: new Date(Date.now() + 60_000),
      device: { status: 'pending_pairing' },
    });
    harness.pairingUpdateMany.mockResolvedValue({ count: 1 });

    const result = await harness.service.confirm('code', familyId, userId);

    expect(result).toMatchObject({ device_id: deviceId, status: 'confirmed' });
    const [updateCall] = harness.pairingUpdateMany.mock.calls[0] as [
      { where: Record<string, unknown>; data: Record<string, unknown> },
    ];
    expect(updateCall.where).toMatchObject({
      id: pairingId,
      status: 'pending',
    });
    expect(updateCall.data).toMatchObject({
      status: 'confirmed',
      confirmedFamilyId: familyId,
      confirmedByUserId: userId,
    });
  });

  it('rejects expired or already confirmed pairings', async () => {
    const harness = createHarness();
    harness.pairingFindUnique.mockResolvedValue({
      id: randomUUID(),
      deviceId: randomUUID(),
      status: 'pending',
      expiresAt: new Date(Date.now() - 1000),
      device: { status: 'pending_pairing' },
    });

    const expired = await captureError(
      harness.service.confirm('code', randomUUID(), randomUUID()),
    );
    expect(expired.getStatus()).toBe(400);

    harness.pairingFindUnique.mockResolvedValue({
      id: randomUUID(),
      deviceId: randomUUID(),
      status: 'confirmed',
      expiresAt: new Date(Date.now() + 60_000),
      device: { status: 'pending_pairing' },
    });
    const confirmed = await captureError(
      harness.service.confirm('code', randomUUID(), randomUUID()),
    );
    expect(confirmed.getStatus()).toBe(400);
  });

  it('rejects a second family confirmation atomically', async () => {
    const harness = createHarness();
    harness.pairingFindUnique.mockResolvedValue({
      id: randomUUID(),
      deviceId: randomUUID(),
      status: 'pending',
      expiresAt: new Date(Date.now() + 60_000),
      device: { status: 'pending_pairing' },
    });
    harness.pairingUpdateMany.mockResolvedValue({ count: 0 });

    const error = await captureError(
      harness.service.confirm('code', randomUUID(), randomUUID()),
    );
    expect(error.getStatus()).toBe(400);
  });
});
