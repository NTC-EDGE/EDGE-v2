import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSSO, useSignIn, useSignUp, useClerk } from "@clerk/expo";
import {
  buildSameTabSsoUrls,
  consumeOneTimeSsoError,
  isGoogleSsoEnabled,
  parseAuthError,
  safeAsync,
  startWebSameTabSso,
} from "@edge/api";
import { useAuthContext } from "../../auth/context/AuthContext";
import { loginSchema, LoginFormData } from "../schemas/authSchemas";
import { HumanVerificationBoxHandle } from "../components/HumanVerificationBox";

const ADAPTIVE_HUMAN_CHECK_THRESHOLD = 3;

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function useLoginForm() {
  const { loginWithClerk } = useAuthContext();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const clerk = useClerk();
  const { startSSOFlow } = useSSO();
  const showGoogleSso = isGoogleSsoEnabled({
    clerkPublishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
    enableGoogleSso: process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SSO,
  });

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [isHumanVerified, setIsHumanVerified] = useState(false);
  const humanCheckRef = useRef<HumanVerificationBoxHandle | null>(null);
  const hasProcessedTicketRef = useRef(false);
  const requiresHumanCheck = failedAttempts >= ADAPTIVE_HUMAN_CHECK_THRESHOLD;

  const onHumanVerificationChange = useCallback((verified: boolean) => {
    setIsHumanVerified(verified);
    if (verified) {
      setToastMessage((prev) =>
        prev !== null && prev.toLowerCase().includes("human verification") ? null : prev
      );
    }
  }, []);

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

    const clerkStatus = (params.get("__clerk_status") ?? "").trim().toLowerCase();
    hasProcessedTicketRef.current = true;

    const clearTicketUrlParams = () => {
      params.delete("__clerk_ticket");
      params.delete("__clerk_status");
      const remaining = params.toString();
      const cleanedUrl =
        remaining.length > 0
          ? `${window.location.pathname}?${remaining}`
          : window.location.pathname;
      window.history.replaceState(null, "", cleanedUrl);
    };

    const exchangeTicket = async () => {
      const [res, err] = await safeAsync(async () => {
        const trimmedTicket = ticket.trim();

        if (clerkStatus === "sign_up" && signUp !== null && signUp !== undefined) {
          const signUpTicketRes = await signUp.ticket({ ticket: trimmedTicket });
          if (signUpTicketRes.error !== null && signUpTicketRes.error !== undefined) {
            throw signUpTicketRes.error;
          }

          if (signUp.status === "complete") {
            const finRes = await signUp.finalize();
            if (finRes.error !== null && finRes.error !== undefined) {
              throw finRes.error;
            }
            clearTicketUrlParams();
            return "complete";
          }

          return "incomplete_signup";
        }

        const ticketRes = await signIn.ticket({ ticket: trimmedTicket });
        if (ticketRes.error !== null && ticketRes.error !== undefined) {
          if (signUp !== null && signUp !== undefined) {
            const fallbackSignUpRes = await signUp.ticket({ ticket: trimmedTicket });
            if (fallbackSignUpRes.error === null || fallbackSignUpRes.error === undefined) {
              if (signUp.status === "complete") {
                const finRes = await signUp.finalize();
                if (finRes.error !== null && finRes.error !== undefined) {
                  throw finRes.error;
                }
                clearTicketUrlParams();
                return "complete";
              }
              return "incomplete_signup";
            }
          }
          throw ticketRes.error;
        }

        if (signIn.status === "complete") {
          const finRes = await signIn.finalize();
          if (finRes.error !== null && finRes.error !== undefined) {
            throw finRes.error;
          }
          clearTicketUrlParams();
          return "complete";
        }

        const setActiveFn = isRecordObject(clerk) ? Reflect.get(clerk, "setActive") : undefined;
        const createdSessionId = isRecordObject(signIn) ? Reflect.get(signIn, "createdSessionId") : undefined;
        if (
          typeof createdSessionId === "string" &&
          createdSessionId.length > 0 &&
          typeof setActiveFn === "function"
        ) {
          await Reflect.apply(setActiveFn, clerk, [{ session: createdSessionId }]);
          clearTicketUrlParams();
          return "complete";
        }

        return "incomplete_signin";
      });

      if (err !== null || res === null) {
        setToastMessage(
          parseAuthError(
            err,
            "Your invitation link has expired or was already used. Sign in with your email and password or use Forgot Password to set a new password."
          )
        );
      } else if (res === "incomplete_signup") {
        setToastMessage(
          "Your invitation requires setting a password. Use Forgot Password with your invited email address to set your password."
        );
      } else if (res === "incomplete_signin") {
        setToastMessage(
          "Additional verification is required. Please sign in with your email and password to continue."
        );
      }
    };

    void exchangeTicket();
  }, [signIn, signUp, clerk]);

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

    if (requiresHumanCheck) {
      const humanPassed =
        isHumanVerified ||
        (humanCheckRef.current !== null && (await humanCheckRef.current.ensureVerified()));
      if (!humanPassed) {
        setToastMessage("Please complete the human verification check to sign in.");
        return;
      }
    }

    const [, error] = await safeAsync(loginWithClerk(data.identifier.trim(), data.password));
    if (error !== null) {
      setFailedAttempts((prev) => prev + 1);
      if (requiresHumanCheck && humanCheckRef.current !== null) {
        void humanCheckRef.current.resetChallenge();
      }
      setToastMessage(error);
    } else {
      setFailedAttempts(0);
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
    requiresHumanCheck,
    humanCheckRef,
    onHumanVerificationChange,
  };
}
