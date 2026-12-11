import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  DocumentVerificationDto,
  extractVerificationCodeFromPayload,
  safeAsync,
  verificationService,
} from "@edge/api";
import { validateVerificationCodeInput } from "../schemas/verifyDocumentValidation";

function readCodeFromBrowserUrl(): string {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    return "";
  }
  const params = new URLSearchParams(window.location.search);
  const fromQuery =
    params.get("code") ??
    params.get("qr") ??
    params.get("verificationCode") ??
    "";
  if (fromQuery.trim().length > 0) {
    return extractVerificationCodeFromPayload(fromQuery);
  }

  const segments = window.location.pathname.split("/").filter((s) => s.length > 0);
  if (segments.length >= 2 && segments[segments.length - 2].toLowerCase() === "verify") {
    return decodeURIComponent(segments[segments.length - 1]).trim();
  }
  return "";
}

export function useVerifyDocument(initialCodeProp?: string) {
  const initialCode =
    typeof initialCodeProp === "string" && initialCodeProp.trim().length > 0
      ? extractVerificationCodeFromPayload(initialCodeProp)
      : readCodeFromBrowserUrl();

  const [codeInput, setCodeInput] = useState<string>(initialCode);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [result, setResult] = useState<DocumentVerificationDto | null>(null);
  const autoVerifiedRef = useRef<boolean>(false);

  const verifyCode = useCallback(async (rawCode: string) => {
    const validation = validateVerificationCodeInput(rawCode);
    if (!validation.isValid) {
      setValidationError(validation.errorMessage);
      return;
    }

    setValidationError(null);
    setNetworkError(null);
    setIsLoading(true);

    const [data, err] = await safeAsync(
      verificationService.verifyDocumentByCode(validation.normalizedCode)
    );

    setIsLoading(false);

    if (err !== null || data === null) {
      setResult(null);
      setNetworkError(
        "Unable to reach the NTC Document Verification Service right now. Please try again shortly."
      );
      return;
    }

    setResult(data);

    if (Platform.OS === "web" && typeof window !== "undefined") {
      const nextUrl = `/verify?code=${encodeURIComponent(validation.normalizedCode)}`;
      window.history.replaceState(null, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    if (!autoVerifiedRef.current && initialCode.length > 0) {
      autoVerifiedRef.current = true;
      void verifyCode(initialCode);
    }
  }, [initialCode, verifyCode]);

  const handleSubmit = useCallback(() => {
    void verifyCode(codeInput);
  }, [codeInput, verifyCode]);

  const handleReset = useCallback(() => {
    setCodeInput("");
    setValidationError(null);
    setNetworkError(null);
    setResult(null);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.replaceState(null, "", "/verify");
    }
  }, []);

  return {
    codeInput,
    setCodeInput: (val: string) => {
      setCodeInput(val);
      if (validationError !== null) {
        setValidationError(null);
      }
    },
    validationError,
    networkError,
    isLoading,
    result,
    handleSubmit,
    handleReset,
  };
}
