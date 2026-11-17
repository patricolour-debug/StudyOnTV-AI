/* eslint-disable @typescript-eslint/require-await -- test doubles resolve synchronously */
import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthConfig } from '../../../../test/support/auth-test-config.js';
import { MockWeChatAuthProvider } from '../../../../test/support/mock-wechat-provider.js';
import type { DatabaseService } from '../../../common/database/database.service.js';
import { AppException } from '../../../common/errors/app.exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import { JsonLogger } from '../../../common/logging/json.logger.js';
import { MemoryLogWriter } from '../../../../test/support/test-app.js';
import type { AuthSessionService } from '../auth-session.service.js';
import { AuthConfigurationError } from '../errors/auth-error-codes.js';
import { WechatIdentityCryptoService } from './wechat-identity-crypto.service.js';
import {
  WechatProviderError,
  WechatProviderErrorKind,
} from './wechat-auth.provider.js';
import { WechatLoginService } from './wechat-login.service.js';

interface FakeUser {
  id: string;
  status: 'active' | 'disabled';
  wechatOpenidEncrypted: string;
  wechatOpenidHash: string;
  wechatUnionidEncrypted: string | null;
  wechatUnionidHash: string | null;
}

interface FakePrisma {
  user: {
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
}

interface LoginHarness {
  service: WechatLoginService;
  provider: MockWeChatAuthProvider;
  crypto: WechatIdentityCryptoService;
  users: FakeUser[];
  prisma: FakePrisma;
  sessionMock: ReturnType<typeof vi.fn>;
  logs: MemoryLogWriter;
  setDuplicateOnCreate: (value: boolean) => void;
}

function createHarness(overrides: Record<string, unknown> = {}): LoginHarness {
  const config = createAuthConfig(overrides);
  const crypto = new WechatIdentityCryptoService(config);
  const provider = new MockWeChatAuthProvider();
  const logs = new MemoryLogWriter();
  const users: FakeUser[] = [];
  let duplicateOnCreate = false;

  const prisma: FakePrisma = {
    user: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { wechatOpenidHash?: string; id?: string };
        }) => {
          if (where.wechatOpenidHash) {
            return (
              users.find(
                (user) => user.wechatOpenidHash === where.wechatOpenidHash,
              ) ?? null
            );
          }
          return users.find((user) => user.id === where.id) ?? null;
        },
      ),
      create: vi.fn(
        async ({ data }: { data: Omit<FakeUser, 'id' | 'status'> }) => {
          if (duplicateOnCreate) {
            throw Object.assign(new Error('duplicate'), { code: 'P2002' });
          }
          const user: FakeUser = {
            id: randomUUID(),
            status: 'active',
            ...data,
          };
          users.push(user);
          return user;
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; wechatUnionidHash: null };
          data: Partial<FakeUser>;
        }) => {
          const user = users.find(
            (item) => item.id === where.id && item.wechatUnionidHash === null,
          );
          if (!user) {
            return { count: 0 };
          }
          Object.assign(user, data);
          return { count: 1 };
        },
      ),
    },
  };

  const sessionMock = vi.fn(async (userId: string) => {
    const user = users.find((item) => item.id === userId);
    if (!user) {
      throw new Error('user not found');
    }
    if (user.status === 'disabled') {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        '账号不可用',
      );
    }
    return {
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      tokenType: 'Bearer' as const,
      expiresIn: 600,
      sessionExpiresAt: new Date(Date.now() + 60_000),
      sessionId: randomUUID(),
      user: { id: userId },
    };
  });

  const database = { prisma } as unknown as DatabaseService;
  const sessions = {
    createParentSession: sessionMock,
  } as unknown as AuthSessionService;
  const service = new WechatLoginService(
    provider,
    crypto,
    database,
    sessions,
    new JsonLogger(logs),
  );

  return {
    service,
    provider,
    crypto,
    users,
    prisma,
    sessionMock,
    logs,
    // internal hook used by the duplicate-race test
    ...({
      setDuplicateOnCreate: (value: boolean) => {
        duplicateOnCreate = value;
      },
    } as object),
  } as ReturnType<typeof createHarness>;
}

