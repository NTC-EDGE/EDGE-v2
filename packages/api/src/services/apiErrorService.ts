/**
 * Uniform Error Message Parser for NTC-EDGE Application Ecosystem.
 * Modular, type-safe pipeline for parsing Backend API responses,
 * Identity Provider errors, and network connection failures.
 *
 * Security & Confidentiality Rule:
 * Technical, provider-specific (e.g. Clerk), HTTP/Axios, stack-trace, and
 * internal infrastructure errors are logged to the developer console only
 * and NEVER exposed to end users.
 */

const DEFAULT_FALLBACK = "An unexpected error occurred. Please try again.";
const DEFAULT_AUTH_FALLBACK = "We couldn't complete your request. Please try again.";

// Helper to safely read a property from an unknown object without type assertions
function getProperty(target: unknown, key: string): unknown {
  if (typeof target === "object" && target !== null) {
    try {
      return Reflect.get(target, key);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function logTechnicalError(context: string, detail: unknown): void {
  if (typeof console !== "undefined" && typeof console.error === "function") {
    console.error(`[EDGE Diagnostics] ${context}:`, detail);
  }
}

/**
 * Patterns that indicate an internal, provider-specific, or technical error message
 * that must never be displayed directly to end users.
 */
const TECHNICAL_ERROR_PATTERNS: readonly RegExp[] = [
  // Identity provider & auth internals (avoids false positives on civil-service "Clerk" job titles/emails)
  /\bclerk\s*(api|auth|jwt|sdk|error|user|users|session|create|get|update|change|requires|publishable|invitation|instance|backend|webhook|id)\b/i,
  /\b(in|from|via|by)\s+clerk\b/i,
  /\bclerk:/i,
  /clerk\.accounts/i,
  /\bclerk_trace/i,
  /\bpk_(test|live)_/i,
  /\bsk_(test|live)_/i,
  /\b(expo_public|next_public)_/i,
  /\bneeds_client_trust\b/i,
  /\bneeds_second_factor\b/i,
  /\bneeds_first_factor\b/i,
  /\bneeds_new_password\b/i,
  /\bneeds_identifier\b/i,
  /\bmissing_requirements\b/i,
  /\bstrategy_for_user_invalid\b/i,
  /\bform_param_(unknown|not_allowed)\b/i,
  /\brotating_token_nonce\b/i,
  /\bclient_uat\b/i,
  /\b__clerk/i,
  /\bstatus is\s+[a-z0-9_]+/i,
  /\bverification status:\s*[a-z0-9_]+/i,
  /\bsign-in status:\s*[a-z0-9_]+/i,
  /\bverification strategy\b/i,

  // Client / Axios / JS runtime internals
  /\baxioserror\b/i,
  /request failed with status code\s+\d+/i,
  /\[edge api\]/i,
  /\b(typeerror|referenceerror|syntaxerror|rangeerror|urierror)\b/i,
  /cannot read propert(y|ies) of/i,
  /undefined is not an object/i,
  /null is not an object/i,
  /\bis not a function\b/i,
  /\bfailed to fetch\b/i,
  /\bload failed\b/i,
  /\bnetworkerror when attempting to fetch/i,

  // Backend .NET / EF Core / Infra internals
  /failed to read parameter/i,
  /request body as json/i,
  /createfieldofficecommand/i,
  /updatefieldofficecommand/i,
  /system\.text\.json/i,
  /\bjsonexception\b/i,
  /\bnullreferenceexception\b/i,
  /\binvalidoperationexception\b/i,
  /\bargumentnullexception\b/i,
  /\bargumentoutofrangeexception\b/i,
  /\bargumentexception\b/i,
  /\bdbupdateexception\b/i,
  /\bhttprequestexception\b/i,
  /\bsmtpexception\b/i,
  /\bsmtpclient\b/i,
  /\bsocketexception\b/i,
  /\bsqlexception\b/i,
  /\bnpgsql\b/i,
  /\bpostgresql\b/i,
  /\bcloudflare\s*r2\b/i,
  /\bsvix\b/i,
  /\bhangfire\b/i,
  /\bitext7\b/i,
  /\bquestpdf\b/i,
  /\bmasterencryptionkey\b/i,
  /\bconnectionstrings\b/i,
  /\bappsettings\b/i,
  /\busersecrets\b/i,
  /\bstack trace\b/i,
  /\(parameter\s+'[^']+'\)/i,
  /\bsequence contains (no|more than one)/i,
  /failed to deserialize/i,
  /tenant id is strictly required for storage/i,
  /\n\s+at\s+\S+/,
];

/**
 * Returns true if the text appears to contain internal, provider-specific,
 * or developer-only technical error details.
 */
export function containsTechnicalErrorDetail(msg: string): boolean {
  const trimmed = msg.trim();
  if (trimmed.length === 0) return false;
  return TECHNICAL_ERROR_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Sanitizes any error message so internal technical details are never shown to users.
 * Logs masked technical text to the developer console.
 */
export function sanitizeUserFacingMessage(
  msg: string,
  fallback: string = DEFAULT_FALLBACK
): string {
  const trimmed = msg.trim();
  if (trimmed.length === 0) {
    return fallback;
  }

  if (
    trimmed.includes("Failed to read parameter") ||
    trimmed.includes("request body as JSON") ||
    trimmed.includes("System.Text.Json") ||
    trimmed.includes("JsonException")
  ) {
    logTechnicalError("Masked payload parsing error", trimmed);
    return "Invalid request payload. Please check your inputs and try again.";
  }

  if (containsTechnicalErrorDetail(trimmed)) {
    logTechnicalError("Masked internal/technical error message", trimmed);
    return fallback;
  }

  return trimmed;
}

/**
 * Clean, confidential user-facing messages mapped from identity provider error codes.
 * Evaluated BEFORE inspecting any raw provider message so provider jargon never leaks.
 */
const IDENTITY_ERROR_CODE_MESSAGES: Readonly<Record<string, string>> = {
  // Sign-in & credentials
  form_password_incorrect: "Incorrect email or password. Please try again.",
  form_identifier_not_found: "We couldn't find an account with those details. Please check and try again.",
  account_not_found: "We couldn't find an account with those details. Please check and try again.",
  user_not_found: "We couldn't find an account with those details. Please check and try again.",
  identifier_not_found: "We couldn't find an account with those details. Please check and try again.",
  sign_in_no_identification_for_user: "We couldn't find an account with those details. Please check and try again.",
  external_account_not_found:
    "This account is not yet registered. Please sign in with a registered account.",
  not_allowed_to_sign_up:
    "This account is not yet registered. Please sign in with a registered account.",
  not_allowed_access:
    "Your account is not authorized to sign in here. Please contact support.",
  strategy_for_user_invalid:
    "This sign-in method is not available for your account. Try another sign-in option or reset your password.",
  user_locked:
    "Your account is temporarily locked due to too many failed attempts. Please try again later or contact support.",

  // Sign-up & duplicates
  form_identifier_exists:
    "An account with this email address already exists. Please sign in instead.",
  form_identifier_not_unique:
    "An account with this email address already exists. Please sign in instead.",
  form_username_invalid_character: "Please use only letters, numbers, or underscores.",
  form_username_invalid_length: "Username length is not valid.",

  // Passwords
  form_password_pwned:
    "This password is too common or has appeared in a data breach. Please choose a stronger password.",
  form_password_length_too_short: "Password must be at least 8 characters long.",
  form_password_not_strong_enough:
    "Please choose a stronger password using at least 8 characters with letters and numbers.",
  form_password_size_in_bytes_exceeded:
    "Password is too long. Please use a shorter password.",
  form_password_validation_failed:
    "Your current password is incorrect. Please try again.",

  // Verification / OTP codes
  form_code_incorrect: "The verification code is incorrect. Please check and try again.",
  verification_expired: "Your verification code has expired. Please request a new code.",
  verification_failed:
    "Verification failed after too many attempts. Please request a new code and try again.",
  verification_max_attempts_reached:
    "Too many incorrect verification attempts. Please request a new code and try again.",
  verification_already_verified: "This email address is already verified.",
  client_trust_required:
    "Verification is required to confirm this device. Please enter the code sent to your email.",

  // Rate limiting & sessions
  too_many_requests: "Too many attempts. Please wait a moment and try again.",
  rate_limit_exceeded: "Too many attempts. Please wait a moment and try again.",
  session_exists: "You are already signed in. Please refresh the page to continue.",
  client_state_invalid:
    "Your sign-in session expired. Please refresh the page and try again.",
  authorization_invalid:
    "Your session could not be verified. Please sign in again.",
  form_param_format_invalid: "Please check that your email and inputs are formatted correctly.",
  form_param_nil: "Please fill in all required fields.",
  form_param_unknown: "Unable to process your request right now. Please try again.",
  form_param_not_allowed: "Unable to process your request right now. Please try again.",
  captcha_invalid: "Security verification failed. Please refresh the page and try again.",
  captcha_missing_token: "Security verification is still loading. Please try again.",
  captcha_unavailable: "Security verification is temporarily unavailable. Please try again.",
};

/**
 * 1. Network Connection Failure Parser
 */
function parseNetworkError(err: unknown): string | null {
  const genericMsg = "Unable to connect to the server. Please check your network connection and try again.";
  const timeoutMsg = "The request timed out while waiting for the server to respond. Please try again.";
  if (typeof err === "object" && err !== null) {
    const code = getProperty(err, "code");
    if (code === "ECONNABORTED" || code === "ETIMEDOUT") {
      return timeoutMsg;
    }
    if (code === "ERR_NETWORK") {
      return genericMsg;
    }
    const message = getProperty(err, "message");
    if (typeof message === "string") {
      if (message.toLowerCase().includes("timeout")) {
        return timeoutMsg;
      }
      if (message.includes("Network Error") || message.includes("Failed to fetch")) {
        return genericMsg;
      }
    }
  }
  if (err instanceof Error) {
    if (err.message.toLowerCase().includes("timeout")) {
      return timeoutMsg;
    }
    if (err.message.includes("Network Error") || err.message.includes("Failed to fetch")) {
      return genericMsg;
    }
  }
  return null;
}

/**
 * 2. Identity Sign-In Attempt Status Parser (e.g. needs_client_trust, needs_second_factor)
 */
function parseIdentitySignInStatus(errObj: object): string | null {
  const signInObj = getProperty(errObj, "sign_in") ?? getProperty(errObj, "response") ?? errObj;
  if (typeof signInObj !== "object" || signInObj === null) return null;

  const status = getProperty(signInObj, "status");
  if (typeof status !== "string") return null;

  if (status === "needs_client_trust") {
    return "Verification is required to confirm this device. Please enter the verification code sent to your email.";
  }
  if (status === "needs_second_factor") {
    return "Two-factor verification is required. Please enter the verification code sent to your email or authenticator.";
  }
  if (status === "needs_first_factor") {
    return "Additional verification is required to finish signing in.";
  }
  if (status === "needs_new_password") {
    return "Please set a new password to complete your request.";
  }
  return null;
}

/**
 * 3. Backend API Response Parser (ApiResponse<T>, ProblemDetails, ValidationProblem)
 */
function parseBackendApiResponse(errObj: object, fallback: string): string | null {
  const response = getProperty(errObj, "response");
  const hasAxiosResponse = isRecord(response);
  const data = hasAxiosResponse ? getProperty(response, "data") : errObj;

  const status = hasAxiosResponse
    ? getProperty(response, "status")
    : getProperty(errObj, "status");

  // Do NOT confuse identity provider errors (which carry clerkError/clerkTraceId or array `errors`)
  // with backend ValidationProblem dictionaries.
  const isIdentityProviderPayload =
    getProperty(errObj, "clerkError") === true ||
    typeof getProperty(errObj, "clerkTraceId") === "string" ||
    Array.isArray(getProperty(errObj, "errors"));

  if (!isIdentityProviderPayload && isRecord(data)) {
    // 1. FluentValidation dictionary format: { errors: { Name: ["Requirement Name must be unique."] } }
    const errors = getProperty(data, "errors");
    if (isRecord(errors)) {
      const allMsgs: string[] = [];
      for (const key of Object.keys(errors)) {
        const val = getProperty(errors, key);
        if (Array.isArray(val)) {
          for (const item of val) {
            if (typeof item === "string" && item.trim().length > 0) {
              allMsgs.push(item.trim());
            }
          }
        } else if (typeof val === "string" && val.trim().length > 0) {
          allMsgs.push(val.trim());
        }
      }
      if (allMsgs.length > 0) {
        return sanitizeUserFacingMessage(allMsgs.join(" "), fallback);
      }
    }

    // 2. ApiResponse<T> format: { succeeded: false, message: "..." }
    const message = getProperty(data, "message");
    if (typeof message === "string" && message.trim().length > 0) {
      return sanitizeUserFacingMessage(message, fallback);
    }

    // 3. ProblemDetails detail format: { detail: "..." }
    const detail = getProperty(data, "detail");
    if (typeof detail === "string" && detail.trim().length > 0) {
      return sanitizeUserFacingMessage(detail, fallback);
    }

    // 4. ProblemDetails title (only if not generic title)
    const title = getProperty(data, "title");
    if (
      typeof title === "string" &&
      title.trim().length > 0 &&
      !title.toLowerCase().includes("validation errors occurred") &&
      !title.toLowerCase().includes("bad request") &&
      !title.toLowerCase().includes("internal server error")
    ) {
      return sanitizeUserFacingMessage(title, fallback);
    }
  }

  // HTTP status code fallbacks (even when response body is empty or technical)
  if (typeof status === "number" && !isIdentityProviderPayload) {
    if (status === 403) {
      return "Access Denied: You do not have permission to access this resource or perform this action.";
    }
    if (status === 409) {
      return "A conflict occurred with the current record. Please refresh and try again.";
    }
    if (status === 401) {
      return "Your session has expired. Please sign in again to continue.";
    }
    if (status === 404) {
      return "The requested record could not be found.";
    }
    if (status === 429) {
      return "Too many requests. Please wait a moment before trying again.";
    }
    if (status >= 500) {
      logTechnicalError(`HTTP ${status} backend failure`, errObj);
      return "The service is temporarily unavailable. Please try again in a moment.";
    }
    if (status === 400 && hasAxiosResponse) {
      logTechnicalError("HTTP 400 with empty or unrecognized body", errObj);
      return fallback;
    }
  }

  return null;
}

/**
 * Extracts the first structured identity error record if the payload came from
 * the identity provider SDK (errors[], error, firstFactorVerification.error, or clerkError).
 */
function extractIdentityErrorRecord(errObj: object): {
  isIdentityPayload: boolean;
  code?: string;
} {
  const hasClerkFlag =
    getProperty(errObj, "clerkError") === true ||
    typeof getProperty(errObj, "clerkTraceId") === "string";

  const errors = getProperty(errObj, "errors");
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0];
    if (isRecord(first)) {
      const code = getProperty(first, "code");
      const hasIdentityShape =
        hasClerkFlag ||
        typeof code === "string" ||
        typeof getProperty(first, "longMessage") === "string" ||
        typeof getProperty(first, "long_message") === "string";
      if (hasIdentityShape) {
        return {
          isIdentityPayload: true,
          code: typeof code === "string" ? code : undefined,
        };
      }
    }
  }

  const singleError = getProperty(errObj, "error");
  if (isRecord(singleError)) {
    const code = getProperty(singleError, "code");
    const hasIdentityShape =
      hasClerkFlag ||
      getProperty(singleError, "clerkError") === true ||
      typeof code === "string" ||
      typeof getProperty(singleError, "longMessage") === "string" ||
      typeof getProperty(singleError, "long_message") === "string";
    if (hasIdentityShape) {
      return {
        isIdentityPayload: true,
        code: typeof code === "string" ? code : undefined,
      };
    }
  }

  const firstFactorVerification = getProperty(errObj, "firstFactorVerification");
  if (isRecord(firstFactorVerification)) {
    const verificationErr = getProperty(firstFactorVerification, "error");
    if (isRecord(verificationErr)) {
      const code = getProperty(verificationErr, "code");
      return {
        isIdentityPayload: true,
        code: typeof code === "string" ? code : undefined,
      };
    }
  }

  const directCode = getProperty(errObj, "code");
  if (
    hasClerkFlag ||
    (typeof directCode === "string" && directCode in IDENTITY_ERROR_CODE_MESSAGES)
  ) {
    return {
      isIdentityPayload: true,
      code: typeof directCode === "string" ? directCode : undefined,
    };
  }

  return { isIdentityPayload: false };
}

/**
 * 4. Identity Provider Error Code Parser
 * Maps error codes to confidential, plain user-facing messages.
 * NEVER returns raw provider `longMessage` or `message` directly.
 */
function parseIdentityErrorPayload(errObj: object, fallback: string): string | null {
  const extracted = extractIdentityErrorRecord(errObj);
  if (!extracted.isIdentityPayload) {
    return null;
  }

  const code = extracted.code;
  if (typeof code === "string" && code.length > 0) {
    const mapped = IDENTITY_ERROR_CODE_MESSAGES[code];
    if (mapped !== undefined) {
      return mapped;
    }
    if (code.toLowerCase().includes("rate_limit")) {
      return "Too many attempts. Please wait a moment and try again.";
    }
  }

  // Unmapped identity error: log full payload for developers, never expose to user
  logTechnicalError("Unmapped identity provider error", errObj);
  return fallback;
}

/**
 * Main Uniform Error Message Parser Function
 */
export const parseApiError = (
  err: unknown,
  defaultFallback = DEFAULT_FALLBACK
): string => {
  if (err === null || err === undefined) {
    return defaultFallback;
  }

  if (typeof err === "string" && err.trim().length > 0) {
    return sanitizeUserFacingMessage(err, defaultFallback);
  }

  // Step 1: Check for Network Connection Failure
  const networkError = parseNetworkError(err);
  if (networkError !== null) return networkError;

  if (typeof err === "object" && err !== null) {
    // Step 2: Check for Identity Sign-In Attempt Status (needs_client_trust, 2FA, etc.)
    const signInStatusError = parseIdentitySignInStatus(err);
    if (signInStatusError !== null) return signInStatusError;

    // Step 3: Check for Identity Provider Error Payload BEFORE raw message fallbacks
    const identityError = parseIdentityErrorPayload(err, defaultFallback);
    if (identityError !== null) return identityError;

    // Step 4: Check for Backend API HTTP Response (ApiResponse / ProblemDetails)
    const backendError = parseBackendApiResponse(err, defaultFallback);
    if (backendError !== null) return backendError;

    // Step 5: Direct object message fallback (strictly sanitized)
    const directMessage = getProperty(err, "message");
    if (typeof directMessage === "string" && directMessage.trim().length > 0) {
      if (directMessage.includes("needs_client_trust")) {
        return "Verification is required to confirm this device. Please enter the verification code sent to your email.";
      }
      return sanitizeUserFacingMessage(directMessage, defaultFallback);
    }
  }

  // Step 6: Standard JS Error instance fallback (strictly sanitized)
  if (err instanceof Error && err.message.trim().length > 0) {
    if (err.message.includes("needs_client_trust")) {
      return "Verification is required to confirm this device. Please enter the verification code sent to your email.";
    }
    return sanitizeUserFacingMessage(err.message, defaultFallback);
  }

  return defaultFallback;
};

/**
 * Convenience parser for authentication screens that guarantees technical/provider
 * errors are logged for developers and replaced with a safe authentication message.
 */
export function parseAuthError(
  err: unknown,
  defaultFallback = DEFAULT_AUTH_FALLBACK
): string {
  logTechnicalError("Authentication flow error", err);
  return parseApiError(err, defaultFallback);
}

/**
 * Async parser for requests made with `responseType: "blob"` (e.g., PDF previews/downloads).
 * When an API returns JSON error payloads with `responseType: "blob"`, Axios stores the body
 * in a `Blob`; this reads and parses it before delegating to `parseApiError`.
 */
export async function parseBlobApiError(
  err: unknown,
  defaultFallback = DEFAULT_FALLBACK
): Promise<string> {
  if (typeof err === "object" && err !== null) {
    const response = getProperty(err, "response");
    if (isRecord(response)) {
      const data = getProperty(response, "data");
      const status = getProperty(response, "status");
      if (typeof data === "object" && data !== null) {
        const textFn = getProperty(data, "text");
        if (typeof textFn === "function") {
          try {
            const rawText: unknown = await Reflect.apply(textFn, data, []);
            if (typeof rawText === "string" && rawText.trim().length > 0) {
              const trimmed = rawText.trim();
              if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
                try {
                  const parsed: unknown = JSON.parse(trimmed);
                  if (isRecord(parsed)) {
                    return parseApiError(
                      { response: { status, data: parsed } },
                      defaultFallback
                    );
                  }
                } catch {
                  // Fall through to standard parser
                }
              }
            }
          } catch {
            // Fall through to standard parser
          }
        }
      }
    }
  }
  return parseApiError(err, defaultFallback);
}
