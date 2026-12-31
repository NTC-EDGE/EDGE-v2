import { describe, expect, it } from "bun:test";
import {
  containsTechnicalErrorDetail,
  parseApiError,
  parseAuthError,
  parseBlobApiError,
  sanitizeUserFacingMessage,
} from "./apiErrorService";
import {
  isValidGuidString,
  sanitizeIssuedDocumentPdfParams,
} from "./applicationService";

describe("apiErrorService confidentiality & sanitization", () => {
  it("prioritizes friendly code mapping over raw Clerk longMessage/message", () => {
    const clerkErr = {
      clerkError: true,
      errors: [
        {
          code: "strategy_for_user_invalid",
          message: "Verification strategy is not valid for this account",
          longMessage: "The verification strategy is not valid for this account in Clerk.",
        },
      ],
    };

    const result = parseApiError(clerkErr);
    expect(result).not.toContain("Clerk");
    expect(result).not.toContain("strategy");
    expect(result).toContain("sign-in method is not available");
  });

  it("masks unmapped Clerk error payloads instead of showing raw longMessage", () => {
    const unmappedClerkErr = {
      clerkError: true,
      clerkTraceId: "trace_123",
      errors: [
        {
          code: "some_internal_clerk_error",
          message: "Clerk: Internal instance mismatch on pk_test_xyz",
          longMessage: "Clerk backend API rejected client_uat header.",
        },
      ],
    };

    const fallback = "Unable to sign in right now. Please try again.";
    const result = parseApiError(unmappedClerkErr, fallback);
    expect(result).toBe(fallback);
    expect(result.toLowerCase()).not.toContain("clerk");
  });

  it("removes 'Clerk' from needs_client_trust status messages", () => {
    const statusErr = {
      sign_in: {
        status: "needs_client_trust",
        identifier: "user@example.com",
      },
    };
    const result = parseApiError(statusErr);
    expect(result.toLowerCase()).not.toContain("clerk");
    expect(result.toLowerCase()).toContain("verification is required");
  });

  it("maps common Clerk auth codes cleanly", () => {
    expect(
      parseApiError({ errors: [{ code: "form_password_incorrect", message: "raw" }] })
    ).toBe("Incorrect email or password. Please try again.");

    expect(
      parseApiError({ errors: [{ code: "form_code_incorrect", message: "raw" }] })
    ).toBe("The verification code is incorrect. Please check and try again.");

    expect(
      parseApiError({ errors: [{ code: "verification_expired", message: "raw" }] })
    ).toBe("Your verification code has expired. Please request a new code.");

    expect(
      parseApiError({ errors: [{ code: "form_identifier_exists", message: "raw" }] })
    ).toBe("An account with this email address already exists. Please sign in instead.");

    expect(
      parseApiError({ errors: [{ code: "too_many_requests", message: "raw" }] })
    ).toBe("Too many attempts. Please wait a moment and try again.");
  });

  it("masks Axios 500, JS runtime errors, and internal backend infrastructure errors", () => {
    const fallback = "Something went wrong. Please try again.";

    expect(
      parseApiError(
        { isAxiosError: true, message: "Request failed with status code 500", response: { status: 500, data: {} } },
        fallback
      )
    ).toBe("The service is temporarily unavailable. Please try again in a moment.");

    expect(
      parseApiError(new TypeError("Cannot read properties of undefined (reading 'status')"), fallback)
    ).toBe(fallback);

    expect(
      parseApiError(new Error("Clerk create user failed: 422 Unprocessable Entity"), fallback)
    ).toBe(fallback);

    expect(
      parseApiError(new Error("Cloudflare R2 configuration is incomplete."), fallback)
    ).toBe(fallback);

    expect(
      parseApiError(new Error("Sign-in incomplete: status is needs_second_factor"), fallback)
    ).toBe(fallback);

    expect(
      parseApiError(new Error("[EDGE API] Server currently unreachable. Automated retries paused."), fallback)
    ).toBe(fallback);

    expect(
      parseApiError(new Error("Invalid file format (Parameter 'fileBytes')"), fallback)
    ).toBe(fallback);
  });

  it("preserves clean business validation messages from backend API responses", () => {
    const backendValidationErr = {
      response: {
        status: 400,
        data: {
          errors: {
            Name: ["Requirement Name must be unique."],
          },
        },
      },
    };
    expect(parseApiError(backendValidationErr)).toBe("Requirement Name must be unique.");

    const backendMessageErr = {
      response: {
        status: 400,
        data: {
          succeeded: false,
          message: "This application has already been approved.",
        },
      },
    };
    expect(parseApiError(backendMessageErr)).toBe("This application has already been approved.");
  });

  it("identifies technical strings via containsTechnicalErrorDetail and sanitizeUserFacingMessage", () => {
    expect(containsTechnicalErrorDetail("EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY missing")).toBe(true);
    expect(containsTechnicalErrorDetail("Port 465 is not supported by .NET SmtpClient.")).toBe(true);
    expect(containsTechnicalErrorDetail("Please enter a valid email address.")).toBe(false);
    // Civil-service job titles or emails containing "clerk" must not be falsely masked
    expect(
      containsTechnicalErrorDetail("An account with the email address 'clerk@ntc.gov.ph' already exists.")
    ).toBe(false);
    expect(containsTechnicalErrorDetail("Clerk requires device trust verification.")).toBe(true);

    expect(
      sanitizeUserFacingMessage("Failed to read parameter \"CreateFieldOfficeCommand\"", "Fallback")
    ).toBe("Invalid request payload. Please check your inputs and try again.");

    expect(parseAuthError({ clerkError: true, message: "Clerk: broken" }, "Auth failed")).toBe(
      "Auth failed"
    );
  });

  it("parses JSON error payloads wrapped in a Blob response from PDF preview endpoints", async () => {
    const jsonPayload = JSON.stringify({
      code: "DOCUMENT_NOT_YET_ISSUED",
      message: "Your official license or permit is still being prepared.",
    });
    const fakeBlob = new Blob([jsonPayload], { type: "application/json" });
    const err = {
      response: {
        status: 409,
        data: fakeBlob,
      },
    };

    const parsed = await parseBlobApiError(err, "Fallback PDF error");
    expect(parsed).toBe("Your official license or permit is still being prepared.");
  });

  it("omits non-GUID applicantId values when sanitizing issued-document PDF query params", () => {
    expect(isValidGuidString("app-0")).toBe(false);
    expect(isValidGuidString("")).toBe(false);
    expect(isValidGuidString("50000000-0000-0000-0000-000000000073")).toBe(true);

    const sanitizedInvalid = sanitizeIssuedDocumentPdfParams({
      formNumber: " NTC-R07-2026-001 ",
      documentType: "License",
      applicantId: "app-0",
      callSign: "DW7NTC",
      stationClass: "FX",
      frequencyBand: "145.500 MHz",
    });
    expect(sanitizedInvalid).toEqual({
      formNumber: "NTC-R07-2026-001",
      documentType: "License",
      callSign: "DW7NTC",
      stationClass: "FX",
      frequencyBand: "145.500 MHz",
    });

    const sanitizedValid = sanitizeIssuedDocumentPdfParams({
      applicantId: "50000000-0000-0000-0000-000000000073",
    });
    expect(sanitizedValid).toEqual({
      applicantId: "50000000-0000-0000-0000-000000000073",
    });
  });
});
