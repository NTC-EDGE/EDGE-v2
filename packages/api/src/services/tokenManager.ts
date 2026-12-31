import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

export interface TokenProviderOptions {
  skipCache?: boolean;
}

export type TokenProvider = (options?: TokenProviderOptions) => Promise<string | null>;

let activeTokenProvider: TokenProvider | null = null;
let staticToken: string | null = null;
let activeTenantId: string | null = null;
let refreshInFlightPromise: Promise<string | null> | null = null;
let tokenFetchInFlightPromise: Promise<string | null> | null = null;
let lastUnauthorizedNotifyAt = 0;

const UNAUTHORIZED_NOTIFY_COOLDOWN_MS = 2000;
const PUBLIC_AUTH_EXEMPT_PATH_PREFIXES = [
  '/api/v2/system-config/public',
  '/api/v2/auth/human-challenge',
];

const unauthorizedListeners = new Set<() => void>();
const retriedUnauthorizedConfigs = new WeakSet<object>();

function isPublicAuthExemptUrl(url: string | undefined): boolean {
  if (typeof url !== 'string' || url.trim().length === 0) {
    return false;
  }
  const normalized = url.trim().toLowerCase();
  return PUBLIC_AUTH_EXEMPT_PATH_PREFIXES.some((prefix) => normalized.includes(prefix));
}

/**
 * Registers Clerk's getToken callback.
 * Clerk's SDK automatically manages token lifecycle, caching, and background token refreshes.
 */
export function setTokenProvider(provider: TokenProvider | null): void {
  activeTokenProvider = provider;
  if (provider !== null) {
    // Clear any legacy static token so expired initial JWTs can never poison refresh retries
    staticToken = null;
  }
}

/**
 * Returns true when a dynamic auth token provider (e.g., Clerk getToken) is registered.
 */
export function hasActiveTokenProvider(): boolean {
  return activeTokenProvider !== null;
}

/**
 * Sets or clears a static bearer token as a fallback (only used when no dynamic provider is set).
 */
export function setAuthToken(token: string | null): void {
  staticToken = token;
}

/**
 * Sets the active regional tenant ID for outgoing HTTP headers.
 */
export function setTenantId(tenantId: string | null): void {
  activeTenantId = tenantId;
}

/**
 * Gets the current active regional tenant ID.
 */
export function getTenantId(): string | null {
  return activeTenantId;
}

/**
 * Clears all in-memory token provider, static token, refresh locks, and tenant state on sign-out.
 */
export function clearTokenState(): void {
  activeTokenProvider = null;
  staticToken = null;
  activeTenantId = null;
  refreshInFlightPromise = null;
  lastUnauthorizedNotifyAt = 0;
}

/**
 * Subscribes to terminal 401 Unauthorized responses (after fresh-token retry fails or when no token exists).
 */
export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  const now = Date.now();
  if (now - lastUnauthorizedNotifyAt < UNAUTHORIZED_NOTIFY_COOLDOWN_MS) {
    return;
  }
  lastUnauthorizedNotifyAt = now;

  unauthorizedListeners.forEach((listener) => {
    try {
      listener();
    } catch (err: unknown) {
      console.error('[TokenManager] Unauthorized listener error:', err);
    }
  });
}

/**
 * Single-flight forced token refresh via the active dynamic provider (skipCache: true).
 * Deduplicates concurrent 401 refresh calls and retries once on transient Clerk hiccups.
 * Never falls back to a stale staticToken.
 */
export async function refreshAuthToken(): Promise<string | null> {
  if (refreshInFlightPromise !== null) {
    return refreshInFlightPromise;
  }

  const performRefresh = async (): Promise<string | null> => {
    let provider = activeTokenProvider;
    if (provider === null) {
      // Allow a brief grace window in case React is re-registering Clerk's provider during re-render
      await new Promise((resolve) => setTimeout(resolve, 250));
      provider = activeTokenProvider;
      if (provider === null) {
        return null;
      }
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const fresh = await provider({ skipCache: true });
        if (fresh !== null && fresh.length > 0) {
          return fresh;
        }
      } catch (err: unknown) {
        console.warn('[TokenManager] Forced token refresh attempt failed:', err);
      }

      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        provider = activeTokenProvider;
        if (provider === null) {
          return null;
        }
      }
    }

    return null;
  };

  const promise = performRefresh().finally(() => {
    if (refreshInFlightPromise === promise) {
      refreshInFlightPromise = null;
    }
  });

  refreshInFlightPromise = promise;
  return promise;
}

