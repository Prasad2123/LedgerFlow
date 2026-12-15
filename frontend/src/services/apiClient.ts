import type { ApiResponse } from '../types/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: Record<string, string[]>;
  public readonly isNetworkError: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
    isNetworkError = false,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
    this.requestId = requestId;
  }
}

let activeOrganizationId: string | null = null;

export function setApiOrganizationId(orgId: string | null): void {
  activeOrganizationId = orgId;
}

export function getApiBaseUrl(): string {
  return API_BASE;
}

async function request<T>(
  path: string,
  options: RequestInit & { skipErrorRedirect?: boolean } = {},
): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiClientError(0, 'OFFLINE', 'You appear to be offline', undefined, true);
  }

  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (activeOrganizationId && !headers.has('X-Organization-Id')) {
    headers.set('X-Organization-Id', activeOrganizationId);
  }
  if (activeOrganizationId && !headers.has('X-Business-Id')) {
    headers.set('X-Business-Id', activeOrganizationId);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to reach server. Please check your connection.',
      undefined,
      true,
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new ApiClientError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
    }
    return (await res.text()) as unknown as T;
  }

  const json = (await res.json()) as ApiResponse<T> & {
    error?: { requestId?: string };
  };
  if (!res.ok || !json.success) {
    throw new ApiClientError(
      res.status,
      json.error?.code || 'API_ERROR',
      json.error?.message || `Request failed (${res.status})`,
      json.error?.details,
      false,
      json.error?.requestId,
    );
  }

  return json.data;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestInit) => request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestInit) =>
    request<T>(path, {
      ...options,
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(path: string, body?: unknown, options?: RequestInit) =>
    request<T>(path, {
      ...options,
      method: 'PUT',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(path: string, body?: unknown, options?: RequestInit) =>
    request<T>(path, {
      ...options,
      method: 'PATCH',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(path: string, options?: RequestInit) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};
