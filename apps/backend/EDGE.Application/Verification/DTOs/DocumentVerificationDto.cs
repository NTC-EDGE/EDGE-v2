using System;

namespace EDGE.Application.Verification.DTOs;

/// <summary>
/// Privacy-safe public document authenticity verification response (RA 10173 compliant).
/// Never exposes personal home address, birth date, phone number, or email address.
/// </summary>
public sealed class DocumentVerificationDto
{
    public bool IsValid { get; init; }
    public string Status { get; init; } = "NotFound"; // Valid | Expired | Cancelled | Pending | NotFound
    public string StatusMessage { get; init; } = string.Empty;
    public string DocumentCategory { get; init; } = "Unknown"; // IssuedDocument | OfficialReceipt | StatementOfAccount | OrderOfPayment | Unknown
    public string DocumentType { get; init; } = string.Empty;
    public string VerificationCode { get; init; } = string.Empty;
    public string? ControlNumber { get; init; }
    public string? LicenseNumber { get; init; }
    public string? CallSign { get; init; }
    public string? StationClass { get; init; }
    public string? GranteeName { get; init; }
    public string? IssuingOffice { get; init; }
    public DateTime? IssueDate { get; init; }
    public DateTime? ExpiryDate { get; init; }
    public string? OfficialReceiptNumber { get; init; }
    public decimal? Amount { get; init; }
    public DateTime VerifiedAtUtc { get; init; } = DateTime.UtcNow;
}
