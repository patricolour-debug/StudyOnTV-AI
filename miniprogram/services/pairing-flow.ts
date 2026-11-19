import { ApiError, NetworkError } from './api-client';
import { AuthenticationRequiredError } from './auth-service';
import type { ConfirmPairingData } from '../types/device';
import type { CurrentFamiliesData, FamilySummary } from '../types/family';
import { canManageDevices } from '../utils/permissions';
import { isValidPairingCode } from '../utils/validation';

export type PairingStatus =
  | 'loading'
  | 'unauthenticated'
  | 'loadingFamilies'
  | 'noFamilies'
  | 'ready'
  | 'confirm'
  | 'confirming'
  | 'success'
  | 'error';

export interface PairingState {
  status: PairingStatus;
  families: FamilySummary[];
  selectedFamily: FamilySummary | null;
  scanMatched: boolean;
  message: string;
  canRetry: boolean;
  deviceId: string;
}

export interface AuthPort {
  login(): Promise<void>;
  isAuthenticated(): boolean;
}

export interface FamilyPort {
  getCurrentFamilies(): Promise<CurrentFamiliesData>;
}

export interface PairingPort {
  confirm(familyId: string, pairingCode: string): Promise<ConfirmPairingData>;
}

const initialState = (): PairingState => ({
  status: 'loading',
  families: [],
  selectedFamily: null,
  scanMatched: false,
  message: '',
  canRetry: false,
  deviceId: '',
});

export class PairingFlow {
  private state: PairingState = initialState();
  private pairingCode: string | null = null;

  constructor(
    private readonly auth: AuthPort,
    private readonly families: FamilyPort,
    private readonly pairing: PairingPort,
  ) {}

  getState(): PairingState {
    return {
      ...this.state,
      families: [...this.state.families],
    };
  }

  async initialize(): Promise<PairingState> {
    if (!this.auth.isAuthenticated()) {
      return this.set({ status: 'unauthenticated', message: '' });
    }
    return this.loadFamilies();
  }

  async login(): Promise<PairingState> {
    this.setState({ status: 'loading', message: '' });
    try {
      await this.auth.login();
    } catch (_error) {
      // wx.login / backend login failure is an authentication failure, not a
      // family-list failure. Keep the login button available for a direct
      // retry and do not call the family endpoint.
      this.pairingCode = null;
      return this.set({
        status: 'unauthenticated',
        families: [],
        selectedFamily: null,
        scanMatched: false,
        message: '微信登录失败，请重新点击微信登录。',
        canRetry: false,
        deviceId: '',
      });
    }
    return this.loadFamilies();
  }

  async loadFamilies(): Promise<PairingState> {
    this.setState({ status: 'loadingFamilies', message: '', canRetry: false });
    try {
      const data = await this.families.getCurrentFamilies();
      const families = Array.isArray(data.families) ? data.families : [];
      if (families.length === 0) {
        return this.set({
          status: 'noFamilies',
          families: [],
          selectedFamily: null,
          message: '当前账号尚未加入家庭，请先完成家庭创建或加入。',
        });
      }
      return this.set({
        status: 'ready',
        families,
        selectedFamily: null,
        message: '',
      });
    } catch (error) {
      return this.handleError(error, '家庭列表加载失败，请稍后重试');
    }
  }

  selectFamily(familyId: string): PairingState {
    const family = this.state.families.find((item) => item.id === familyId);
    if (!family) {
      return this.set({ status: 'error', message: '家庭不存在，请刷新后重试', canRetry: true });
    }
    if (!canManageDevices(family.role)) {
      return this.set({
        status: 'ready',
        selectedFamily: null,
        message: '当前账号是查看者，不能确认设备配对。',
      });
    }
    return this.set({
      status: 'ready',
      selectedFamily: family,
      scanMatched: false,
      message: '',
      canRetry: false,
    });
  }

  switchFamily(): PairingState {
    this.pairingCode = null;
    return this.set({
      status: 'ready',
      selectedFamily: null,
      scanMatched: false,
      message: '',
      canRetry: false,
    });
  }

