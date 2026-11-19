/**
 * Minimal local typings for the WeChat APIs used by this page. Keeping this
 * small avoids shipping an unnecessary runtime dependency; replace with
 * miniprogram-api-typings if the project later adopts it.
 */
interface WxLoginResult {
  code?: string;
  errMsg?: string;
}

interface WxScanResult {
  result: string;
  scanType?: string;
  errMsg?: string;
}

interface WxRequestResult<T = unknown> {
  statusCode: number;
  data: T;
  header?: Record<string, string>;
}

interface WxRequestOptions<T = unknown> {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  data?: unknown;
  header?: Record<string, string>;
  timeout?: number;
  success?: (result: WxRequestResult<T>) => void;
  fail?: (error: { errMsg?: string }) => void;
}

interface WxSetStorageOptions {
  key: string;
  data: unknown;
  success?: () => void;
  fail?: (error: { errMsg?: string }) => void;
}

interface WxGetStorageOptions {
  key: string;
  success?: (result: { data: unknown }) => void;
  fail?: (error: { errMsg?: string }) => void;
}

interface WxRemoveStorageOptions {
  key: string;
  success?: () => void;
  fail?: (error: { errMsg?: string }) => void;
}

interface WxScanCodeOptions {
  onlyFromCamera?: boolean;
  scanType?: string[];
  success?: (result: WxScanResult) => void;
  fail?: (error: { errMsg?: string }) => void;
}

interface WxAccountInfo {
  miniProgram: {
    envVersion: 'develop' | 'trial' | 'release';
    appId?: string;
  };
}

interface WxApi {
  login(options: {
    success?: (result: WxLoginResult) => void;
    fail?: (error: { errMsg?: string }) => void;
  }): void;
  request<T = unknown>(options: WxRequestOptions<T>): void;
  scanCode(options: WxScanCodeOptions): void;
  setStorageSync(key: string, data: unknown): void;
  getStorageSync(key: string): unknown;
  removeStorageSync(key: string): void;
  getStorage(options: WxGetStorageOptions): void;
  setStorage(options: WxSetStorageOptions): void;
  removeStorage(options: WxRemoveStorageOptions): void;
  getAccountInfoSync(): WxAccountInfo;
  showToast(options: {
    title: string;
    icon?: 'none' | 'success' | 'error' | 'loading';
    duration?: number;
  }): void;
  setNavigationBarTitle(options: { title: string }): void;
}

declare const wx: WxApi;
declare function App(options: Record<string, unknown>): void;
declare function Page(options: Record<string, unknown>): void;
