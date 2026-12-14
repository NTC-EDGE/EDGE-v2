import { useEffect } from "react";
import { beginManualActivity } from "@edge/api";

interface GeneralLoadingOverlayProps {
  visible: boolean;
  message?: string;
  subMessage?: string;
}

/**
 * Legacy compatibility shim: delegates full-screen loading state to the single
 * root GlobalLoadingModal via beginManualActivity so no unbranded secondary
 * overlay can stack on top of the branded EDGE loader.
 */
export function GeneralLoadingOverlay({
  visible,
  message = "Submitting application...",
}: GeneralLoadingOverlayProps) {
  useEffect(() => {
    if (!visible) return;
    const endActivity = beginManualActivity(message);
    return () => {
      endActivity();
    };
  }, [visible, message]);

  return null;
}