  /** Called after wx.scanCode succeeds. Never submits by itself. */
  acceptScannedCode(raw: unknown): PairingState {
    if (!isValidPairingCode(raw)) {
      this.pairingCode = null;
      return this.set({
        status: 'error',
        message: '二维码内容无效，请扫描 Android 设备上的配对二维码。',
        scanMatched: false,
        canRetry: false,
      });
    }
    if (!this.state.selectedFamily) {
      this.pairingCode = null;
      return this.set({
        status: 'error',
        message: '请先选择家庭。',
        scanMatched: false,
        canRetry: false,
      });
    }
    if (!canManageDevices(this.state.selectedFamily.role)) {
      this.pairingCode = null;
      return this.set({
        status: 'error',
        message: '当前账号没有设备管理权限。',
        scanMatched: false,
        canRetry: false,
      });
    }
    this.pairingCode = raw;
    return this.set({
      status: 'confirm',
      scanMatched: true,
      message: '',
      canRetry: false,
    });
  }

  async confirm(): Promise<PairingState> {
    if (this.state.status === 'confirming') return this.getState();
    if (this.state.status === 'success') return this.getState();
    if (!this.state.selectedFamily || !this.pairingCode) {
      return this.set({
        status: 'error',
        message: '配对信息已失效，请重新扫码。',
        canRetry: false,
      });
    }
    const family = this.state.selectedFamily;
    const code = this.pairingCode;
    this.setState({ status: 'confirming', message: '', canRetry: false });
    try {
      const result = await this.pairing.confirm(family.id, code);
      this.pairingCode = null;
      return this.set({
        status: 'success',
        scanMatched: true,
        message: '设备配对确认成功，请返回 Android 设备完成安全凭证交换。',
        deviceId: result.device_id,
        canRetry: false,
      });
    } catch (error) {
      this.pairingCode = null;
      return this.handleError(error, '配对确认失败，请稍后重试');
    }
  }

  cancelScan(): PairingState {
    this.pairingCode = null;
    return this.set({
      status: this.state.selectedFamily ? 'ready' : 'ready',
      scanMatched: false,
      message: '',
      canRetry: false,
    });
  }

  resetAfterSuccess(): PairingState {
    this.pairingCode = null;
    return this.set({
      status: 'ready',
      scanMatched: false,
      message: '',
      deviceId: '',
      canRetry: false,
    });
  }

  private handleError(error: unknown, fallback: string): PairingState {
    this.pairingCode = null;
    if (error instanceof AuthenticationRequiredError) {
      return this.set({
        status: 'unauthenticated',
        message: error.message,
        scanMatched: false,
        canRetry: false,
      });
    }
    if (error instanceof NetworkError) {
      return this.set({
        status: 'error',
        message: '网络连接失败，请稍后重试。',
        canRetry: true,
      });
    }
    if (error instanceof ApiError) {
      return this.set({
        status: error.statusCode === 401 ? 'unauthenticated' : 'error',
        message: mapApiMessage(error),
        canRetry: error.statusCode !== 401 && error.statusCode !== 403,
      });
    }
    return this.set({ status: 'error', message: fallback, canRetry: true });
  }

  private set(patch: Partial<PairingState>): PairingState {
    this.state = { ...this.state, ...patch };
    return this.getState();
  }

  private setState(patch: Partial<PairingState>): void {
    this.state = { ...this.state, ...patch };
  }
}

function mapApiMessage(error: ApiError): string {
  switch (error.statusCode) {
    case 400:
      return '配对码无效或已过期，请重新生成二维码。';
    case 401:
      return '登录状态已失效，请重新登录。';
    case 403:
      return '当前账号没有权限确认该家庭设备。';
    case 404:
      return '家庭或设备不存在，请刷新后重试。';
    case 429:
      return '请求过于频繁，请稍后再试。';
    case 500:
    case 502:
    case 503:
      return '服务暂时不可用，请稍后重试。';
    default:
      return '配对确认失败，请稍后重试。';
  }
}
