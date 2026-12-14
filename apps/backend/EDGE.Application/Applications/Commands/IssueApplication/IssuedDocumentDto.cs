using System;

namespace EDGE.Application.Applications.Commands.IssueApplication;

public record IssuedDocumentDto
{
    public Guid Id { get; init; }
    public Guid ApplicationId { get; init; }
    public Guid? ApplicantId { get; init; }
    public string DocumentType { get; init; } = "Certificate";
    public string FormNumber { get; init; } = string.Empty;
    public string? LicenseNumber { get; init; }
    public string? CallSign { get; init; }
    public string? StationClass { get; init; }
    public string? FrequencyBand { get; init; }
    public DateTime IssueDate { get; init; }
    public DateTime? ExpiryDate { get; init; }
    public string IssuedByStaffName { get; init; } = string.Empty;
    public string? OriginalEvaluatorName { get; init; }
    public bool IsAlternateIssuer { get; init; }
    public string? OfficialReceiptNumber { get; init; }
    public string? QrVerificationCode { get; init; }
    public string? DocumentFileUrl { get; init; }
    public string? Remarks { get; init; }
    public string ApprovalStage { get; init; } = "Released";
    public Guid? PreparedByUserId { get; init; }
    public string? PreparedByStaffName { get; init; }
    public DateTime? PreparedAt { get; init; }
    public Guid? EndorsedToUserId { get; init; }
    public string? EndorsedToName { get; init; }
    public string? EndorsedToRole { get; init; }
    public Guid? ChiefApprovedByUserId { get; init; }
    public string? ChiefApprovedByName { get; init; }
    public DateTime? ChiefApprovedAt { get; init; }
    public Guid? RdApprovedByUserId { get; init; }
    public string? RdApprovedByName { get; init; }
    public DateTime? RdApprovedAt { get; init; }
    public string? IssuanceReturnRemarks { get; init; }
}
