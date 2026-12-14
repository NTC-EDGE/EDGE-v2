using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

public enum IssuedDocumentReleaseDecision
{
    Allowed = 0,
    NotFoundUnissued = 1,
    DocumentNotYetIssuedForClient = 2,
    FeedbackRequired = 3
}

public sealed record IssuedDocumentReleaseGateResult(
    IssuedDocumentReleaseDecision Decision,
    string? ErrorCode = null,
    string? ErrorMessage = null);

/// <summary>
/// Authoritative pre-release guard for official license, permit, and certificate PDFs.
/// Ensures non-staff clients cannot prematurely download drafts while still in <see cref="ApplicationStatus.ForIssuance"/>
/// and enforces RA 11032 ARTA CSM completion before release when enabled by the tenant.
/// </summary>
public static class IssuedDocumentReleaseGateHelper
{
    public const string DocumentNotYetIssuedCode = "DOCUMENT_NOT_YET_ISSUED";
    public const string FeedbackRequiredCode = "FEEDBACK_REQUIRED";

    public const string DocumentNotYetIssuedMessage =
        "Your official license or permit is still being prepared by the issuing officer and is not yet available for release.";

    public const string FeedbackRequiredMessage =
        "Please complete the NTC Client Satisfaction Measurement (CSM) feedback form before viewing or downloading your accountable form.";

    public static IssuedDocumentReleaseGateResult EvaluateAccess(
        ApplicationStatus status,
        bool hasExistingIssuedDocs,
        bool isInternalStaff,
        bool requireFeedbackBeforeRelease,
        bool hasSubmittedFeedback)
    {
        // Non-staff clients may ONLY access official accountable forms once the application has been officially released
        // (Completed or Approved) — NEVER while still in ForIssuance even if draft IssuedDocumentDetail rows exist
        // pending Chief of EOD / Regional Director approval.
        bool isReleasedForClient =
            status == ApplicationStatus.Completed ||
            status == ApplicationStatus.Approved;

        bool isActuallyIssuedForStaff =
            hasExistingIssuedDocs ||
            status == ApplicationStatus.Completed ||
            status == ApplicationStatus.Approved;

        if (!isInternalStaff)
        {
            if (!isReleasedForClient)
            {
                return new IssuedDocumentReleaseGateResult(
                    IssuedDocumentReleaseDecision.DocumentNotYetIssuedForClient,
                    DocumentNotYetIssuedCode,
                    DocumentNotYetIssuedMessage);
            }

            if (requireFeedbackBeforeRelease && !hasSubmittedFeedback)
            {
                return new IssuedDocumentReleaseGateResult(
                    IssuedDocumentReleaseDecision.FeedbackRequired,
                    FeedbackRequiredCode,
                    FeedbackRequiredMessage);
            }

            return new IssuedDocumentReleaseGateResult(IssuedDocumentReleaseDecision.Allowed);
        }

        if (!isActuallyIssuedForStaff && status != ApplicationStatus.ForIssuance)
        {
            return new IssuedDocumentReleaseGateResult(
                IssuedDocumentReleaseDecision.NotFoundUnissued,
                DocumentNotYetIssuedCode,
                "No issued document found for this application. The application has not been issued yet.");
        }

        return new IssuedDocumentReleaseGateResult(IssuedDocumentReleaseDecision.Allowed);
    }
}
