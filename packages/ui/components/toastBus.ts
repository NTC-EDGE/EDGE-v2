export type AlertToastVariant = "error" | "success" | "warning" | "info";

export interface GlobalToastEvent {
  id: string;
  message: string;
  variant: AlertToastVariant;
  durationMs: number;
}

export type ToastListener = (event: GlobalToastEvent) => void;

const toastListeners = new Set<ToastListener>();
let toastSequence = 0;

export function subscribeToasts(listener: ToastListener): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function emitToast(variant: AlertToastVariant, message: string, durationMs?: number): void {
  const trimmed = message.trim();
  if (trimmed.length === 0) {
    return;
  }

  toastSequence += 1;
  const event: GlobalToastEvent = {
    id: `toast-${Date.now()}-${toastSequence}`,
    message: trimmed,
    variant,
    durationMs: durationMs ?? (variant === "error" ? 6000 : 4000),
  };

  if (toastListeners.size > 0) {
    toastListeners.forEach((listener) => listener(event));
    return;
  }

  if (typeof console !== "undefined") {
    if (variant === "error") {
      console.warn(`[Toast Error]: ${trimmed}`);
    } else if (variant === "warning") {
      console.warn(`[Toast Warning]: ${trimmed}`);
    } else if (variant === "info") {
      console.info(`[Toast Info]: ${trimmed}`);
    } else {
      console.log(`[Toast Success]: ${trimmed}`);
    }
  }
}

export const toast = {
  success: (msg: string, durationMs?: number) => {
    emitToast("success", msg, durationMs);
  },
  error: (msg: string, durationMs?: number) => {
    emitToast("error", msg, durationMs);
  },
  warning: (msg: string, durationMs?: number) => {
    emitToast("warning", msg, durationMs);
  },
  info: (msg: string, durationMs?: number) => {
    emitToast("info", msg, durationMs);
  },
};
