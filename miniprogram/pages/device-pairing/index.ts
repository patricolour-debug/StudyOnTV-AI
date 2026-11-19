import { ApiClient, WxTransport } from '../../services/api-client';
import { AuthService } from '../../services/auth-service';
import { DevicePairingService } from '../../services/device-pairing-service';
import { FamilyService } from '../../services/family-service';
import { PairingFlow, type PairingState } from '../../services/pairing-flow';
import { getApiBaseUrl } from '../../config/environment';
import type { FamilySummary } from '../../types/family';
import { roleLabel } from '../../utils/permissions';
import { WxTokenStorage } from '../../utils/storage';

type FamilyView = FamilySummary & { roleLabel: string };

interface PageData {
  status: PairingState['status'];
  families: FamilyView[];
  selectedFamily: FamilyView | null;
  scanMatched: boolean;
  message: string;
  canRetry: boolean;
  deviceId: string;
  busy: boolean;
}

interface PageInstance {
  data: PageData;
  flow: PairingFlow | null;
  setData(data: Partial<PageData>): void;
  sync(): void;
  apply(state: PairingState): void;
}

function toFamilyView(family: FamilySummary): FamilyView {
  return { ...family, roleLabel: roleLabel(family.role) };
}

function wxLoginCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (result) => {
        if (result.code) resolve(result.code);
        else reject(new Error('微信登录失败'));
      },
      fail: () => reject(new Error('微信登录失败')),
    });
  });
}

Page({
  data: {
    status: 'loading',
    families: [],
    selectedFamily: null,
    scanMatched: false,
    message: '',
    canRetry: false,
    deviceId: '',
    busy: true,
  } as PageData,
  flow: null as PairingFlow | null,

  onLoad(this: PageInstance) {
    try {
      const api = new ApiClient(new WxTransport(getApiBaseUrl()));
      const auth = new AuthService(api, new WxTokenStorage(), wxLoginCode);
      this.flow = new PairingFlow(
        auth,
        new FamilyService(auth),
        new DevicePairingService(auth),
      );
      void this.flow.initialize().then((state) => this.apply(state));
    } catch (error) {
      this.setData({
        status: 'error',
        busy: false,
        message: error instanceof Error ? error.message : '小程序配置错误',
        canRetry: false,
      });
    }
  },

  apply(this: PageInstance, state: PairingState) {
    this.setData({
      status: state.status,
      families: state.families.map(toFamilyView),
      selectedFamily: state.selectedFamily ? toFamilyView(state.selectedFamily) : null,
      scanMatched: state.scanMatched,
      message: state.message,
      canRetry: state.canRetry,
      deviceId: state.deviceId,
      busy:
        state.status === 'loading' ||
        state.status === 'loadingFamilies' ||
        state.status === 'confirming',
    });
  },

  async onLogin(this: PageInstance) {
    if (!this.flow || this.data.busy) return;
    this.apply(await this.flow.login());
  },

  async onReload(this: PageInstance) {
    if (!this.flow || this.data.busy) return;
    this.apply(await this.flow.loadFamilies());
  },

  onSelectFamily(this: PageInstance, event: { currentTarget: { dataset: { id?: string } } }) {
    const id = event.currentTarget.dataset.id;
    if (!this.flow || !id) return;
    this.apply(this.flow.selectFamily(id));
  },

  onSwitchFamily(this: PageInstance) {
    if (!this.flow) return;
    this.apply(this.flow.switchFamily());
  },

  onScan(this: PageInstance) {
    if (!this.flow || this.data.busy || !this.data.selectedFamily) return;
    wx.scanCode({
      onlyFromCamera: true,
      scanType: ['qrCode'],
      success: (result) => {
        if (!this.flow) return;
        // The scanned value is the raw pairing code; never log it.
        this.apply(this.flow.acceptScannedCode(result.result));
      },
      fail: (error) => {
        const message = error.errMsg ?? '';
        if (!message.includes('cancel')) {
          this.setData({ status: 'error', message: '扫码失败，请重试。', canRetry: true });
        }
      },
    });
  },

  async onConfirm(this: PageInstance) {
    if (!this.flow || this.data.status !== 'confirm') return;
    this.apply(await this.flow.confirm());
  },

  onCancel(this: PageInstance) {
    if (!this.flow) return;
    this.apply(this.flow.cancelScan());
  },

  onReset(this: PageInstance) {
    if (!this.flow) return;
    this.apply(this.flow.resetAfterSuccess());
  },

  async onRetry(this: PageInstance) {
    if (!this.flow || this.data.busy) return;
    this.apply(await this.flow.loadFamilies());
  },
});
