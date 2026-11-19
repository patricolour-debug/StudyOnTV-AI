import { describe, expect, it } from 'vitest';
import { PairingFlow } from '../services/pairing-flow';
import { ApiError, NetworkError } from '../services/api-client';
import { AuthenticationRequiredError } from '../services/auth-service';
import {
  FakeAuth,
  FakeFamilies,
  FakePairing,
  OWNER_FAMILY,
  PARENT_FAMILY,
  VIEWER_FAMILY,
} from './helpers';

const CODE = 'AbC_123-xyz';

function createFlow(
  roleFamily = OWNER_FAMILY,
  authenticated = true,
): { flow: PairingFlow; auth: FakeAuth; families: FakeFamilies; pairing: FakePairing } {
  const auth = new FakeAuth(authenticated);
  const families = new FakeFamilies();
  families.families = [roleFamily];
  const pairing = new FakePairing();
  return { flow: new PairingFlow(auth, families, pairing), auth, families, pairing };
}

async function readyFlow(roleFamily = OWNER_FAMILY): Promise<{
  flow: PairingFlow;
  auth: FakeAuth;
  families: FakeFamilies;
  pairing: FakePairing;
}> {
  const context = createFlow(roleFamily);
  await context.flow.initialize();
  const state = context.flow.selectFamily(roleFamily.id);
  expect(state.status).toBe('ready');
  return context;
}

describe('PairingFlow', () => {
  it('starts unauthenticated without stored login', async () => {
    const context = createFlow(OWNER_FAMILY, false);
    const state = await context.flow.initialize();
    expect(state.status).toBe('unauthenticated');
    expect(context.families.calls).toBe(0);
  });

  it('logs in and loads families', async () => {
    const context = createFlow(OWNER_FAMILY, false);
    context.families.families = [OWNER_FAMILY];
    const state = await context.flow.login();
    expect(context.auth.loginCalls).toBe(1);
    expect(state.status).toBe('ready');
    expect(state.families).toHaveLength(1);
  });

  it('returns to unauthenticated on login failure without a family call', async () => {
    const context = createFlow(OWNER_FAMILY, false);
    context.auth.loginError = new NetworkError();
    const state = await context.flow.login();
    expect(state.status).toBe('unauthenticated');
    expect(state.message).toContain('微信登录失败');
    expect(state.families).toHaveLength(0);
    expect(context.families.calls).toBe(0);
  });

  it('allows a direct login retry after login failure', async () => {
    const context = createFlow(OWNER_FAMILY, false);
    context.auth.loginError = new NetworkError();
    expect((await context.flow.login()).status).toBe('unauthenticated');
    context.auth.loginError = null;
    context.families.families = [OWNER_FAMILY];

    const retried = await context.flow.login();

    expect(context.auth.loginCalls).toBe(2);
    expect(context.families.calls).toBe(1);
    expect(retried.status).toBe('ready');
  });

  it('keeps family-loading errors distinct from login failures', async () => {
    const context = createFlow(OWNER_FAMILY, false);
    context.families.error = new NetworkError();

    const state = await context.flow.login();

    expect(context.auth.loginCalls).toBe(1);
    expect(context.families.calls).toBe(1);
    expect(state.status).toBe('error');
    expect(state.message).toContain('网络连接失败');
  });

  it('shows no-family state for an empty family list', async () => {
    const context = createFlow(OWNER_FAMILY);
    context.families.families = [];
    const state = await context.flow.initialize();
    expect(state.status).toBe('noFamilies');
    expect(state.families).toHaveLength(0);
  });

  it.each([OWNER_FAMILY, PARENT_FAMILY])(
    'allows $role families to be selected',
    async (family) => {
      const context = await readyFlow(family);
      expect(context.flow.getState().selectedFamily?.id).toBe(family.id);
      expect(context.flow.getState().selectedFamily?.role).toBe(family.role);
    },
  );

  it('does not select or confirm a viewer family', async () => {
    const context = createFlow(VIEWER_FAMILY);
    await context.flow.initialize();
    const selected = context.flow.selectFamily(VIEWER_FAMILY.id);
    expect(selected.selectedFamily).toBeNull();
    expect(selected.message).toContain('查看者');

    const scanned = context.flow.acceptScannedCode(CODE);
    expect(scanned.status).toBe('error');
    expect(await context.flow.confirm()).toMatchObject({ status: 'error' });
    expect(context.pairing.calls).toBe(0);
  });

  it.each(['', 'has spaces', 'slash/value', 'a'.repeat(513), '中文'])(
    'rejects invalid scan content %j without calling the backend',
    async (code) => {
      const context = await readyFlow();
      const state = context.flow.acceptScannedCode(code);
      expect(state.status).toBe('error');
      expect(state.message).toContain('二维码内容无效');
      expect(context.pairing.calls).toBe(0);
    },
  );

  it('accepts a valid raw pairing code but does not submit immediately', async () => {
    const context = await readyFlow();
    const state = context.flow.acceptScannedCode(CODE);
    expect(state.status).toBe('confirm');
    expect(state.scanMatched).toBe(true);
    expect(context.pairing.calls).toBe(0);
  });

  it('confirms against the selected family and returns success', async () => {
    const context = await readyFlow();
    context.flow.acceptScannedCode(CODE);
    const state = await context.flow.confirm();
    expect(state.status).toBe('success');
    expect(state.deviceId).toBe('device-1');
    expect(context.pairing.calls).toBe(1);
    expect(state.message).toContain('安全凭证交换');
  });

  it('maps backend errors to safe user-facing messages', async () => {
    const context = await readyFlow();
    context.flow.acceptScannedCode(CODE);
    context.pairing.error = new ApiError(400, 40000, 'raw backend detail');
    const state = await context.flow.confirm();
    expect(state.status).toBe('error');
    expect(state.message).toContain('配对码无效');
    expect(state.message).not.toContain('raw backend detail');
  });

  it('requires login again on expired authentication', async () => {
    const context = await readyFlow();
    context.flow.acceptScannedCode(CODE);
    context.pairing.error = new AuthenticationRequiredError();
    const state = await context.flow.confirm();
    expect(state.status).toBe('unauthenticated');
    expect(state.message).toContain('重新登录');
  });

  it('guards duplicate confirmation clicks', async () => {
    const context = await readyFlow();
    context.flow.acceptScannedCode(CODE);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = context.pairing.confirm.bind(context.pairing);
    context.pairing.confirm = async (...args) => {
      await gate;
      return original(...args);
    };

    const first = context.flow.confirm();
    const second = context.flow.confirm();
    expect((await second).status).toBe('confirming');
    release();
    const completed = await first;
    expect(completed.status).toBe('success');
    expect(context.pairing.calls).toBe(1);
  });
});
