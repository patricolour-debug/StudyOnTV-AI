import type { ApiEnvelope } from '../types/api';
import {
  ApiClient,
  NetworkError,
  type HttpRequestOptions,
  type HttpResponse,
  type HttpTransport,
} from '../services/api-client';
import type { CurrentFamiliesData, FamilySummary } from '../types/family';
import type { ConfirmPairingData } from '../types/device';
import type { AuthPort, FamilyPort, PairingPort } from '../services/pairing-flow';

export function envelope<T>(data: T): ApiEnvelope<T> {
  return { code: 0, message: 'success', data };
}

export function errorEnvelope(_status: number, code: number, message: string): ApiEnvelope<null> {
  return { code, message, data: null };
}

export class FakeTransport implements HttpTransport {
  readonly calls: HttpRequestOptions[] = [];
  handler: (options: HttpRequestOptions) => Promise<HttpResponse<unknown>>;

  constructor(handler: (options: HttpRequestOptions) => Promise<HttpResponse<unknown>>) {
    this.handler = handler;
  }

  send<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
    this.calls.push(options);
    return this.handler(options) as Promise<HttpResponse<T>>;
  }
}

export function apiWith(handler: (options: HttpRequestOptions) => Promise<HttpResponse<unknown>>): {
  api: ApiClient;
  transport: FakeTransport;
} {
  const transport = new FakeTransport(handler);
  return { api: new ApiClient(transport), transport };
}

export function jsonResponse<T>(statusCode: number, data: ApiEnvelope<T>): HttpResponse<ApiEnvelope<T>> {
  return { statusCode, data };
}

export const OWNER_FAMILY: FamilySummary = {
  id: 'family-owner',
  name: '测试家庭',
  role: 'owner',
  joined_at: '2026-11-19T00:00:00.000Z',
};

export const PARENT_FAMILY: FamilySummary = {
  id: 'family-parent',
  name: '家长家庭',
  role: 'parent',
  joined_at: '2026-11-19T00:00:00.000Z',
};

export const VIEWER_FAMILY: FamilySummary = {
  id: 'family-viewer',
  name: '查看家庭',
  role: 'viewer',
  joined_at: '2026-11-19T00:00:00.000Z',
};

export class FakeAuth implements AuthPort {
  authenticated: boolean;
  loginCalls = 0;
  loginError: Error | null = null;

  constructor(authenticated = true) {
    this.authenticated = authenticated;
  }

  async login(): Promise<void> {
    this.loginCalls += 1;
    if (this.loginError) throw this.loginError;
    this.authenticated = true;
  }

  isAuthenticated(): boolean {
    return this.authenticated;
  }
}

export class FakeFamilies implements FamilyPort {
  families: FamilySummary[] = [];
  error: Error | null = null;
  calls = 0;

  async getCurrentFamilies(): Promise<CurrentFamiliesData> {
    this.calls += 1;
    if (this.error) throw this.error;
    return { families: this.families, selected_family: null };
  }
}

export class FakePairing implements PairingPort {
  calls = 0;
  error: Error | null = null;
  result: ConfirmPairingData = {
    device_id: 'device-1',
    status: 'confirmed',
    expires_at: '2026-11-19T01:00:00.000Z',
  };

  async confirm(_familyId: string, _pairingCode: string): Promise<ConfirmPairingData> {
    this.calls += 1;
    if (this.error) throw this.error;
    return this.result;
  }
}

export function networkFailure(): Promise<HttpResponse<unknown>> {
  return Promise.reject(new NetworkError());
}