/**
 * Retrieves the latest token directly from Clerk's SDK or static fallback.
 */
export async function getLatestToken(options?: TokenProviderOptions): Promise<string | null> {
  if (options?.skipCache === true) {
    return refreshAuthToken();
  }

  if (activeTokenProvider !== null) {
    if (tokenFetchInFlightPromise !== null) {
      return tokenFetchInFlightPromise;
    }

    const provider = activeTokenProvider;
    const promise = (async (): Promise<string | null> => {
      try {
        let token = await provider(options);
        if (token === null || token.length === 0) {
          // Brief pause to allow Clerk SDK hydration to complete on initial mount
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (activeTokenProvider !== null) {
            token = await activeTokenProvider(options);
          }
        }
        if (token !== null && token.length > 0) {
          return token;
        }
      } catch (err: unknown) {
        console.warn('[TokenManager] Failed to retrieve dynamic auth token from provider:', err);
      }
      // Never fall back to a stale staticToken when a dynamic token provider is active
      return null;
    })().finally(() => {
      if (tokenFetchInFlightPromise === promise) {
        tokenFetchInFlightPromise = null;
      }
    });

    tokenFetchInFlightPromise = promise;
    return promise;
  }
  return staticToken;
}

/**
 * Appends a fresh Clerk JWT as the `access_token` query parameter for `/print` endpoints
 * opened directly in an external browser tab or native Linking viewer where custom
 * Authorization headers cannot be attached.
 */
export async function buildAuthenticatedPrintUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return trimmed;
  }

  const token = await getLatestToken();
  if (token === null || token.trim().length === 0) {
    return trimmed;
  }

  if (/[?&]access_token=/.test(trimmed)) {
    return trimmed;
  }

  const separator = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${separator}access_token=${encodeURIComponent(token.trim())}`;
}

/**
 * Attaches request and response interceptors to Axios that attach fresh Clerk JWTs
 * and handle 401 token refresh / unauthorized session eviction.
 */
export function attachTokenInterceptor(axiosInstance: AxiosInstance): void {
  axiosInstance.interceptors.request.use(
    async (config: InternalAxiosRequestConfig) => {
      if (isPublicAuthExemptUrl(config.url)) {
        delete config.headers.Authorization;
        return config;
      }

      const existingAuth = config.headers.Authorization;
      const hasExplicitAuth = typeof existingAuth === 'string' && existingAuth.trim().length > 0;

      if (!hasExplicitAuth) {
        const token = await getLatestToken();
        if (token !== null && token.length > 0) {
          config.headers.Authorization = `Bearer ${token}`;
        } else {
          delete config.headers.Authorization;
        }
      }

      if (activeTenantId !== null && activeTenantId.length > 0) {
        config.headers['X-Tenant-Id'] = activeTenantId;
      } else {
        delete config.headers['X-Tenant-Id'];
      }

      return config;
    },
    (error: unknown) => Promise.reject(error)
  );

  axiosInstance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        const originalConfig = error.config;
        if (isPublicAuthExemptUrl(originalConfig?.url)) {
          return Promise.reject(error);
        }

        if (
          originalConfig !== undefined &&
          !retriedUnauthorizedConfigs.has(originalConfig) &&
          activeTokenProvider !== null
        ) {
          retriedUnauthorizedConfigs.add(originalConfig);
          const freshToken = await refreshAuthToken();
          if (freshToken !== null && freshToken.length > 0) {
            originalConfig.headers.Authorization = `Bearer ${freshToken}`;
            return axiosInstance.request(originalConfig);
          }
        }

        notifyUnauthorized();
      }

      return Promise.reject(error);
    }
  );
}
