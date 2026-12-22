import { useCallback, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSignIn } from "@clerk/expo";
import { parseAuthError, safeAsync } from "@edge/api";
import { HumanVerificationBoxHandle } from "../components/HumanVerificationBox";
import {
  forgotPasswordRequestSchema,
  forgotPasswordResetSchema,
  ForgotPasswordRequestFormData,
  ForgotPasswordResetFormData,
} from "../schemas/authSchemas";

export function useForgotPasswordForm() {
  const { signIn } = useSignIn();

  const [step, setStep] = useState<"request" | "reset" | "success">("request");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [requestedEmail, setRequestedEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isHumanVerified, setIsHumanVerified] = useState(false);
  const humanCheckRef = useRef<HumanVerificationBoxHandle | null>(null);

  const onHumanVerificationChange = useCallback((verified: boolean) => {
    setIsHumanVerified(verified);
    if (verified) {
      setToastMessage((prev) =>
        prev !== null && prev.toLowerCase().includes("human verification") ? null : prev
      );
    }
  }, []);

  const requestForm = useForm<ForgotPasswordRequestFormData>({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { email: "" },
  });

  const resetForm = useForm<ForgotPasswordResetFormData>({
    resolver: zodResolver(forgotPasswordResetSchema),
    defaultValues: { code: "", newPassword: "", confirmPassword: "" },
  });

  const dismissToast = () => {
    setToastMessage(null);
  };

  const onRequestSubmit = requestForm.handleSubmit(async (data) => {
    setToastMessage(null);

    const humanPassed =
      isHumanVerified ||
      (humanCheckRef.current !== null && (await humanCheckRef.current.ensureVerified()));
    if (!humanPassed) {
      setToastMessage("Please complete the human verification check to request a reset code.");
      return;
    }

    setIsSubmitting(true);

    if (signIn === null || signIn === undefined) {
      setToastMessage("Authentication service is not loaded yet. Please wait a moment.");
      setIsSubmitting(false);
      return;
    }

    const trimmedEmail = data.email.trim();

    const [, error] = await safeAsync(async () => {
      try {
        await signIn.reset();

        const createRes = await signIn.create({
          identifier: trimmedEmail,
        });
        if (createRes.error !== null && createRes.error !== undefined) {
          throw createRes.error;
        }

        const sendRes = await signIn.resetPasswordEmailCode.sendCode();
        if (sendRes.error !== null && sendRes.error !== undefined) {
          throw sendRes.error;
        }
      } catch (err: unknown) {
        throw new Error(
          parseAuthError(
            err,
            "Failed to send password reset code. Please check your email and try again."
          )
        );
      }
    });

    if (error !== null) {
      setToastMessage(error);
      if (humanCheckRef.current !== null) {
        void humanCheckRef.current.resetChallenge();
      }
    } else {
      setRequestedEmail(trimmedEmail);
      setStep("reset");
    }
    setIsSubmitting(false);
  });

  const onResetSubmit = resetForm.handleSubmit(async (data) => {
    setToastMessage(null);
    setIsSubmitting(true);

    if (signIn === null || signIn === undefined) {
      setToastMessage("Authentication service is not loaded yet. Please wait a moment.");
      setIsSubmitting(false);
      return;
    }

    const trimmedCode = data.code.trim();

    const [, error] = await safeAsync(async () => {
      try {
        // Only verify the code if signIn is not already at needs_new_password (handles password-policy retries cleanly)
        if (signIn.status !== "needs_new_password") {
          const verifyRes = await signIn.resetPasswordEmailCode.verifyCode({
            code: trimmedCode,
          });
          if (verifyRes.error !== null && verifyRes.error !== undefined) {
            throw verifyRes.error;
          }
        }

        const submitRes = await signIn.resetPasswordEmailCode.submitPassword({
          password: data.newPassword,
        });
        if (submitRes.error !== null && submitRes.error !== undefined) {
          throw submitRes.error;
        }

        if (signIn.status === "complete") {
          const finRes = await signIn.finalize();
          if (finRes.error !== null && finRes.error !== undefined) {
            throw finRes.error;
          }
          return;
        }

        // Password was updated successfully, but Clerk requires a second factor / Client Trust check before signing in.
        // Clear the half-finished sign-in attempt so the user lands cleanly on sign-in with their new password.
        if (
          signIn.status === "needs_second_factor" ||
          signIn.status === "needs_client_trust"
        ) {
          await signIn.reset();
          return;
        }

        console.error("[useForgotPasswordForm] Incomplete post-reset status:", signIn.status);
        throw new Error("Unable to complete password reset. Please sign in with your new password.");
      } catch (err: unknown) {
        throw new Error(
          parseAuthError(
            err,
            "Failed to reset password. Please check your code and try again."
          )
        );
      }
    });

    if (error !== null) {
      setToastMessage(error);
      if (humanCheckRef.current !== null) {
        void humanCheckRef.current.resetChallenge();
      }
    } else {
      setStep("success");
    }
    setIsSubmitting(false);
  });

  return {
    step,
    toastMessage,
    requestedEmail,
    isSubmitting,
    requestForm,
    resetForm,
    dismissToast,
    onRequestSubmit,
    onResetSubmit,
    humanCheckRef,
    onHumanVerificationChange,
  };
}
