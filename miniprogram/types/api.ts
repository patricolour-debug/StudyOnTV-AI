export interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id?: string;
}

export interface ApiErrorPayload {
  code?: number;
  message?: string;
}
