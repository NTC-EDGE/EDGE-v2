using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

public class ServicePrerequisiteVisibilityDto
{
    public List<Guid> HiddenServiceIds { get; set; } = new();
    public List<Guid> HiddenVariantIds { get; set; } = new();
    public List<Guid> HiddenRequirementIds { get; set; } = new();
    public List<Guid> HiddenNoteIds { get; set; } = new();
}

public class ClientServiceVisibilitySummaryDto
{
    public List<Guid> GloballyHiddenServiceIds { get; set; } = new();
    public Dictionary<Guid, ServicePrerequisiteVisibilityDto> TenantVisibilityMap { get; set; } = new();
    public Dictionary<Guid, bool> TenantCombinationApplicationsMap { get; set; } = new();
    public Dictionary<Guid, bool> TenantAssessmentApplicationsMap { get; set; } = new();
}

public static class SoaApprovalSignatoryModes
{
    public const string ApprovingOfficer = "ApprovingOfficer";
    public const string RegionalDirector = "RegionalDirector";
    public const string ChiefEod = "ChiefEod";

    public static readonly string[] All =
    {
        ApprovingOfficer,
        RegionalDirector,
        ChiefEod
    };

    public static bool IsValid(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return false;
        var trimmed = value.Trim();
        return string.Equals(trimmed, ApprovingOfficer, StringComparison.OrdinalIgnoreCase)
            || string.Equals(trimmed, RegionalDirector, StringComparison.OrdinalIgnoreCase)
            || string.Equals(trimmed, ChiefEod, StringComparison.OrdinalIgnoreCase);
    }

    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return ApprovingOfficer;
        var trimmed = value.Trim();
        if (string.Equals(trimmed, RegionalDirector, StringComparison.OrdinalIgnoreCase)) return RegionalDirector;
        if (string.Equals(trimmed, ChiefEod, StringComparison.OrdinalIgnoreCase)) return ChiefEod;
        return ApprovingOfficer;
    }
}

public class ReportSignatoriesDto
{
    public string CommissionerName { get; set; } = string.Empty;
    public string CommissionerTitle { get; set; } = "Commissioner";
    public string RegionalDirectorName { get; set; } = string.Empty;
    public string RegionalDirectorTitle { get; set; } = "Regional Director";
    public string ChiefEodName { get; set; } = string.Empty;
    public string ChiefEodTitle { get; set; } = "Chief, Enforcement & Operations Division";
    public string RegionalAccountantName { get; set; } = string.Empty;
    public string RegionalAccountantTitle { get; set; } = "Regional Accountant III";
    public string CollectingOfficerName { get; set; } = string.Empty;
    public string CollectingOfficerTitle { get; set; } = "Collecting Officer / Regional Cashier III";
    public string MisOfficerName { get; set; } = string.Empty;
    public string MisOfficerTitle { get; set; } = "MIS / Planning Officer";
    public string ExamProctorName { get; set; } = string.Empty;
    public string ExamProctorTitle { get; set; } = "Authorized Examination Proctor";
}

public class RegionalConfigurationDto
{
    public Guid TenantId { get; set; }
    public Guid? RegionId { get; set; }
    public string TenantCode { get; set; } = string.Empty;
    public string TenantName { get; set; } = string.Empty;
    public string RcCodeSoa { get; set; } = string.Empty;
    public string RcCodeOp { get; set; } = string.Empty;
    public string FundCluster { get; set; } = "01";
    public string MfoPapCode { get; set; } = string.Empty;
    public string RequestAndComplaintRouting { get; set; } = "DirectToLegal";
    public string SupportEmail { get; set; } = string.Empty;
    public string SupportPhone { get; set; } = string.Empty;
    public bool AllowManualSoaNumber { get; set; }
    public bool AllowManualOpNumber { get; set; }
    public bool EnableInternalEmailNotifications { get; set; } = true;
    public bool AllowCrossFieldOfficeCashier { get; set; }
    public bool AllowCrossFieldOfficeAccountant { get; set; }
    public bool RequireFeedbackBeforeRelease { get; set; } = true;
    public bool AllowSystemAdminDataVisibility { get; set; } = true;
    public bool AllowCombinationApplications { get; set; } = false;
    public bool AllowAssessmentApplications { get; set; } = true;
    public bool ChargeDuplicateFeeOnCombinedRenewal { get; set; } = true;
    public bool RequireIssuanceApprovalChain { get; set; } = false;
    public bool ReturnToEvaluatorAfterRdApproval { get; set; } = true;
    public List<string> EndorsementOnlyEvaluationRoles { get; set; } = new()
    {
        "regional_director",
        "chief_eod",
        "legal"
    };
    public string SoaApprovalSignatoryMode { get; set; } = SoaApprovalSignatoryModes.ApprovingOfficer;
    public ReportSignatoriesDto? ReportSignatories { get; set; }
}

public interface IRegionalConfigurationService
{
    Task<RegionalConfigurationDto> GetConfigurationAsync(Guid tenantId, CancellationToken cancellationToken = default);
    Task<RegionalConfigurationDto> UpdateConfigurationAsync(RegionalConfigurationDto dto, CancellationToken cancellationToken = default);
    Task<RegionalConfigurationDto> UpdateNumberingModeAsync(
        Guid tenantId,
        bool allowManualSoaNumber,
        bool allowManualOpNumber,
        string? rcCodeSoa = null,
        string? rcCodeOp = null,
        CancellationToken cancellationToken = default);
    Task<ServicePrerequisiteVisibilityDto> GetServiceVisibilityAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default);
    Task<ServicePrerequisiteVisibilityDto> UpdateServiceVisibilityAsync(
        Guid tenantId,
        ServicePrerequisiteVisibilityDto visibility,
        CancellationToken cancellationToken = default);
    Task<ClientServiceVisibilitySummaryDto> GetClientServiceVisibilitySummaryAsync(
        CancellationToken cancellationToken = default);
    Task<bool> IsSystemAdminDataVisibleAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default);
    Task<HashSet<Guid>> GetSystemAdminHiddenTenantIdsAsync(
        CancellationToken cancellationToken = default);
}
