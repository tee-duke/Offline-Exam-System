import axios from 'axios';
import { queryClient } from './queryClient';
import { useAuth } from '../stores/auth';
import { ApiError } from './api-error';
import type {
  ApiErrorDetails,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  PaginatedData,
} from './api-types';

export { ApiError } from './api-error';
export type {
  ApiErrorDetails,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  PaginatedData,
  PaginationMetadata,
} from './api-types';

type LegacyErrorData = {
  message?: string;
  code?: string;
  errors?: ApiErrorDetails;
  requestId?: string | null;
};

function toApiError(error: unknown): ApiError {
  if (!axios.isAxiosError(error)) {
    return new ApiError('Unexpected application error.', 'UNKNOWN');
  }

  if (!error.response) {
    return new ApiError('Cannot reach the local exam server.', 'SERVER_UNAVAILABLE');
  }

  const status = error.response.status;
  const payload = (error.response.data as Partial<ApiErrorEnvelope> & { data?: LegacyErrorData } | undefined) ?? {};
  const message = payload.message ?? payload.data?.message;
  const code = payload.code ?? payload.data?.code;
  const errors = payload.errors ?? payload.data?.errors;
  const requestId = payload.requestId ?? payload.data?.requestId;

  if (status === 401) {
    return new ApiError(message ?? 'Your session is invalid or expired.', 'AUTH', status, code, errors, requestId);
  }
  if (status === 403) {
    return new ApiError(message ?? 'You are not allowed to perform this action.', 'FORBIDDEN', status, code, errors, requestId);
  }
  if (status === 429) {
    return new ApiError(message ?? 'Too many requests. Please try again shortly.', 'RATE_LIMIT', status, code, errors, requestId);
  }
  if (status >= 400 && status < 500) {
    return new ApiError(message ?? 'Please check the submitted data and try again.', 'VALIDATION', status, code, errors, requestId);
  }

  return new ApiError(message ?? 'Cannot reach the local exam server.', 'SERVER_UNAVAILABLE', status, code, errors, requestId);
}

const configuredDevelopmentBase = import.meta.env.VITE_API_URL?.trim();
export const apiBaseUrl = (
  import.meta.env.PROD ? '/api/v1' : configuredDevelopmentBase || '/api/v1'
).replace(/\/+$/, '');

const client = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  timeout: 10000,
});

client.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.data instanceof Blob &&
      error.response.data.type.includes('json')
    ) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        // Fall through to the standard safe error when the blob is not JSON.
      }
    }
    const normalized = toApiError(error);
    if (normalized.kind === 'AUTH' && normalized.code !== 'INVALID_CREDENTIALS') {
      useAuth.getState().set(null);
      useAuth.getState().setLoading(false);
      queryClient.clear();
    }
    return Promise.reject(normalized);
  },
);

export const api = {
  async get<T>(url: string) {
    return (await client.get<ApiSuccessEnvelope<T>>(url)).data.data;
  },
  async getPage<T>(url: string): Promise<PaginatedData<T>> {
    const response = await client.get<ApiSuccessEnvelope<T[]>>(url);
    const numberHeader = (name: string) => Number(response.headers[name]);
    return {
      items: response.data.data,
      pagination: {
        page: numberHeader('x-page'),
        pageSize: numberHeader('x-page-size'),
        total: numberHeader('x-total-count'),
        totalPages: numberHeader('x-total-pages'),
      },
    };
  },
  async post<T, B = unknown>(url: string, body?: B) {
    return (await client.post<ApiSuccessEnvelope<T>>(url, body)).data.data;
  },
  async put<T, B = unknown>(url: string, body: B) {
    return (await client.put<ApiSuccessEnvelope<T>>(url, body)).data.data;
  },
  async patch<T, B = unknown>(url: string, body: B) {
    return (await client.patch<ApiSuccessEnvelope<T>>(url, body)).data.data;
  },
  async remove<T>(url: string) {
    return (await client.delete<ApiSuccessEnvelope<T>>(url)).data.data;
  },
  async download(url: string) {
    return this.downloadResponse(url).then((response) => response.blob);
  },
  async downloadResponse(
    url: string,
    onProgress?: (loaded: number, total?: number) => void,
  ) {
    const response = await client.get<Blob>(url, {
      responseType: 'blob',
      onDownloadProgress: (progress) =>
        onProgress?.(progress.loaded, progress.total),
    });
    return {
      blob: response.data,
      contentDisposition:
        typeof response.headers['content-disposition'] === 'string'
          ? response.headers['content-disposition']
          : undefined,
    };
  },
};
