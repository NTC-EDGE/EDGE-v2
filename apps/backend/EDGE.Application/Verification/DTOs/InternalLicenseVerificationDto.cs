using System;
using System.Collections.Generic;

namespace EDGE.Application.Verification.DTOs;

/// <summary>
/// Compact linked predecessor or successor issuance record in a renewal/modification chain.
/// </summary>
public sealed class IssuedDocumentLineageItemDto
{
    public Guid IssuedDocumentId { get; init; }
    public Guid ApplicationId { get; init; }
    public string Relationship { get; init; } = "Current"; // Previous | Current | RenewedBy
    public string DocumentType { get; init; } = string.Empty;
    public string FormNumber { get; init; } = string.Empty;
    public string? LicenseNumber { get; init; }
    public string IssuingOffice { get; init; } = string.Empty;
    public string? IssuingRegionName { get; init; }
    public DateTime IssueDate { get; init; }
    public DateTime? ExpiryDate { get; init; }
    public string AuthenticityStatus { get; init; } = "Valid";
}

/// <summary>
/// Privacy-safe nationwide issued-authorization verification record for internal NTC officers.
/// Exposes official issuance, authenticity, regional origin, and technical authorization details
/// without exposing private contact details or unrelated applications from other regions.
/// </summary>
public sealed class InternalLicenseVerificationItemDto
{
    public Guid IssuedDocumentId { get; init; }
    public Guid ApplicationId { get; init; }
    public string AuthenticityStatus { get; init; } = "Valid"; // Valid | Expired | Cancelled
    public bool IsValid { get; init; }
    public string StatusMessage { get; init; } = string.Empty;

    public string DocumentType { get; init; } = string.Empty;
    public string PrimaryNumberLabel { get; init; } = "Control No.";
    public string? ServiceName { get; init; }
    public string? ServiceCode { get; init; }
    public string? ServiceCategory { get; init; }
    public string? ServiceVariantName { get; init; }

    public string FormNumber { get; init; } = string.Empty;
    public string? LicenseNumber { get; init; }
    public string? CallSign { get; init; }
    public string? StationClass { get; init; }
    public string? FrequencyBand { get; init; }

    public string GranteeName { get; init; } = string.Empty;
    public string ApplicantType { get; init; } = "Individual"; // Individual | Company

    public Guid IssuingTenantId { get; init; }
    public Guid? IssuingRegionId { get; init; }
    public string IssuingRegionName { get; init; } = string.Empty;
    public string? IssuingRegionCode { get; init; }
    public string IssuingOffice { get; init; } = string.Empty;
    public bool IsCrossRegion { get; init; }

    public DateTime IssueDate { get; init; }
    public DateTime? ExpiryDate { get; init; }
    public int? DaysUntilExpiry { get; init; }

    public string? OfficialReceiptNumber { get; init; }
    public string? QrVerificationCode { get; init; }
    public string? IssuedByStaffName { get; init; }
    public string? OriginalEvaluatorName { get; init; }
    public string? ApplicationReferenceNumber { get; init; }

    public List<IssuedDocumentLineageItemDto> RenewalChain { get; init; } = new();
}

/// <summary>
/// Paginated nationwide verification search result returned to authorized internal officers.
/// </summary>
public sealed class InternalLicenseVerificationSearchResultDto
{
    public string Query { get; init; } = string.Empty;
    public string? DetectedQrCode { get; init; }
    public int TotalCount { get; init; }
    public int Page { get; init; }
    public int PageSize { get; init; }
    public int TotalPages { get; init; }
    public bool HasPreviousPage { get; init; }
    public bool HasNextPage { get; init; }
    public DateTime VerifiedAtUtc { get; init; } = DateTime.UtcNow;
    public List<InternalLicenseVerificationItemDto> Items { get; init; } = new();
}
