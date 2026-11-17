/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAuthConfig } from '../../../test/support/auth-test-config.js';
import { MemoryLogWriter } from '../../../test/support/test-app.js';
import type { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/errors/app.exception.js';
import { JsonLogger } from '../../common/logging/json.logger.js';
import { DeviceRateLimiter } from './device-rate-limiter.service.js';
import { DeviceTokenService } from './device-token.service.js';
import { DevicesService } from './devices.service.js';

interface FakeModels {
  device: {
    findMany: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  deviceCredential: { updateMany: ReturnType<typeof vi.fn> };
  devicePairing: { updateMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
}

function createHarness(): {
  service: DevicesService;
  prisma: FakeModels;
  logs: MemoryLogWriter;
} {
  const config = createAuthConfig();
  const device = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  };
  const deviceCredential = { updateMany: vi.fn() };
  const devicePairing = { updateMany: vi.fn() };
  const tx = { device, deviceCredential, devicePairing };
  const prisma: FakeModels = {
    device,
    deviceCredential,
    devicePairing,
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const logs = new MemoryLogWriter();
  const service = new DevicesService(
    { prisma } as unknown as DatabaseService,
    config,
    new DeviceTokenService(config),
    new DeviceRateLimiter(),
    new JsonLogger(logs),
  );
  return { service, prisma, logs };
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

describe('DevicesService', () => {
  it('maps active online, active offline and revoked devices', async () => {
    const harness = createHarness();
    const now = Date.now();
    harness.prisma.device.findMany.mockResolvedValue([
      {
        id: randomUUID(),
        displayName: 'Online TV',
        deviceType: 'tv',
        platform: 'android',
        model: null,
        appVersion: '0.1.0',
        status: 'active',
        lastSeenAt: new Date(now - 1000),
        pairedAt: new Date(now - 10_000),
      },
      {
        id: randomUUID(),
        displayName: 'Offline TV',
        deviceType: 'tv',
        platform: 'android',
        model: 'M',
        appVersion: '0.1.0',
        status: 'active',
        lastSeenAt: new Date(now - 10 * 60_000),
        pairedAt: new Date(now - 20 * 60_000),
      },
      {
        id: randomUUID(),
        displayName: 'Revoked TV',
        deviceType: 'tv',
        platform: 'android',
        model: null,
        appVersion: '0.1.0',
        status: 'revoked',
        lastSeenAt: null,
        pairedAt: new Date(now - 30 * 60_000),
      },
    ]);

    const devices = await harness.service.listDevices(randomUUID());

    expect(devices.map((device) => device.onlineStatus)).toEqual([
      'online',
      'offline',
      'offline',
    ]);
    expect(devices[2]?.status).toBe('revoked');
  });

  it('revokes the device, credentials and pending pairings in one transaction', async () => {
    const harness = createHarness();
    const deviceId = randomUUID();
    const familyId = randomUUID();
    harness.prisma.device.findFirst.mockResolvedValue({
      id: deviceId,
      familyId,
      status: 'active',
    });
    harness.prisma.device.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.deviceCredential.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.devicePairing.updateMany.mockResolvedValue({ count: 1 });

    const result = await harness.service.revokeDevice(deviceId, familyId);

    expect(result).toEqual({ revoked: true, deviceId });
    expect(harness.prisma.device.findFirst).toHaveBeenCalledWith({
      where: { id: deviceId, familyId },
    });
    expect(harness.prisma.deviceCredential.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deviceId, status: 'active' },
      }),
    );
    expect(harness.prisma.devicePairing.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deviceId, status: { in: ['pending', 'confirmed'] } },
      }),
    );
  });

  it('returns 404 for a device outside the authorized family', async () => {
    const harness = createHarness();
    harness.prisma.device.findFirst.mockResolvedValue(null);

    const error = await captureError(
      harness.service.revokeDevice(randomUUID(), randomUUID()),
    );

    expect(error.getStatus()).toBe(404);
    expect(error.code).toBe(40400);
    expect(harness.prisma.device.updateMany).not.toHaveBeenCalled();
  });

  it('updates heartbeat only for active devices', async () => {
    const harness = createHarness();
    const deviceId = randomUUID();
    harness.prisma.device.updateMany.mockResolvedValue({ count: 1 });

    const result = await harness.service.heartbeat(deviceId, '0.2.0');

    expect(result.deviceId).toBe(deviceId);
    expect(result.lastSeenAt).toBeInstanceOf(Date);
    const [heartbeatCall] = harness.prisma.device.updateMany.mock.calls[0] as [
      { where: Record<string, unknown>; data: Record<string, unknown> },
    ];
    expect(heartbeatCall.where).toEqual({ id: deviceId, status: 'active' });
    expect(heartbeatCall.data).toMatchObject({ appVersion: '0.2.0' });

    harness.prisma.device.updateMany.mockResolvedValue({ count: 0 });
    const error = await captureError(
      harness.service.heartbeat(randomUUID(), undefined),
    );
    expect(error.getStatus()).toBe(401);
    expect(error.code).toBe(40100);
  });

  it('does not log device tokens', async () => {
    const harness = createHarness();
    harness.prisma.device.updateMany.mockResolvedValue({ count: 1 });
    await harness.service.heartbeat(randomUUID(), '0.1.0');
    const logs = harness.logs.lines.join('\n');
    expect(logs).not.toContain('access_token');
    expect(logs).not.toContain('refresh_token');
  });
});
