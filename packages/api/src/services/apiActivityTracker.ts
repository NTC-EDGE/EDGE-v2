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

const BLOCKING_HEADER_NAME = 'X-EDGE-Blocking';
const SILENT_HEADER_NAME = 'X-EDGE-Silent';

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

/**
 * Passive background mutations that should never pop up a full-screen blocking modal
 * (e.g. marking notifications/chats read, message reactions, background session checks).
 */
const SILENT_MUTATION_PATTERNS: readonly RegExp[] = [
  /\/api\/v2\/notifications\/[^/]+\/read(\?|$)/i,
  /\/api\/v2\/notifications\/read-all(\?|$)/i,
  /\/api\/v2\/chat\/conversations\/[^/]+\/(read|unread)(\?|$)/i,
  /\/api\/v2\/chat\/conversations\/[^/]+\/messages\/[^/]+\/reactions(\?|$)/i,
  /\/api\/v2\/auth\/verify-staff-session(\?|$)/i,
  /\/api\/v2\/auth\/human-challenge(\/verify)?(\?|$)/i,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTruthyHeaderFlag(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  }
  return false;
}

/**
 * Reads an internal control header from Axios config headers (supporting both AxiosHeaders
 * and plain record objects) and deletes it immediately so it is never sent over the wire.
 */
function consumeBooleanHeader(headers: unknown, headerName: string): boolean {
  if (!isRecord(headers)) {
    return false;
  }

  const getFn = Reflect.get(headers, 'get');
  const deleteFn = Reflect.get(headers, 'delete');
  if (typeof getFn === 'function' && typeof deleteFn === 'function') {
    const val: unknown = Reflect.apply(getFn, headers, [headerName]);
    if (val !== undefined && val !== null) {
      Reflect.apply(deleteFn, headers, [headerName]);
      return isTruthyHeaderFlag(val);
    }
    return false;
  }

  const targetLower = headerName.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === targetLower) {
      const val = headers[key];
      delete headers[key];
      return isTruthyHeaderFlag(val);
    }
  }

  return false;
}

function isSilentBackgroundMutation(url: string): boolean {
  for (const pattern of SILENT_MUTATION_PATTERNS) {
    if (pattern.test(url)) {
      return true;
    }
  }
  return false;
}

function classifyRequest(config: InternalAxiosRequestConfig): TrackedKind {
  const isExplicitSilent = consumeBooleanHeader(config.headers, SILENT_HEADER_NAME);
  const isExplicitBlocking = consumeBooleanHeader(config.headers, BLOCKING_HEADER_NAME);

  if (isExplicitSilent) {
    return 'silent';
  }

  const method = (config.method ?? 'get').toLowerCase();
  const url = typeof config.url === 'string' ? config.url : '';

  if (method === 'post' || method === 'put' || method === 'patch' || method === 'delete') {
    if (!isExplicitBlocking && isSilentBackgroundMutation(url)) {
      return 'silent';
    }
    return 'mutation';
  }

  // Read-only GET requests are non-blocking by default so background SWR refreshes,
  // SignalR updates, and secondary panels never lock the user out of already-rendered UI.
  if (isExplicitBlocking) {
    return 'foreground_get';
  }

  return 'silent';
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
