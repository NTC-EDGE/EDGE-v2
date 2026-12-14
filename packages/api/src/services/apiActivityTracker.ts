import { useSyncExternalStore } from 'react';
import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

export interface ApiActivitySnapshot {
  activeRequests: number;
  activeMutations: number;
  activeForegroundGets: number;
  manualBusyCount: number;
  manualMessage: string | null;
  isBusy: boolean;
}

type TrackedKind = 'mutation' | 'foreground_get' | 'silent';

const trackedConfigs = new WeakMap<object, TrackedKind>();
const activeConfigSet = new WeakSet<object>();

let activeMutations = 0;
let activeForegroundGets = 0;
let manualBusyCount = 0;
let manualMessage: string | null = null;

let cachedSnapshot: ApiActivitySnapshot = {
  activeRequests: 0,
  activeMutations: 0,
  activeForegroundGets: 0,
  manualBusyCount: 0,
  manualMessage: null,
  isBusy: false,
};

const listeners = new Set<() => void>();

function recomputeAndNotify(): void {
  const activeRequests = activeMutations + activeForegroundGets + manualBusyCount;
  cachedSnapshot = {
    activeRequests,
    activeMutations,
    activeForegroundGets,
    manualBusyCount,
    manualMessage,
    isBusy: activeRequests > 0,
  };
  listeners.forEach((listener) => {
    listener();
  });
}

const SILENT_GET_URL_FRAGMENTS: readonly string[] = [
  '/health',
  '/api/v2/system-config/public',
  '/api/v2/notifications/unread-count',
  '/api/v2/notifications?',
  '/api/v2/announcements/feed',
  '/api/v2/chat/conversations',
];

function isSearchTypingGet(url: string, params: unknown): boolean {
  const lowerUrl = url.toLowerCase();
  if (
    lowerUrl.includes('search=') ||
    lowerUrl.includes('searchterm=') ||
    lowerUrl.includes('query=')
  ) {
    return true;
  }
  if (typeof params === 'object' && params !== null) {
    const entries = Object.entries(params);
    for (const [key, val] of entries) {
      const lowerKey = key.toLowerCase();
      if (
        (lowerKey === 'search' || lowerKey === 'searchterm' || lowerKey === 'q') &&
        typeof val === 'string' &&
        val.trim().length > 0
      ) {
        return true;
      }
    }
  }
  return false;
}

function classifyRequest(config: InternalAxiosRequestConfig): TrackedKind {
  const method = (config.method ?? 'get').toLowerCase();
  if (method === 'post' || method === 'put' || method === 'patch' || method === 'delete') {
    return 'mutation';
  }
  const url = typeof config.url === 'string' ? config.url : '';
  const lowerUrl = url.toLowerCase();
  for (const fragment of SILENT_GET_URL_FRAGMENTS) {
    if (lowerUrl.includes(fragment)) {
      return 'silent';
    }
  }
  if (isSearchTypingGet(url, config.params)) {
    return 'silent';
  }
  return 'foreground_get';
}

function markRequestStarted(config: InternalAxiosRequestConfig): void {
  if (activeConfigSet.has(config)) {
    return;
  }
  const kind = classifyRequest(config);
  trackedConfigs.set(config, kind);
  if (kind === 'silent') {
    return;
  }
  activeConfigSet.add(config);
  if (kind === 'mutation') {
    activeMutations += 1;
  } else {
    activeForegroundGets += 1;
  }
  recomputeAndNotify();
}

function markRequestFinished(config: unknown): void {
  if (typeof config !== 'object' || config === null) {
    return;
  }
  if (!activeConfigSet.has(config)) {
    return;
  }
  activeConfigSet.delete(config);
  const kind = trackedConfigs.get(config);
  if (kind === 'mutation') {
    activeMutations = Math.max(0, activeMutations - 1);
  } else if (kind === 'foreground_get') {
    activeForegroundGets = Math.max(0, activeForegroundGets - 1);
  }
  recomputeAndNotify();
}

function extractConfigFromError(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  if ('config' in error) {
    return error.config;
  }
  return null;
}

const attachedInstances = new WeakSet<AxiosInstance>();

/**
 * Attaches request/response interceptors to track in-flight foreground API activity
 * with WeakSet idempotency so 401 token retries and cancellations never leak counts.
 */
export function attachApiActivityInterceptor(axiosInstance: AxiosInstance): void {
  if (attachedInstances.has(axiosInstance)) {
    return;
  }
  attachedInstances.add(axiosInstance);

  axiosInstance.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
      markRequestStarted(config);
      return config;
    },
    (error: unknown) => {
      markRequestFinished(extractConfigFromError(error));
      return Promise.reject(error);
    }
  );

  axiosInstance.interceptors.response.use(
    (response) => {
      markRequestFinished(response.config);
      return response;
    },
    (error: unknown) => {
      markRequestFinished(extractConfigFromError(error));
      return Promise.reject(error);
    }
  );
}

export function beginManualActivity(message?: string): () => void {
  let ended = false;
  manualBusyCount += 1;
  if (typeof message === 'string' && message.trim().length > 0) {
    manualMessage = message.trim();
  }
  recomputeAndNotify();

  return () => {
    if (ended) return;
    ended = true;
    manualBusyCount = Math.max(0, manualBusyCount - 1);
    if (manualBusyCount === 0) {
      manualMessage = null;
    }
    recomputeAndNotify();
  };
}

export function resetApiActivityForTests(): void {
  activeMutations = 0;
  activeForegroundGets = 0;
  manualBusyCount = 0;
  manualMessage = null;
  recomputeAndNotify();
}

export function getApiActivitySnapshot(): ApiActivitySnapshot {
  return cachedSnapshot;
}

export function subscribeApiActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useApiActivity(): ApiActivitySnapshot {
  return useSyncExternalStore(
    subscribeApiActivity,
    getApiActivitySnapshot,
    getApiActivitySnapshot
  );
}

/**
 * Matches an SWR cache key against one or more URL prefixes.
 * Handles plain string keys, raw tuple/array keys, and SWR v2 serialized array keys (`@"prefix",...`).
 */
export function matchesSwrKeyPrefix(key: unknown, prefixes: readonly string[]): boolean {
  if (typeof key === 'string') {
    for (const prefix of prefixes) {
      if (key.startsWith(prefix) || key.startsWith(`@"${prefix}`)) {
        return true;
      }
    }
    return false;
  }
  if (Array.isArray(key) && key.length > 0 && typeof key[0] === 'string') {
    const first = key[0];
    for (const prefix of prefixes) {
      if (first.startsWith(prefix)) {
        return true;
      }
    }
    return false;
  }
  return false;
}

export type RealtimeDomainEvent =
  | 'applications'
  | 'receipts'
  | 'chat'
  | 'meetings'
  | 'announcements';

const domainEventListeners = new Map<RealtimeDomainEvent, Set<() => void>>();

export function emitRealtimeDomainEvent(domain: RealtimeDomainEvent): void {
  const bucket = domainEventListeners.get(domain);
  if (bucket === undefined) return;
  bucket.forEach((listener) => {
    try {
      listener();
    } catch {
      // Isolate individual listener errors
    }
  });
}

export function subscribeRealtimeDomainEvent(
  domain: RealtimeDomainEvent,
  listener: () => void
): () => void {
  let bucket = domainEventListeners.get(domain);
  if (bucket === undefined) {
    bucket = new Set<() => void>();
    domainEventListeners.set(domain, bucket);
  }
  bucket.add(listener);
  return () => {
    bucket?.delete(listener);
  };
}