function seedUser(
  crypto: WechatIdentityCryptoService,
  openid: string,
  unionid?: string,
  status: 'active' | 'disabled' = 'active',
): FakeUser {
  return {
    id: randomUUID(),
    status,
    wechatOpenidEncrypted: crypto.encryptIdentity(openid),
    wechatOpenidHash: crypto.hashOpenid(openid),
    wechatUnionidEncrypted: unionid ? crypto.encryptIdentity(unionid) : null,
    wechatUnionidHash: unionid ? crypto.hashUnionid(unionid) : null,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WechatLoginService', () => {
  it('reuses an existing internal user', async () => {
    const harness = createHarness();
    const existing = seedUser(harness.crypto, 'openid-existing');
    harness.users.push(existing);
    harness.provider.handler = async () => ({
      openid: 'openid-existing',
      unionid: null,
    });

    const result = await harness.service.login('code-existing', 'req-1');

    expect(result.user.id).toBe(existing.id);
    expect(harness.sessionMock).toHaveBeenCalledTimes(1);
    expect(harness.sessionMock).toHaveBeenCalledWith(existing.id, {
      requestId: 'req-1',
    });
    expect(harness.users).toHaveLength(1);
  });

  it('creates exactly one user with encrypted and HMAC identity fields', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => ({
      openid: 'openid-new',
      unionid: 'unionid-new',
    });

    const result = await harness.service.login('code-new');

    expect(harness.users).toHaveLength(1);
    const user = harness.users[0];
    expect(user?.id).toBe(result.user.id);
    expect(user?.wechatOpenidEncrypted).toMatch(/^v1\./);
    expect(user?.wechatOpenidEncrypted).not.toContain('openid-new');
    expect(user?.wechatOpenidHash).toBe(
      harness.crypto.hashOpenid('openid-new'),
    );
    expect(user?.wechatUnionidEncrypted).not.toContain('unionid-new');
    expect(user?.wechatUnionidHash).toBe(
      harness.crypto.hashUnionid('unionid-new'),
    );
  });

  it('allows a missing UnionID and keeps fields nullable', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => ({ openid: 'openid-no-unionid' });

    await harness.service.login('code');

    expect(harness.users[0]?.wechatUnionidEncrypted).toBeNull();
    expect(harness.users[0]?.wechatUnionidHash).toBeNull();
  });

  it('backfills a missing UnionID on an existing user', async () => {
    const harness = createHarness();
    const existing = seedUser(harness.crypto, 'openid-backfill');
    harness.users.push(existing);
    harness.provider.handler = async () => ({
      openid: 'openid-backfill',
      unionid: 'unionid-backfill',
    });

    await harness.service.login('code');

    expect(existing.wechatUnionidHash).toBe(
      harness.crypto.hashUnionid('unionid-backfill'),
    );
    expect(
      harness.crypto.decryptIdentity(existing.wechatUnionidEncrypted ?? ''),
    ).toBe('unionid-backfill');
    expect(harness.users).toHaveLength(1);
  });

  it('does not silently overwrite an existing different UnionID', async () => {
    const harness = createHarness();
    const existing = seedUser(harness.crypto, 'openid-mismatch', 'unionid-old');
    harness.users.push(existing);
    const oldHash = existing.wechatUnionidHash;
    harness.provider.handler = async () => ({
      openid: 'openid-mismatch',
      unionid: 'unionid-new',
    });

    await harness.service.login('code');

    expect(existing.wechatUnionidHash).toBe(oldHash);
    expect(
      harness.crypto.decryptIdentity(existing.wechatUnionidEncrypted ?? ''),
    ).toBe('unionid-old');
    expect(harness.logs.lines.join('\n')).not.toContain('unionid-new');
  });

  it('rejects a disabled user without creating a replacement', async () => {
    const harness = createHarness();
    const disabled = seedUser(
      harness.crypto,
      'openid-disabled',
      undefined,
      'disabled',
    );
    harness.users.push(disabled);
    harness.provider.handler = async () => ({ openid: 'openid-disabled' });

    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 40300,
    });
    expect(harness.users).toHaveLength(1);
  });

  it('does not create users or sessions when the provider fails', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.INVALID_CODE);
    };

    await expect(harness.service.login('bad-code')).rejects.toMatchObject({
      code: 40100,
    });

    expect(harness.users).toHaveLength(0);
    expect(harness.sessionMock).not.toHaveBeenCalled();
  });

  it('maps provider timeouts and rate limits to controlled errors', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.TIMEOUT);
    };
    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 50000,
    });

    harness.provider.handler = async () => {
      throw new WechatProviderError(WechatProviderErrorKind.RATE_LIMITED);
    };
    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 42900,
    });
    expect(harness.users).toHaveLength(0);
  });

  it('reuses the user created by a concurrent first login (P2002)', async () => {
    const harness = createHarness();
    const existing = seedUser(harness.crypto, 'openid-race');
    harness.users.push(existing);
    harness.setDuplicateOnCreate(true);
    harness.provider.handler = async () => ({ openid: 'openid-race' });

    // First lookup misses, create collides, second lookup finds the winner.
    harness.prisma.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);

    const result = await harness.service.login('code');

    expect(result.user.id).toBe(existing.id);
    expect(harness.users).toHaveLength(1);
    expect(harness.sessionMock).toHaveBeenCalledWith(existing.id, {
      requestId: null,
    });
  });

  it('fails closed when the login configuration is missing', async () => {
    const harness = createHarness({
      wechatIdentityEncryptionKey: undefined,
    });
    harness.provider.handler = async () => ({ openid: 'openid-config' });

    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 50000,
    });
    expect(harness.users).toHaveLength(0);
    expect(harness.sessionMock).not.toHaveBeenCalled();
  });

  it('maps provider configuration errors to a controlled 503', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => {
      throw new AuthConfigurationError('WECHAT_APP_ID');
    };

    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 50000,
    });
    expect(harness.users).toHaveLength(0);
  });

  it('maps session configuration failures to a controlled 503', async () => {
    const harness = createHarness();
    const existing = seedUser(harness.crypto, 'openid-session-config');
    harness.users.push(existing);
    harness.provider.handler = async () => ({
      openid: 'openid-session-config',
    });
    harness.sessionMock.mockRejectedValueOnce(
      new AuthConfigurationError('JWT_ACCESS_SECRET'),
    );

    await expect(harness.service.login('code')).rejects.toMatchObject({
      code: 50000,
    });
  });

  it('does not log code, OpenID, UnionID or identity digests', async () => {
    const harness = createHarness();
    harness.provider.handler = async () => ({
      openid: 'openid-log-secret',
      unionid: 'unionid-log-secret',
    });

    await harness.service.login('code-log-secret');
    const logs = harness.logs.lines.join('\n');

    expect(logs).not.toContain('code-log-secret');
    expect(logs).not.toContain('openid-log-secret');
    expect(logs).not.toContain('unionid-log-secret');
    expect(logs).not.toContain(harness.crypto.hashOpenid('openid-log-secret'));
    expect(logs).not.toContain(
      harness.crypto.hashUnionid('unionid-log-secret'),
    );
  });
});
