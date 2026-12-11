import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSSO, useSignIn, useClerk } from "@clerk/expo";
import {
  buildSameTabSsoUrls,
  consumeOneTimeSsoError,
  isGoogleSsoEnabled,
  safeAsync,
  startWebSameTabSso,
} from "@edge/api";
import { useAuthContext } from "../../auth/context/AuthContext";
import { loginSchema, LoginFormData } from "../schemas/authSchemas";

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function useLoginForm() {
  const { loginWithClerk } = useAuthContext();
  const { signIn } = useSignIn();
  const clerk = useClerk();
  const { startSSOFlow } = useSSO();
  const showGoogleSso = isGoogleSsoEnabled({
    clerkPublishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
    enableGoogleSso: process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SSO,
  });

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const hasProcessedTicketRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === "web") {
      const pendingSsoErr = consumeOneTimeSsoError("edge_internal_sso_error");
      if (pendingSsoErr !== null) {
        setToastMessage(pendingSsoErr);
      }
    }
  }, []);

  // Automatically consume Clerk Email Invitation ticket (?__clerk_ticket=...) on Web
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") {
      return;
    }
    if (hasProcessedTicketRef.current || signIn === null || signIn === undefined) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const ticket = params.get("__clerk_ticket");
    if (ticket === null || ticket.trim().length === 0) {
      return;
    }

    const createFn = isRecordObject(signIn) ? Reflect.get(signIn, "create") : undefined;
    if (typeof createFn !== "function") {
      return;
    }

    hasProcessedTicketRef.current = true;

    const exchangeTicket = async () => {
      const [res, err] = await safeAsync(async () => {
        const created: unknown = await Reflect.apply(createFn, signIn, [
          { strategy: "ticket", ticket: ticket.trim() },
        ]);

        if (isRecordObject(created)) {
          const status = Reflect.get(created, "status");
          const createdSessionId = Reflect.get(created, "createdSessionId");
          const finalizeFn = Reflect.get(signIn, "finalize");
          const setActiveFn = isRecordObject(clerk) ? Reflect.get(clerk, "setActive") : undefined;

          if (status === "complete") {
            if (typeof finalizeFn === "function") {
              await Reflect.apply(finalizeFn, signIn, []);
            } else if (
              typeof createdSessionId === "string" &&
              createdSessionId.length > 0 &&
              typeof setActiveFn === "function"
            ) {
              await Reflect.apply(setActiveFn, clerk, [{ session: createdSessionId }]);
            }
          }
        }

        // Remove ticket parameters from address bar once processed
        params.delete("__clerk_ticket");
        params.delete("__clerk_status");
        const remaining = params.toString();
        const cleanedUrl =
          remaining.length > 0
            ? `${window.location.pathname}?${remaining}`
            : window.location.pathname;
        window.history.replaceState(null, "", cleanedUrl);
        return true;
      });

      if (err !== null || res === null) {
        setToastMessage(
          "Your invitation link has expired or was already used. Sign in with your email and password or use Forgot Password to set a new password."
        );
      }
    };

    void exchangeTicket();
  }, [signIn, clerk]);

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: "",
      password: "",
    },
  });

  const dismissToast = () => {
    setToastMessage(null);
  };

  const onSubmit = form.handleSubmit(async (data: LoginFormData) => {
    setToastMessage(null);
    const [, error] = await safeAsync(loginWithClerk(data.identifier.trim(), data.password));
    if (error !== null) {
      setToastMessage(error);
    }
  });

  const handleGoogleSignIn = async () => {
    if (!showGoogleSso) return;
    setToastMessage(null);
    setIsGoogleSubmitting(true);

    const [, error] = await safeAsync(async () => {
      // On Web, ALWAYS perform a same-tab OAuth redirect so the browser stays
      // in the current tab and NEVER falls through to startSSOFlow (window.open popup).
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const urls = buildSameTabSsoUrls(
          window.location.origin,
          "/internal/login",
          "/dashboard"
        );
        const started = await startWebSameTabSso(signIn, {
          strategy: "oauth_google",
          redirectCallbackUrl: urls.redirectCallbackUrl,
          redirectUrl: urls.redirectUrl,
        });
        if (!started) {
          throw new Error("Authentication service is still loading. Please try again.");
        }
        return true;
      }

      // On Native (iOS / Android), use Expo's non-deprecated useSSO flow
      const flowRes = await startSSOFlow({ strategy: "oauth_google" });
      if (
        flowRes !== null &&
        flowRes !== undefined &&
        flowRes.createdSessionId &&
        typeof flowRes.setActive === "function"
      ) {
        await flowRes.setActive({ session: flowRes.createdSessionId });
        return flowRes;
      }

      throw new Error(
        "The selected Google account is not yet registered. Please make sure to sign in with a registered account."
      );
    });

    if (error !== null) {
      setToastMessage(error);
    }
    setIsGoogleSubmitting(false);
  };

  return {
    form,
    onSubmit,
    handleGoogleSignIn,
    isSubmitting: form.formState.isSubmitting,
    isGoogleSubmitting,
    showGoogleSso,
    toastMessage,
    dismissToast,
  };
}
