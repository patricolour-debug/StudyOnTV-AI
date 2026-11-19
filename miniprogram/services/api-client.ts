import type { ApiEnvelope } from '../types/api';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

export interface HttpRequestOptions {
  path: string;
  method?: HttpMethod;
  data?: unknown;
  headers?: Record<string, string>;
  authToken?: string;
}

export interface HttpResponse<T = unknown> {
  statusCode: number;
  data: T;
}

export interface HttpTransport {
  send<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>>;
}

export class NetworkError extends Error {
  constructor(message = '网络连接失败') {
    super(message);
    this.name = 'NetworkError';
  }
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: number;

  constructor(statusCode: number, code: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class WxTransport implements HttpTransport {
  constructor(private readonly baseUrl: string) {}

  send<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
    return new Promise((resolve, reject) => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      };
      if (options.authToken) {
        headers.Authorization = `Bearer ${options.authToken}`;
      }
      wx.request<T>({
        url: `${this.baseUrl}${options.path}`,
        method: options.method ?? 'GET',
        data: options.data,
        header: headers,
        timeout: 15_000,
        success: (result) => {
          resolve({ statusCode: result.statusCode, data: result.data });
        },
        fail: () => {
          reject(new NetworkError());
        },
      });
    });
  }
}

export class ApiClient {
  constructor(private readonly transport: HttpTransport) {}

  async request<T>(options: HttpRequestOptions): Promise<T> {
    const response = await this.transport.send<ApiEnvelope<T>>(options);
    const envelope = response.data;
    const code = envelope && typeof envelope.code === 'number' ? envelope.code : -1;
    const message =
      envelope && typeof envelope.message === 'string'
        ? envelope.message
        : '服务暂时不可用';

    if (response.statusCode < 200 || response.statusCode >= 300 || code !== 0) {
      throw new ApiError(response.statusCode, code, message);
    }
    if (!envelope || envelope.data === undefined || envelope.data === null) {
      throw new ApiError(response.statusCode, code, '服务返回数据不完整');
    }
    return envelope.data;
  }
}
