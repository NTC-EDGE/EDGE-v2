export const SHARED_LAST_ACTIVITY_STORAGE_KEY = 'edge_shared_last_activity_ts';
const DEFAULT_ACTIVITY_WRITE_THROTTLE_MS = 15000;

let lastRecordedActivityMs = 0;

function getWebLocalStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads the latest user activity timestamp (epoch ms) recorded by any EDGE portal tab
 * sharing this browser origin's localStorage.
 */
export function getSharedLastActivityTs(): number {
  const storage = getWebLocalStorage();
  if (storage !== null) {
    try {
      const raw = storage.getItem(SHARED_LAST_ACTIVITY_STORAGE_KEY);
      if (raw !== null && raw.trim().length > 0) {
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          return Math.max(parsed, lastRecordedActivityMs);
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return lastRecordedActivityMs;
}

/**
 * Records user activity into shared localStorage (throttled to avoid excessive writes)
 * so active transactions in one tab prevent background tabs from triggering idle sign-out.
 */
export function recordSharedActivity(
  nowMs: number = Date.now(),
  options?: { force?: boolean; throttleMs?: number }
): number {
  const throttleMs = options?.throttleMs ?? DEFAULT_ACTIVITY_WRITE_THROTTLE_MS;
  const force = options?.force === true;

  if (!force && nowMs - lastRecordedActivityMs < throttleMs) {
    return lastRecordedActivityMs;
  }

  lastRecordedActivityMs = nowMs;
  const storage = getWebLocalStorage();
  if (storage !== null) {
    try {
      storage.setItem(SHARED_LAST_ACTIVITY_STORAGE_KEY, String(nowMs));
    } catch {
      // Ignore storage write errors (e.g., private browsing quota)
    }
  }

  return nowMs;
}

/**
 * Subscribes to cross-tab activity updates broadcast via the browser StorageEvent.
 */
export function subscribeSharedActivity(listener: (timestampMs: number) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== SHARED_LAST_ACTIVITY_STORAGE_KEY || event.newValue === null) {
      return;
    }
    const parsed = Number.parseInt(event.newValue, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      if (parsed > lastRecordedActivityMs) {
        lastRecordedActivityMs = parsed;
      }
      listener(parsed);
    }
  };

  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener('storage', handleStorage);
  };
}
