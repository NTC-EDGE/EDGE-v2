import { extractVerificationCodeFromPayload } from "@edge/api";

export interface VerifyDocumentFormValues {
  code: string;
}

export interface VerifyDocumentValidationResult {
  isValid: boolean;
  normalizedCode: string;
  errorMessage: string | null;
}

export function validateVerificationCodeInput(rawCode: string): VerifyDocumentValidationResult {
  const normalizedCode = extractVerificationCodeFromPayload(rawCode);
  if (normalizedCode.length === 0) {
    return {
      isValid: false,
      normalizedCode: "",
      errorMessage: "Please enter a verification code (e.g., NTC-VERIFY-..., License No., or OR No.).",
    };
  }
  if (normalizedCode.length < 3) {
    return {
      isValid: false,
      normalizedCode,
      errorMessage: "Verification code must be at least 3 characters long.",
    };
  }
  if (normalizedCode.length > 256) {
    return {
      isValid: false,
      normalizedCode,
      errorMessage: "Verification code is too long.",
    };
  }
  return {
    isValid: true,
    normalizedCode,
    errorMessage: null,
  };
}
