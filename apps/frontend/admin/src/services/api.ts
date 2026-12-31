import { useCallback, useMemo } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiClient, useAuthenticatedSWR } from '@edge/api';
import { SWRConfiguration, SWRResponse } from 'swr';
import axios from 'axios';

let isBackendUnavailable = false;
let lastAlertTime = 0;
let lastForbiddenTime = 0;
const ALERT_COOLDOWN = 15000; // 15 seconds
const FORBIDDEN_COOLDOWN = 3000; // 3 seconds — allow per-page toasts but avoid spam

export function getIsBackendUnavailable(): boolean {
  return isBackendUnavailable;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null;
}

if (typeof window !== 'undefined') {
  // Request Interceptor to short-circuit requests if backend is offline
  apiClient.interceptors.request.use(
    (config) => {
      if (isBackendUnavailable && Date.now() - lastAlertTime < ALERT_COOLDOWN) {
        const cancelTokenSource = axios.CancelToken.source();
        config.cancelToken = cancelTokenSource.token;
        cancelTokenSource.cancel("Server is currently unavailable.");
      }
      return config;
    },
    (error) => Promise.reject(error)
  );

  // Response Interceptor to detect offline state, 403 forbidden, and trigger events
  apiClient.interceptors.response.use(
    (response) => {
      if (isBackendUnavailable) {
        isBackendUnavailable = false;
        window.dispatchEvent(new CustomEvent('backend-online'));
      }
      return response;
    },
    (error: unknown) => {
      if (axios.isAxiosError(error)) {
        // 403 Forbidden — dispatch event so the UI can notify the user
        if (error.response?.status === 403) {
          const now = Date.now();
          if (now - lastForbiddenTime > FORBIDDEN_COOLDOWN) {
            lastForbiddenTime = now;
            const url = error.config?.url ?? '';
            const method = error.config?.method ?? '';
            const rawData = error.response?.data;
            const data = isRecord(rawData) ? rawData : null;
            const detail = typeof data?.detail === 'string' ? data.detail : typeof data?.message === 'string' ? data.message : undefined;
            window.dispatchEvent(new CustomEvent('forbidden-access', { detail: { url, method, detail } }));
          }
        }

        const isRequestTimeout =
          error.code === 'ECONNABORTED' ||
          (typeof error.message === 'string' && error.message.toLowerCase().includes('timeout'));
        const isCanceled = axios.isCancel(error) || error.code === 'ERR_CANCELED';

        const isNetworkError =
          !isRequestTimeout &&
          !isCanceled &&
          (!error.response ||
            error.code === 'ERR_NETWORK' ||
            error.message?.toLowerCase().includes('network error') ||
            (error.response?.status !== undefined && [502, 503, 504].includes(error.response.status)));

        if (isNetworkError) {
          isBackendUnavailable = true;
          const now = Date.now();
          if (now - lastAlertTime > ALERT_COOLDOWN) {
            lastAlertTime = now;
            window.dispatchEvent(new CustomEvent('backend-offline'));
          }
        }
      }
      return Promise.reject(error);
    }
  );
}

export function useApi() {
  const { getToken } = useAuth();

  const getHeaders = useCallback(async () => {
    const token = await getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [getToken]);

  const get = useCallback(async <T>(url: string): Promise<T> => {
    const headers = await getHeaders();
    const response = await apiClient.get<T>(url, { headers });
    return response.data;
  }, [getHeaders]);

  const post = useCallback(async <T, D = unknown>(url: string, data: D): Promise<T> => {
    const headers = await getHeaders();
    const response = await apiClient.post<T>(url, data, { headers });
    return response.data;
  }, [getHeaders]);

  const put = useCallback(async <T, D = unknown>(url: string, data: D): Promise<T> => {
    const headers = await getHeaders();
    const response = await apiClient.put<T>(url, data, { headers });
    return response.data;
  }, [getHeaders]);

  const patch = useCallback(async <T, D = unknown>(url: string, data: D): Promise<T> => {
    const headers = await getHeaders();
    const response = await apiClient.patch<T>(url, data, { headers });
    return response.data;
  }, [getHeaders]);

  const del = useCallback(async <T>(url: string): Promise<T> => {
    const headers = await getHeaders();
    const response = await apiClient.delete<T>(url, { headers });
    return response.data;
  }, [getHeaders]);

  const useQuery = useCallback(function useQueryImpl<Data = unknown, Error = unknown>(
    key: string | null,
    config?: SWRConfiguration<Data, Error>
  ): SWRResponse<Data, Error> {
    const swr = useAuthenticatedSWR<Data, Error>(key, getToken, {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      revalidateIfStale: true,
      keepPreviousData: true,
      dedupingInterval: 2000,
      focusThrottleInterval: 5000,
      ...config,
    });

    if (config?.keepPreviousData === false && (swr.error || isBackendUnavailable)) {
      return {
        ...swr,
        data: undefined,
      };
    }

    return swr;
  }, [getToken]);

  return useMemo(
    () => ({ get, post, put, patch, del, useQuery }),
    [get, post, put, patch, del, useQuery]
  );
}
