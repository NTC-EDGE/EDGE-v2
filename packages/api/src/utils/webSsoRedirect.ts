export interface SameTabSsoUrls {
  redirectCallbackUrl: string;
  redirectUrl: string;
}

export interface StartWebSameTabSsoParams {
  strategy: 'oauth_google';
  redirectCallbackUrl: string;
  redirectUrl: string;
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Returns true if the URL search string indicates a returning Clerk / OAuth SSO callback.
 */
export function isWebSsoCallbackSearch(search: string): boolean {
  if (typeof search !== 'string' || search.length === 0) {
    return false;
  }
  // Never treat Clerk invitation/sign-in ticket links as OAuth SSO callbacks
  if (search.includes('__clerk_ticket')) {
    return false;
  }
  return (
    search.includes('sso_callback=1') ||
    search.includes('__clerk_status') ||
    search.includes('__clerk_handshake') ||
    search.includes('rotating_token_nonce')
  );
}

/**
 * Strips Clerk/SSO callback parameters from a URL while preserving unrelated query parameters.
 */
export function stripSsoCallbackParams(pathname: string, search: string): string {
  const cleanPath = pathname.length > 0 ? pathname : '/';
  if (typeof search !== 'string' || search.length === 0) {
    return cleanPath;
  }

  const normalizedSearch = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalizedSearch);
  const keysToDelete: string[] = [];

  params.forEach((_value, key) => {
    if (
      key === 'sso_callback' ||
      key === 'rotating_token_nonce' ||
      key.startsWith('__clerk')
    ) {
      keysToDelete.push(key);
    }
  });

  for (const key of keysToDelete) {
    params.delete(key);
  }

  const remaining = params.toString();
  return remaining.length > 0 ? `${cleanPath}?${remaining}` : cleanPath;
}

/**
 * Builds same-origin callback and completion URLs for same-tab Web OAuth redirects.
 */
export function buildSameTabSsoUrls(
  origin: string,
  callbackPath: string,
  completePath: string
): SameTabSsoUrls {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const normalizedCallbackPath = callbackPath.startsWith('/') ? callbackPath : `/${callbackPath}`;
  const normalizedCompletePath = completePath.startsWith('/') ? completePath : `/${completePath}`;
  const separator = normalizedCallbackPath.includes('?') ? '&' : '?';

  return {
    redirectCallbackUrl: `${cleanOrigin}${normalizedCallbackPath}${separator}sso_callback=1`,
    redirectUrl: `${cleanOrigin}${normalizedCompletePath}`,
  };
}

/**
 * Starts a same-tab Web OAuth redirect via Clerk's SignIn/SignUp resource.
 * Never opens a popup or secondary window.
 *
 * Returns true if a same-tab redirect method was invoked, or false if the
 * Clerk resource is not yet ready / does not expose a redirect method.
 */
export async function startWebSameTabSso(
  resource: unknown,
  params: StartWebSameTabSsoParams
): Promise<boolean> {
  if (!isRecordObject(resource)) {
    return false;
  }

  // 1. Clerk v3/v6 Future API: resource.sso(...) without `popup` performs a same-tab redirect
  const ssoFn = Reflect.get(resource, 'sso');
  if (typeof ssoFn === 'function') {
    const res: unknown = await Reflect.apply(ssoFn, resource, [
      {
        strategy: params.strategy,
        redirectCallbackUrl: params.redirectCallbackUrl,
        redirectUrl: params.redirectUrl,
      },
    ]);

    if (isRecordObject(res)) {
      const resError = Reflect.get(res, 'error');
      if (resError !== null && resError !== undefined) {
        throw resError;
      }
    }
    return true;
  }

  // 2. Clerk Legacy API: resource.authenticateWithRedirect(...) performs a same-tab redirect
  const authRedirectFn = Reflect.get(resource, 'authenticateWithRedirect');
  if (typeof authRedirectFn === 'function') {
    await Reflect.apply(authRedirectFn, resource, [
      {
        strategy: params.strategy,
        redirectUrl: params.redirectCallbackUrl,
        redirectUrlComplete: params.redirectUrl,
      },
    ]);
    return true;
  }

  return false;
}

/**
 * Normalizes a same-origin navigation target to a relative path+search+hash for SPA replaceState,
 * avoiding unintended cross-origin navigations or extra browser windows.
 */
export function toSameOriginRelativePath(targetUrl: string, currentOrigin: string): string | null {
  if (typeof targetUrl !== 'string' || targetUrl.trim().length === 0) {
    return null;
  }
  const trimmed = targetUrl.trim();
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const originParsed = new URL(currentOrigin);
    if (parsed.origin === originParsed.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function storeOneTimeSsoError(storageKey: string, message: string): void {
  if (typeof window === 'undefined' || window.sessionStorage === undefined || window.sessionStorage === null) {
    return;
  }
  try {
    window.sessionStorage.setItem(storageKey, message);
  } catch {
    // Ignore storage access errors
  }
}

export function consumeOneTimeSsoError(storageKey: string): string | null {
  if (typeof window === 'undefined' || window.sessionStorage === undefined || window.sessionStorage === null) {
    return null;
  }
  try {
    const value = window.sessionStorage.getItem(storageKey);
    if (value !== null && value.trim().length > 0) {
      window.sessionStorage.removeItem(storageKey);
      return value;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}
