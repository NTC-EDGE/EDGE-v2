using System;
using System.Collections.Generic;
using EDGE.Application.Applicants.Dtos;

namespace EDGE.Application.Applications.Dtos;

public class ApplicationSummaryDto
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public string? ApplicationNumber { get; set; }
    public string? ReferenceNumber { get; set; }
    public string Status { get; set; } = string.Empty;
    public string Intent { get; set; } = "Regular";
    public string QueueTab { get; set; } = "activity";
    public string SubmissionMode { get; set; } = string.Empty;
    public string? Office { get; set; }
    public string? Remarks { get; set; }
    public bool IsGuest { get; set; }
    public bool IsPinned { get; set; }
    public bool IsArchived { get; set; }
    public DateTime? AssessedAt { get; set; }
    public DateTime? ConvertedToRegularAt { get; set; }
    public int AssessmentVersion { get; set; } = 1;
    public string? AssessmentRemarks { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? LastModifiedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }

    public Guid? ServiceId { get; set; }
    public string? ServiceName { get; set; }
    public string? ServiceCategory { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceVariantName { get; set; }
    public string? ServiceVariantType { get; set; }
    public Guid? SecondaryServiceVariantId { get; set; }
    public string? SecondaryServiceVariantName { get; set; }
    public bool IncludeModification { get; set; }
    public bool IncludeDuplicate { get; set; }
    public string? CombinationLabel { get; set; }
    public string? ArtaProcessingTier { get; set; }
    public string? Element { get; set; }

    public string? OfficialReceiptNumber { get; set; }
    public string? SoaNumber { get; set; }
    public decimal? AmountPaid { get; set; }
    public DateTime? PaidAt { get; set; }
    public decimal? TotalAmountDue { get; set; }

    public string? PaymentMethod { get; set; }
    public string? CheckNumber { get; set; }
    public string? CheckName { get; set; }
    public string? CheckBank { get; set; }
    public DateTime? CheckDate { get; set; }
    public string? PayorName { get; set; }
    public string? PaymentRemarks { get; set; }
    public Guid? OrderOfPaymentId { get; set; }
    public string? OpNumber { get; set; }
    public string? OpStatus { get; set; }

    public string? EvaluatingOfficer { get; set; }
    public Guid? EvaluatingOfficerId { get; set; }
    public string? AccountingOfficer { get; set; }
    public Guid? AccountingOfficerId { get; set; }
    public string? CashierOfficer { get; set; }
    public Guid? CashierOfficerId { get; set; }
    public string? IssuingOfficer { get; set; }
    public Guid? IssuingOfficerId { get; set; }
    public string? AssignedOfficerName { get; set; }
    public string? AssignedOfficerRole { get; set; }
    public List<ApplicationHistoryDto> Histories { get; set; } = new();

    public FilingUserSummaryDto? FilingUser { get; set; }
    public List<ServiceSummaryDto> Services { get; set; } = new();
    public List<ApplicantSummaryDto> Applicants { get; set; } = new();

    // Renewal link and status
    public Guid? RenewedFromApplicationId { get; set; }
    public bool HasActiveRenewal { get; set; }
    public Guid? ActiveRenewalApplicationId { get; set; }
    public string? ActiveRenewalReferenceNumber { get; set; }

    // Issued document details & post-payment issuance approval summary
    public string? IssuanceApprovalStage { get; set; }
    public Guid? IssuanceEndorsedToUserId { get; set; }
    public string? IssuanceEndorsedToName { get; set; }
    public string? IssuanceEndorsedToRole { get; set; }
    public OfficerHandoffRemarkDto? LatestOfficerHandoff { get; set; }
    public List<IssuedDocumentDetailSummaryDto> IssuedDocumentDetails { get; set; } = new();
}

public class FilingUserSummaryDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string AccountType { get; set; } = "Individual";
    public CompanyDetailDto? Company { get; set; }
}

public class ServiceSummaryDto
{
    public Guid Id { get; set; }
    public Guid? ApplicantId { get; set; }
    public Guid? ServiceId { get; set; }
    public string? ServiceName { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceVariantName { get; set; }
    public string? ApplicationType { get; set; }
    public string? Element { get; set; }
    public Guid? SubmissionId { get; set; }
}

public class ApplicantSummaryDto
{
    public Guid Id { get; set; }
    public Guid? ServiceId { get; set; }
    public string? ServiceName { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceVariantName { get; set; }
    public Guid? SecondaryServiceVariantId { get; set; }
    public string? SecondaryServiceVariantName { get; set; }
    public bool IncludeModification { get; set; }
    public bool IncludeDuplicate { get; set; }
    public string? CombinationLabel { get; set; }
    public string? ApplicationType { get; set; }
    public string? Element { get; set; }
    public Guid? SubmissionId { get; set; }
    public string ApplicantType { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public CompanyDetailDto? Company { get; set; }
}

public class IssuedDocumentDetailSummaryDto
{
    public Guid Id { get; set; }
    public Guid ApplicationId { get; set; }
    public Guid? ApplicantId { get; set; }
    public string DocumentType { get; set; } = string.Empty;
    public string FormNumber { get; set; } = string.Empty;
    public string? LicenseNumber { get; set; }
    public string? CallSign { get; set; }
    public string? StationClass { get; set; }
    public string? FrequencyBand { get; set; }
    public DateTime IssueDate { get; set; }
    public DateTime? ExpiryDate { get; set; }
    public Guid? OriginalEvaluatorUserId { get; set; }
    public string? OriginalEvaluatorName { get; set; }
    public Guid? IssuedByUserId { get; set; }
    public string IssuedByStaffName { get; set; } = string.Empty;
    public bool IsAlternateIssuer { get; set; } = false;
    public string? OfficialReceiptNumber { get; set; }
    public string? QrVerificationCode { get; set; }
    public string? DocumentFileUrl { get; set; }
    public Guid? ServiceNoteId { get; set; }
    public string? ServiceNotes { get; set; }
    public bool IsServiceNotesLocked { get; set; }
    public string? Remarks { get; set; }
    public string ApprovalStage { get; set; } = "Released";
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
}
