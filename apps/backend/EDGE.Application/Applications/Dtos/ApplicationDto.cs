using System;
using System.Collections.Generic;
using EDGE.Application.Applicants.Dtos;

namespace EDGE.Application.Applications.Dtos;

public class ApplicationDto
{
    public Guid Id { get; set; }
    public Guid TenantId { get; set; }
    public Guid? ScheduleId { get; set; }
    public string? ScheduleVenue { get; set; }
    public DateTime? ScheduleStartDate { get; set; }
    public DateTime? ScheduleEndDate { get; set; }
    public string? ScheduleStartTime { get; set; }
    public string? ScheduleEndTime { get; set; }
    public Guid? RegionId { get; set; }
    public string? Office { get; set; }
    public string? ApplicationNumber { get; set; }
    public string? ReferenceNumber { get; set; }
    public string Status { get; set; } = string.Empty;
    public string Intent { get; set; } = "Regular";
    public string QueueTab { get; set; } = "activity";
    public string SubmissionMode { get; set; } = string.Empty;
    public string? DataEntryMethod { get; set; }
    public string? Remarks { get; set; }
    public Guid? ServiceNoteId { get; set; }
    public string? ServiceNotes { get; set; }
    public string? DefaultServiceNotes { get; set; }
    public bool IsServiceNotesLocked { get; set; }
    public OfficerHandoffRemarkDto? LatestOfficerHandoff { get; set; }
    public Guid? UserId { get; set; }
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
    public Guid? ServiceCategoryId { get; set; }
    public string? ServiceCategory { get; set; }
    public string? ServiceCategoryName { get; set; }
    public string? ServiceCategoryCode { get; set; }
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
    public List<string> OrNumbers { get; set; } = new();
    public decimal? AmountPaid { get; set; }
    public DateTime? PaidAt { get; set; }
    public string? EvaluatingOfficer { get; set; }
    public Guid? EvaluatingOfficerId { get; set; }
    public string? AccountingOfficer { get; set; }
    public Guid? AccountingOfficerId { get; set; }
    public string? CashierOfficer { get; set; }
    public Guid? CashierOfficerId { get; set; }
    public string? IssuingOfficer { get; set; }
    public Guid? IssuingOfficerId { get; set; }

    public FilingUserDto? FilingUser { get; set; }

    public List<ApplicationServiceDto> Services { get; set; } = new();
    public List<ApplicantDto> Applicants { get; set; } = new();
    public List<ApplicationRequirementDto> Requirements { get; set; } = new();
    public List<FormSubmissionSummaryDto> FormSubmissions { get; set; } = new();
    
    public List<StatementOfAccountDto> StatementsOfAccount { get; set; } = new();
    public List<OrderOfPaymentDto> OrdersOfPayment { get; set; } = new();
    public List<ApplicationHistoryDto> Histories { get; set; } = new();
    public List<CorrectionAuditTrailDto> CorrectionAuditTrails { get; set; } = new();
    public Guid? RenewedFromApplicationId { get; set; }
    public PriorLicenseSummaryDto? PriorLicenseSummary { get; set; }
    public bool HasActiveRenewal { get; set; }
    public Guid? ActiveRenewalApplicationId { get; set; }
    public string? ActiveRenewalReferenceNumber { get; set; }
    public Guid? ModificationVariantId { get; set; }
    public bool CanApplyForModification { get; set; }
    public string? IssuanceApprovalStage { get; set; }
    public Guid? IssuanceEndorsedToUserId { get; set; }
    public string? IssuanceEndorsedToName { get; set; }
    public string? IssuanceEndorsedToRole { get; set; }
    public string? IssuancePreparedByName { get; set; }
    public string? IssuanceChiefApprovedByName { get; set; }
    public DateTime? IssuanceChiefApprovedAt { get; set; }
    public string? IssuanceRdApprovedByName { get; set; }
    public DateTime? IssuanceRdApprovedAt { get; set; }
    public string? IssuanceReturnRemarks { get; set; }
    public List<IssuedDocumentDetailSummaryDto> IssuedDocumentDetails { get; set; } = new();
}

public class FilingUserDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string AccountType { get; set; } = "Individual";
    public CompanyDetailDto? Company { get; set; }
}

public class PriorLicenseSummaryDto
{
    public Guid ApplicationId { get; set; }
    public string? ReferenceNumber { get; set; }
    public string? IssuingRegionName { get; set; }
    public string? LicenseNumber { get; set; }
    public string? DocumentType { get; set; }
    public string? ServiceName { get; set; }
    public string? CallSign { get; set; }
    public DateTime? IssueDate { get; set; }
    public DateTime? ExpiryDate { get; set; }
    public string? Status { get; set; }
}

public class ApplicationServiceDto
{
    public Guid Id { get; set; }
    public Guid? ApplicantId { get; set; }
    public Guid? ServiceId { get; set; }
    public string? ServiceName { get; set; }
    public string? ServiceCategory { get; set; }
    public Guid? ServiceVariantId { get; set; }
    public string? ServiceVariantName { get; set; }
    public Guid? SecondaryServiceVariantId { get; set; }
    public string? SecondaryServiceVariantName { get; set; }
    public bool IncludeModification { get; set; }
    public bool IncludeDuplicate { get; set; }
    public string? CombinationLabel { get; set; }
    public string? ArtaProcessingTier { get; set; }
    public string? ApplicationType { get; set; }
    public string? Element { get; set; }
    public Guid? SubmissionId { get; set; }
}

public class ApplicationRequirementDto
{
    public Guid Id { get; set; }
    public Guid ApplicantId { get; set; }
    public Guid? ApplicationServiceId { get; set; }
    public Guid RequirementId { get; set; }
    public string? RequirementName { get; set; }
    public Guid? ServiceVariantRequirementId { get; set; }
    public Guid? StoredFileId { get; set; }
    public string? FileName { get; set; }
    public string? ContentType { get; set; }
    public long? FileSizeBytes { get; set; }
    public string Url { get; set; } = string.Empty;
    public bool IsApproved { get; set; }
}

