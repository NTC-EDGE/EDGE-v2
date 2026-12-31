"use client";

import { useEffect } from "react";
import { sanitizeUserFacingMessage } from "@edge/api";
import { toast } from "sonner";

const DEFAULT_FORBIDDEN_MSG = "You don't have permission to perform this action.";

export function ForbiddenAccessToast() {
  useEffect(() => {
    const handleForbidden = (evt: Event) => {
      let msg = DEFAULT_FORBIDDEN_MSG;
      if ("detail" in evt && typeof evt.detail === "object" && evt.detail !== null) {
        const rawDetail = Reflect.get(evt.detail, "detail");
        if (typeof rawDetail === "string" && rawDetail.trim().length > 0) {
          msg = sanitizeUserFacingMessage(rawDetail, DEFAULT_FORBIDDEN_MSG);
        }
      }

      toast.error(msg);
    };

    window.addEventListener("forbidden-access", handleForbidden);
    return () => {
      window.removeEventListener("forbidden-access", handleForbidden);
    };
  }, []);

  return null;
}
