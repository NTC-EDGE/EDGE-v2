using System;
using EDGE.Domain.Common;
using EDGE.Domain.Enums;

namespace EDGE.Domain.Entities;

public class IssuedDocumentDetail : AuditableEntity
{
    public Guid ApplicationId { get; set; }
    public Application? Application { get; set; }

    public Guid? ApplicantId { get; set; }
    public Applicant? Applicant { get; set; }

    public string DocumentType { get; set; } = "Certificate"; // Certificate | License | Permit | Accreditation
    public string FormNumber { get; set; } = string.Empty;
    public string? LicenseNumber { get; set; }
    public string? CallSign { get; set; }
    public string? StationClass { get; set; }
    public string? FrequencyBand { get; set; }

    public DateTime IssueDate { get; set; } = DateTime.UtcNow;
    public DateTime? ExpiryDate { get; set; }

    // Multi-Evaluator / Regional Pool tracking
    public Guid? OriginalEvaluatorUserId { get; set; }
    public string? OriginalEvaluatorName { get; set; }
    public Guid? IssuedByUserId { get; set; }
    public string IssuedByStaffName { get; set; } = string.Empty;
    public bool IsAlternateIssuer { get; set; } = false;

    // Post-payment regional issuance approval workflow tracking
    public IssuanceApprovalStage ApprovalStage { get; set; } = IssuanceApprovalStage.Released;
    public Guid? PreparedByUserId { get; set; }
    public string? PreparedByStaffName { get; set; }
    public DateTime? PreparedAt { get; set; }
    public Guid? EndorsedToUserId { get; set; }
    public string? EndorsedToName { get; set; }
    public string? EndorsedToRole { get; set; }
    public Guid? ChiefApprovedByUserId { get; set; }
    public string? ChiefApprovedByName { get; set; }
    public DateTime? ChiefApprovedAt { get; set; }
    public Guid? RdApprovedByUserId { get; set; }
    public string? RdApprovedByName { get; set; }
    public DateTime? RdApprovedAt { get; set; }
    public string? IssuanceReturnRemarks { get; set; }

    // Financial cross-reference & verification
    public string? OfficialReceiptNumber { get; set; }
    public string? QrVerificationCode { get; set; }
    public string? DocumentFileUrl { get; set; }
    public Guid? ServiceNoteId { get; set; }
    public ServiceNote? ServiceNote { get; set; }
    public string? ServiceNotes { get; set; }
    public bool IsServiceNotesLocked { get; set; }
    public string? Remarks { get; set; }
}
