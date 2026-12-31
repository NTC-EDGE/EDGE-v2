using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Infrastructure.Services;

public class RegionalConfigurationService : IRegionalConfigurationService
{
    private const string CategoryName = "TenantRegionalConfig";
    private readonly ApplicationDbContext _context;
    private readonly ISystemConfigRepository _systemConfigRepository;
    private readonly IUnitOfWork _unitOfWork;

    public RegionalConfigurationService(
        ApplicationDbContext context,
        ISystemConfigRepository systemConfigRepository,
        IUnitOfWork unitOfWork)
    {
        _context = context;
        _systemConfigRepository = systemConfigRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<RegionalConfigurationDto> GetConfigurationAsync(Guid tenantId, CancellationToken cancellationToken = default)
    {
        Tenant? tenant = null;

        if (tenantId != Guid.Empty)
        {
            tenant = await _context.Tenants.AsNoTracking().Include(t => t.Region).FirstOrDefaultAsync(t => t.Id == tenantId, cancellationToken);
        }

        if (tenant == null)
        {
            tenant = await _context.Tenants.AsNoTracking().Include(t => t.Region).OrderBy(t => t.Code).FirstOrDefaultAsync(cancellationToken);
        }

        var resolvedTenantId = tenant?.Id ?? tenantId;
        var tenantCode = tenant?.Code ?? string.Empty;
        var tenantName = tenant?.Name ?? tenant?.Region?.Name ?? string.Empty;
        var regionId = tenant?.RegionId;

        var cleanCode = ExtractCodeDigits(tenantCode);
        if (string.IsNullOrWhiteSpace(cleanCode)) cleanCode = "00";

        var soaConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:RCCodeSOA", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:RCCodeSOA", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("RCCodeSOA", cancellationToken);

        var opConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:RCCodeOP", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:RCCodeOP", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("RCCodeOP", cancellationToken);

        var fundConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:FundCluster", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:FundCluster", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("FundCluster", cancellationToken);

        var mfoPapConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:MfoPapCode", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:MfoPapCode", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("MfoPapCode", cancellationToken);

        var routingConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:RequestAndComplaintRouting", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:RequestAndComplaintRouting", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("RequestAndComplaintRouting", cancellationToken);

        var emailConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:SupportEmail", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:SupportEmail", cancellationToken);

        var phoneConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:SupportPhone", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:SupportPhone", cancellationToken);

        var allowManualSoaConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowManualSoaNumber", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowManualSoaNumber", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("AllowManualSoaNumber", cancellationToken);

        var allowManualOpConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowManualOpNumber", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowManualOpNumber", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync("AllowManualOpNumber", cancellationToken);

        var enableInternalEmailConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:EnableInternalEmailNotifications", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:EnableInternalEmailNotifications", cancellationToken);

        var allowCrossFieldOfficeCashierConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowCrossFieldOfficeCashier", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowCrossFieldOfficeCashier", cancellationToken);

        var allowCrossFieldOfficeAccountantConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowCrossFieldOfficeAccountant", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowCrossFieldOfficeAccountant", cancellationToken);

        var requireFeedbackBeforeReleaseConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:RequireFeedbackBeforeRelease", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:RequireFeedbackBeforeRelease", cancellationToken);

        var allowSystemAdminDataVisibilityConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowSystemAdminDataVisibility", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowSystemAdminDataVisibility", cancellationToken);

        var allowCombinationApplicationsConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowCombinationApplications", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowCombinationApplications", cancellationToken);

        var allowAssessmentApplicationsConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:AllowAssessmentApplications", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:AllowAssessmentApplications", cancellationToken);

        var chargeDuplicateFeeOnCombinedRenewalConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:ChargeDuplicateFeeOnCombinedRenewal", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:ChargeDuplicateFeeOnCombinedRenewal", cancellationToken);

        var requireIssuanceApprovalChainConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:RequireIssuanceApprovalChain", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:RequireIssuanceApprovalChain", cancellationToken);

        var returnToEvaluatorAfterRdApprovalConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:ReturnToEvaluatorAfterRdApproval", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:ReturnToEvaluatorAfterRdApproval", cancellationToken);

        var endorsementOnlyRolesConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:EndorsementOnlyEvaluationRoles", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:EndorsementOnlyEvaluationRoles", cancellationToken);

        var soaApprovalSignatoryModeConfig = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:SoaApprovalSignatoryMode", cancellationToken)
            ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:SoaApprovalSignatoryMode", cancellationToken);

        var allowManualSoa = bool.TryParse(allowManualSoaConfig?.Value, out var parsedManualSoa) && parsedManualSoa;
        var allowManualOp = bool.TryParse(allowManualOpConfig?.Value, out var parsedManualOp) && parsedManualOp;
        var enableInternalEmail = enableInternalEmailConfig == null
            || !bool.TryParse(enableInternalEmailConfig.Value, out var parsedInternalEmail)
            || parsedInternalEmail;
        var allowCrossFieldOfficeCashier = bool.TryParse(allowCrossFieldOfficeCashierConfig?.Value, out var parsedCrossCashier) && parsedCrossCashier;
        var allowCrossFieldOfficeAccountant = bool.TryParse(allowCrossFieldOfficeAccountantConfig?.Value, out var parsedCrossAccountant) && parsedCrossAccountant;
        var requireFeedbackBeforeRelease = requireFeedbackBeforeReleaseConfig == null
            || !bool.TryParse(requireFeedbackBeforeReleaseConfig.Value, out var parsedRequireFeedback)
            || parsedRequireFeedback;
        var allowSystemAdminDataVisibility = allowSystemAdminDataVisibilityConfig == null
            || !bool.TryParse(allowSystemAdminDataVisibilityConfig.Value, out var parsedAllowSystemAdminVisibility)
            || parsedAllowSystemAdminVisibility;
        var allowCombinationApplications =
            allowCombinationApplicationsConfig != null
            && bool.TryParse(allowCombinationApplicationsConfig.Value, out var parsedAllowCombination)
            && parsedAllowCombination;
        var allowAssessmentApplications = allowAssessmentApplicationsConfig == null
            || !bool.TryParse(allowAssessmentApplicationsConfig.Value, out var parsedAllowAssessment)
            || parsedAllowAssessment;
        var chargeDuplicateFeeOnCombinedRenewal = chargeDuplicateFeeOnCombinedRenewalConfig == null
            || !bool.TryParse(chargeDuplicateFeeOnCombinedRenewalConfig.Value, out var parsedChargeDuplicateFee)
            || parsedChargeDuplicateFee;
        var requireIssuanceApprovalChain =
            requireIssuanceApprovalChainConfig != null
            && bool.TryParse(requireIssuanceApprovalChainConfig.Value, out var parsedRequireIssuanceApprovalChain)
            && parsedRequireIssuanceApprovalChain;
        var returnToEvaluatorAfterRdApproval = returnToEvaluatorAfterRdApprovalConfig == null
            || !bool.TryParse(returnToEvaluatorAfterRdApprovalConfig.Value, out var parsedReturnToEvaluatorAfterRd)
            || parsedReturnToEvaluatorAfterRd;
        var endorsementOnlyEvaluationRoles = endorsementOnlyRolesConfig?.Value == null
            ? await ResolveDefaultEndorsementOnlyEvaluationRolesAsync(resolvedTenantId, cancellationToken)
            : ParseEndorsementOnlyEvaluationRoles(endorsementOnlyRolesConfig.Value);
        var soaApprovalSignatoryMode = SoaApprovalSignatoryModes.Normalize(soaApprovalSignatoryModeConfig?.Value);

        async Task<string> ReadSignatoryAsync(string fieldKey, string defaultValue, bool allowGlobalFallback = false)
        {
            var cfg = await _systemConfigRepository.GetByKeyAsync($"TenantConfig:{resolvedTenantId}:Signatory:{fieldKey}", cancellationToken)
                ?? await _systemConfigRepository.GetByKeyAsync($"RegionalConfig:{cleanCode}:Signatory:{fieldKey}", cancellationToken)
                ?? (allowGlobalFallback
                    ? await _systemConfigRepository.GetByKeyAsync($"GlobalSignatory:{fieldKey}", cancellationToken)
                    : null);
            return !string.IsNullOrWhiteSpace(cfg?.Value) ? cfg.Value.Trim() : defaultValue;
        }

        var signatories = new ReportSignatoriesDto
        {
            CommissionerName = await ReadSignatoryAsync("CommissionerName", string.Empty, allowGlobalFallback: true),
            CommissionerTitle = await ReadSignatoryAsync("CommissionerTitle", "Commissioner", allowGlobalFallback: true),
            RegionalDirectorName = await ReadSignatoryAsync("RegionalDirectorName", string.Empty),
            RegionalDirectorTitle = await ReadSignatoryAsync("RegionalDirectorTitle", "Regional Director"),
            ChiefEodName = await ReadSignatoryAsync("ChiefEodName", string.Empty),
            ChiefEodTitle = await ReadSignatoryAsync("ChiefEodTitle", "Chief, Enforcement & Operations Division"),
            RegionalAccountantName = await ReadSignatoryAsync("RegionalAccountantName", string.Empty),
            RegionalAccountantTitle = await ReadSignatoryAsync("RegionalAccountantTitle", "Regional Accountant III"),
            CollectingOfficerName = await ReadSignatoryAsync("CollectingOfficerName", string.Empty),
            CollectingOfficerTitle = await ReadSignatoryAsync("CollectingOfficerTitle", "Collecting Officer / Regional Cashier III"),
            MisOfficerName = await ReadSignatoryAsync("MisOfficerName", string.Empty),
            MisOfficerTitle = await ReadSignatoryAsync("MisOfficerTitle", "MIS / Planning Officer"),
            ExamProctorName = await ReadSignatoryAsync("ExamProctorName", string.Empty),
            ExamProctorTitle = await ReadSignatoryAsync("ExamProctorTitle", "Authorized Examination Proctor")
        };

        string? mainFieldOfficeEmail = null;
        string? mainFieldOfficePhone = null;
        if (resolvedTenantId != Guid.Empty && (string.IsNullOrWhiteSpace(emailConfig?.Value) || string.IsNullOrWhiteSpace(phoneConfig?.Value)))
        {
            var mainOffice = await _context.FieldOffices
                .AsNoTracking()
                .Where(f => f.TenantId == resolvedTenantId && !f.IsDeleted && f.IsActive)
                .OrderBy(f => f.Category == EDGE.Domain.Enums.FieldOfficeCategory.Main ? 0 : 1)
                .ThenBy(f => f.Name)
                .FirstOrDefaultAsync(cancellationToken);

            mainFieldOfficeEmail = mainOffice?.ContactEmail?.Trim();
            mainFieldOfficePhone = mainOffice?.ContactPhone?.Trim();
        }

        var defaultEmailSlug = tenantCode
            .ToLowerInvariant()
            .Replace("ntc-", "")
            .Replace("ntc", "")
            .Replace(" ", "")
            .Trim('-');
        if (!string.IsNullOrWhiteSpace(defaultEmailSlug) && int.TryParse(defaultEmailSlug, out var numCode))
        {
            defaultEmailSlug = $"region{numCode}";
        }

        return new RegionalConfigurationDto
        {
            TenantId = resolvedTenantId,
            RegionId = regionId,
            TenantCode = tenantCode,
            TenantName = tenantName,
            RcCodeSoa = !string.IsNullOrWhiteSpace(soaConfig?.Value) ? soaConfig.Value : cleanCode,
            RcCodeOp = !string.IsNullOrWhiteSpace(opConfig?.Value) ? opConfig.Value : cleanCode,
            FundCluster = !string.IsNullOrWhiteSpace(fundConfig?.Value) ? fundConfig.Value : "01",
            MfoPapCode = !string.IsNullOrWhiteSpace(mfoPapConfig?.Value) ? mfoPapConfig.Value.Trim() : string.Empty,
            RequestAndComplaintRouting = !string.IsNullOrWhiteSpace(routingConfig?.Value) ? routingConfig.Value : "DirectToLegal",
            SupportEmail = !string.IsNullOrWhiteSpace(emailConfig?.Value)
                ? emailConfig.Value.Trim()
                : (!string.IsNullOrWhiteSpace(mainFieldOfficeEmail)
                    ? mainFieldOfficeEmail
                    : (!string.IsNullOrWhiteSpace(defaultEmailSlug) ? $"{defaultEmailSlug}@ntc.gov.ph" : string.Empty)),
            SupportPhone = !string.IsNullOrWhiteSpace(phoneConfig?.Value)
                ? phoneConfig.Value.Trim()
                : (!string.IsNullOrWhiteSpace(mainFieldOfficePhone)
                    ? mainFieldOfficePhone
                    : string.Empty),
            AllowManualSoaNumber = allowManualSoa,
            AllowManualOpNumber = allowManualOp,
            EnableInternalEmailNotifications = enableInternalEmail,
            AllowCrossFieldOfficeCashier = allowCrossFieldOfficeCashier,
            AllowCrossFieldOfficeAccountant = allowCrossFieldOfficeAccountant,
            RequireFeedbackBeforeRelease = requireFeedbackBeforeRelease,
            AllowSystemAdminDataVisibility = allowSystemAdminDataVisibility,
            AllowCombinationApplications = allowCombinationApplications,
            AllowAssessmentApplications = allowAssessmentApplications,
            ChargeDuplicateFeeOnCombinedRenewal = chargeDuplicateFeeOnCombinedRenewal,
            RequireIssuanceApprovalChain = requireIssuanceApprovalChain,
            ReturnToEvaluatorAfterRdApproval = returnToEvaluatorAfterRdApproval,
            EndorsementOnlyEvaluationRoles = endorsementOnlyEvaluationRoles,
            SoaApprovalSignatoryMode = soaApprovalSignatoryMode,
            ReportSignatories = signatories
        };
    }

    public async Task<RegionalConfigurationDto> UpdateConfigurationAsync(RegionalConfigurationDto dto, CancellationToken cancellationToken = default)
    {
        var tenantId = dto.TenantId;

        // Also persist Tenant.Name / Tenant.Code directly when supplied so Regional Name edits always save reliably (Row 81)
        if (!string.IsNullOrWhiteSpace(dto.TenantName) || !string.IsNullOrWhiteSpace(dto.TenantCode))
        {
            var tenantEntity = await _context.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId && !t.IsDeleted, cancellationToken);
            if (tenantEntity != null)
            {
                bool tenantUpdated = false;
                if (!string.IsNullOrWhiteSpace(dto.TenantName))
                {
                    var trimmedName = dto.TenantName.Trim();
                    if (!string.Equals(tenantEntity.Name, trimmedName, StringComparison.Ordinal))
                    {
                        tenantEntity.Name = trimmedName;
                        tenantUpdated = true;
                    }
                }
                if (!string.IsNullOrWhiteSpace(dto.TenantCode))
                {
                    var trimmedCode = dto.TenantCode.Trim();
                    if (!string.Equals(tenantEntity.Code, trimmedCode, StringComparison.OrdinalIgnoreCase))
                    {
                        tenantEntity.Code = trimmedCode;
                        tenantUpdated = true;
                    }
                }
                if (tenantUpdated)
                {
                    tenantEntity.LastModifiedAt = DateTime.UtcNow;
                }
            }
        }

        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:RCCodeSOA", dto.RcCodeSoa ?? string.Empty, $"Responsibility Center Code for SOA series in tenant {tenantId}", cancellationToken);
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:RCCodeOP", dto.RcCodeOp ?? string.Empty, $"Responsibility Center Code for OP series in tenant {tenantId}", cancellationToken);
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:FundCluster", dto.FundCluster ?? "01", $"Accounting Fund Cluster for tenant {tenantId}", cancellationToken);
        if (dto.MfoPapCode != null)
        {
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:MfoPapCode", dto.MfoPapCode.Trim(), $"MFO / PAP Code for statutory reports in tenant {tenantId}", cancellationToken);
        }
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:RequestAndComplaintRouting", dto.RequestAndComplaintRouting ?? "DirectToLegal", $"Client application routing preference for Requests and Complaints in tenant {tenantId}", cancellationToken);
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowManualSoaNumber", dto.AllowManualSoaNumber.ToString().ToLowerInvariant(), $"Whether manual SOA number entry and editing is allowed for tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowManualOpNumber", dto.AllowManualOpNumber.ToString().ToLowerInvariant(), $"Whether manual OP number entry and editing is allowed for tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:EnableInternalEmailNotifications", dto.EnableInternalEmailNotifications.ToString().ToLowerInvariant(), $"Whether automated email alerts are enabled for internal officers of tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowCrossFieldOfficeCashier", dto.AllowCrossFieldOfficeCashier.ToString().ToLowerInvariant(), $"Whether Cashiers in any field office can access and process pending payments across all field offices in tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowCrossFieldOfficeAccountant", dto.AllowCrossFieldOfficeAccountant.ToString().ToLowerInvariant(), $"Whether Accountants in any field office can access and process applications/billing across all field offices in tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:RequireFeedbackBeforeRelease", dto.RequireFeedbackBeforeRelease.ToString().ToLowerInvariant(), $"Whether applicants must accomplish the NTC Client Satisfaction Measurement (CSM) feedback form before releasing accountable forms in tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowSystemAdminDataVisibility", dto.AllowSystemAdminDataVisibility.ToString().ToLowerInvariant(), $"Whether central System Admins (non-members) are allowed to view operational and transaction data for tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowCombinationApplications", dto.AllowCombinationApplications.ToString().ToLowerInvariant(), $"Whether applicants in tenant {tenantId} may combine multiple transaction actions (e.g., Renewal + Modification + Duplicate) in a single application form; when false, each action must be filed separately", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:AllowAssessmentApplications", dto.AllowAssessmentApplications.ToString().ToLowerInvariant(), $"Whether applicants in tenant {tenantId} are offered Applications for Assessment (For Assessment Only) on the Client Portal; enabled by default", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:ChargeDuplicateFeeOnCombinedRenewal", dto.ChargeDuplicateFeeOnCombinedRenewal.ToString().ToLowerInvariant(), $"Whether statutory Duplicate Copy Fee (P120) is charged alongside Renewal fees on combined Renewal + Duplicate applications for tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:RequireIssuanceApprovalChain", dto.RequireIssuanceApprovalChain.ToString().ToLowerInvariant(), $"Whether post-payment issuance requires multi-step approval (Evaluator draft -> Chief of EOD -> Regional Director -> final release) for tenant {tenantId}", cancellationToken, "Boolean");
        await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:ReturnToEvaluatorAfterRdApproval", dto.ReturnToEvaluatorAfterRdApproval.ToString().ToLowerInvariant(), $"Whether Regional Director issuance approval routes back to the preparing Evaluator for printing and final release in tenant {tenantId}", cancellationToken, "Boolean");
        var normalizedEndorsementOnlyRoles = NormalizeEndorsementOnlyEvaluationRoles(dto.EndorsementOnlyEvaluationRoles);
        await SetOrUpdateConfigAsync(
            $"TenantConfig:{tenantId}:EndorsementOnlyEvaluationRoles",
            JsonSerializer.Serialize(normalizedEndorsementOnlyRoles),
            $"Tenant roles that cannot self-take unclaimed applications for evaluation and may only evaluate when endorsed in tenant {tenantId}",
            cancellationToken,
            "Json");

        if (dto.SupportEmail != null)
        {
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:SupportEmail", dto.SupportEmail.Trim(), $"Support email contact for tenant {tenantId}", cancellationToken);
        }
        if (dto.SupportPhone != null)
        {
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:SupportPhone", dto.SupportPhone.Trim(), $"Support telephone contact for tenant {tenantId}", cancellationToken);
        }

        if (!string.IsNullOrWhiteSpace(dto.SoaApprovalSignatoryMode))
        {
            var normalizedSoaSignatoryMode = SoaApprovalSignatoryModes.Normalize(dto.SoaApprovalSignatoryMode);
            await SetOrUpdateConfigAsync(
                $"TenantConfig:{tenantId}:SoaApprovalSignatoryMode",
                normalizedSoaSignatoryMode,
                $"Default signatory mode printed under Approved By on SOA reports for tenant {tenantId} (report display only; application logs always record the actual approving officer)",
                cancellationToken);
        }

        if (dto.ReportSignatories != null)
        {
            var s = dto.ReportSignatories;
            var trimmedCommissionerName = (s.CommissionerName ?? string.Empty).Trim();
            var resolvedCommissionerTitle = string.IsNullOrWhiteSpace(s.CommissionerTitle) ? "Commissioner" : s.CommissionerTitle.Trim();
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:CommissionerName", trimmedCommissionerName, $"NTC Commissioner signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:CommissionerTitle", resolvedCommissionerTitle, $"NTC Commissioner signatory title for tenant {tenantId}", cancellationToken);
            if (!string.IsNullOrWhiteSpace(trimmedCommissionerName))
            {
                await SetOrUpdateConfigAsync("GlobalSignatory:CommissionerName", trimmedCommissionerName, "Default NTC Commissioner signatory name across regions", cancellationToken);
                await SetOrUpdateConfigAsync("GlobalSignatory:CommissionerTitle", resolvedCommissionerTitle, "Default NTC Commissioner signatory title across regions", cancellationToken);
            }
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:RegionalDirectorName", (s.RegionalDirectorName ?? string.Empty).Trim(), $"Regional Director signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:RegionalDirectorTitle", string.IsNullOrWhiteSpace(s.RegionalDirectorTitle) ? "Regional Director" : s.RegionalDirectorTitle.Trim(), $"Regional Director signatory title for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:ChiefEodName", (s.ChiefEodName ?? string.Empty).Trim(), $"Chief EOD signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:ChiefEodTitle", string.IsNullOrWhiteSpace(s.ChiefEodTitle) ? "Chief, Enforcement & Operations Division" : s.ChiefEodTitle.Trim(), $"Chief EOD signatory title for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:RegionalAccountantName", (s.RegionalAccountantName ?? string.Empty).Trim(), $"Regional Accountant signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:RegionalAccountantTitle", string.IsNullOrWhiteSpace(s.RegionalAccountantTitle) ? "Regional Accountant III" : s.RegionalAccountantTitle.Trim(), $"Regional Accountant signatory title for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:CollectingOfficerName", (s.CollectingOfficerName ?? string.Empty).Trim(), $"Collecting Officer signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:CollectingOfficerTitle", string.IsNullOrWhiteSpace(s.CollectingOfficerTitle) ? "Collecting Officer / Regional Cashier III" : s.CollectingOfficerTitle.Trim(), $"Collecting Officer signatory title for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:MisOfficerName", (s.MisOfficerName ?? string.Empty).Trim(), $"MIS Officer signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:MisOfficerTitle", string.IsNullOrWhiteSpace(s.MisOfficerTitle) ? "MIS / Planning Officer" : s.MisOfficerTitle.Trim(), $"MIS Officer signatory title for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:ExamProctorName", (s.ExamProctorName ?? string.Empty).Trim(), $"Examination Proctor signatory name for tenant {tenantId}", cancellationToken);
            await SetOrUpdateConfigAsync($"TenantConfig:{tenantId}:Signatory:ExamProctorTitle", string.IsNullOrWhiteSpace(s.ExamProctorTitle) ? "Authorized Examination Proctor" : s.ExamProctorTitle.Trim(), $"Examination Proctor signatory title for tenant {tenantId}", cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return await GetConfigurationAsync(tenantId, cancellationToken);
    }

    public async Task<RegionalConfigurationDto> UpdateNumberingModeAsync(
        Guid tenantId,
        bool allowManualSoaNumber,
        bool allowManualOpNumber,
        string? rcCodeSoa = null,
        string? rcCodeOp = null,
        CancellationToken cancellationToken = default)
    {
        var current = await GetConfigurationAsync(tenantId, cancellationToken);
        var resolvedTenantId = current.TenantId != Guid.Empty ? current.TenantId : tenantId;

        await SetOrUpdateConfigAsync(
            $"TenantConfig:{resolvedTenantId}:AllowManualSoaNumber",
            allowManualSoaNumber.ToString().ToLowerInvariant(),
            $"Whether manual SOA number entry and editing is allowed for tenant {resolvedTenantId}",
            cancellationToken,
            "Boolean");

        await SetOrUpdateConfigAsync(
            $"TenantConfig:{resolvedTenantId}:AllowManualOpNumber",
            allowManualOpNumber.ToString().ToLowerInvariant(),
            $"Whether manual OP number entry and editing is allowed for tenant {resolvedTenantId}",
            cancellationToken,
            "Boolean");

        if (!string.IsNullOrWhiteSpace(rcCodeSoa))
        {
            await SetOrUpdateConfigAsync(
                $"TenantConfig:{resolvedTenantId}:RCCodeSOA",
                rcCodeSoa.Trim(),
                $"Responsibility Center Code for SOA series in tenant {resolvedTenantId}",
                cancellationToken);
        }

        if (!string.IsNullOrWhiteSpace(rcCodeOp))
        {
            await SetOrUpdateConfigAsync(
                $"TenantConfig:{resolvedTenantId}:RCCodeOP",
                rcCodeOp.Trim(),
                $"Responsibility Center Code for OP series in tenant {resolvedTenantId}",
                cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return await GetConfigurationAsync(resolvedTenantId, cancellationToken);
    }

    public async Task<ServicePrerequisiteVisibilityDto> GetServiceVisibilityAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty)
        {
            var defaultTenant = await _context.Tenants
                .AsNoTracking()
                .Where(t => !t.IsDeleted && t.IsActive)
                .OrderBy(t => t.Code)
                .FirstOrDefaultAsync(cancellationToken);
            if (defaultTenant == null)
            {
                return new ServicePrerequisiteVisibilityDto();
            }
            tenantId = defaultTenant.Id;
        }

        var cfg = await _systemConfigRepository.GetByKeyAsync(
            BuildVisibilityConfigKey(tenantId),
            cancellationToken);

        return ParseVisibilityJson(cfg?.Value);
    }

    public async Task<ServicePrerequisiteVisibilityDto> UpdateServiceVisibilityAsync(
        Guid tenantId,
        ServicePrerequisiteVisibilityDto visibility,
        CancellationToken cancellationToken = default)
    {
        var normalized = NormalizeVisibility(visibility);
        var serialized = JsonSerializer.Serialize(normalized);

        await SetOrUpdateConfigAsync(
            BuildVisibilityConfigKey(tenantId),
            serialized,
            $"Client-side visibility overrides for services, variants, requirements, and notes in tenant {tenantId}",
            cancellationToken,
            "Json");

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return normalized;
    }

    public async Task<ClientServiceVisibilitySummaryDto> GetClientServiceVisibilitySummaryAsync(
        CancellationToken cancellationToken = default)
    {
        var activeTenants = await _context.Tenants
            .AsNoTracking()
            .Where(t => !t.IsDeleted && t.IsActive)
            .Select(t => new { t.Id, t.Code })
            .ToListAsync(cancellationToken);

        var summary = new ClientServiceVisibilitySummaryDto();
        if (activeTenants.Count == 0)
        {
            return summary;
        }

        foreach (var activeTenant in activeTenants)
        {
            var activeTenantId = activeTenant.Id;
            var cleanCode = ExtractCodeDigits(activeTenant.Code ?? string.Empty);
            if (string.IsNullOrWhiteSpace(cleanCode)) cleanCode = "00";

            var cfg = await _systemConfigRepository.GetByKeyAsync(
                BuildVisibilityConfigKey(activeTenantId),
                cancellationToken);
            summary.TenantVisibilityMap[activeTenantId] = ParseVisibilityJson(cfg?.Value);

            var comboCfg = await _systemConfigRepository.GetByKeyAsync(
                $"TenantConfig:{activeTenantId}:AllowCombinationApplications",
                cancellationToken)
                ?? await _systemConfigRepository.GetByKeyAsync(
                    $"RegionalConfig:{cleanCode}:AllowCombinationApplications",
                    cancellationToken);
            summary.TenantCombinationApplicationsMap[activeTenantId] =
                comboCfg != null
                && bool.TryParse(comboCfg.Value, out var allowCombo)
                && allowCombo;

            var assessmentCfg = await _systemConfigRepository.GetByKeyAsync(
                $"TenantConfig:{activeTenantId}:AllowAssessmentApplications",
                cancellationToken)
                ?? await _systemConfigRepository.GetByKeyAsync(
                    $"RegionalConfig:{cleanCode}:AllowAssessmentApplications",
                    cancellationToken);
            summary.TenantAssessmentApplicationsMap[activeTenantId] =
                assessmentCfg == null
                || !bool.TryParse(assessmentCfg.Value, out var allowAssessment)
                || allowAssessment;
        }

        // A service is globally hidden from the main client catalog when EVERY active regional office hides it
        HashSet<Guid>? intersection = null;
        foreach (var activeTenant in activeTenants)
        {
            var activeTenantId = activeTenant.Id;
            var hiddenForTenant = summary.TenantVisibilityMap.TryGetValue(activeTenantId, out var vis)
                ? vis.HiddenServiceIds.ToHashSet()
                : new HashSet<Guid>();

            if (intersection == null)
            {
                intersection = hiddenForTenant;
            }
            else
            {
                intersection.IntersectWith(hiddenForTenant);
            }

            if (intersection.Count == 0)
            {
                break;
            }
        }

        if (intersection != null && intersection.Count > 0)
        {
            summary.GloballyHiddenServiceIds = intersection.OrderBy(id => id).ToList();
        }

        return summary;
    }

    public async Task<bool> IsSystemAdminDataVisibleAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty)
        {
            return true;
        }

        var cfg = await _systemConfigRepository.GetByKeyAsync(
            BuildSystemAdminDataVisibilityConfigKey(tenantId),
            cancellationToken);

        return cfg == null
            || !bool.TryParse(cfg.Value, out var allowed)
            || allowed;
    }

    public async Task<HashSet<Guid>> GetSystemAdminHiddenTenantIdsAsync(
        CancellationToken cancellationToken = default)
    {
        const string prefix = "TenantConfig:";
        const string suffix = ":AllowSystemAdminDataVisibility";

        var entries = await _context.SystemConfigs
            .AsNoTracking()
            .Where(c => !c.IsDeleted
                && c.Key.StartsWith(prefix)
                && c.Key.EndsWith(suffix))
            .Select(c => new { c.Key, c.Value })
            .ToListAsync(cancellationToken);

        var hiddenTenantIds = new HashSet<Guid>();
        foreach (var entry in entries)
        {
            if (bool.TryParse(entry.Value, out var allowed) && !allowed)
            {
                var guidSpan = entry.Key.AsSpan(prefix.Length, entry.Key.Length - prefix.Length - suffix.Length);
                if (Guid.TryParse(guidSpan, out var tenantId) && tenantId != Guid.Empty)
                {
                    hiddenTenantIds.Add(tenantId);
                }
            }
        }

        return hiddenTenantIds;
    }

    private static readonly string[] DefaultEndorsementOnlyRoles =
    {
        "regional_director",
        "chief_eod",
        "legal"
    };

    private async Task<List<string>> ResolveDefaultEndorsementOnlyEvaluationRolesAsync(
        Guid tenantId,
        CancellationToken cancellationToken)
    {
        var query = _context.Roles
            .AsNoTracking()
            .Where(r => !r.IsSystemRole);

        if (tenantId != Guid.Empty)
        {
            query = query.Where(r => r.TenantId == null || r.TenantId == tenantId);
        }
        else
        {
            query = query.Where(r => r.TenantId == null);
        }

        var availableRoles = await query
            .Select(r => new { r.Key, r.Name })
            .ToListAsync(cancellationToken);

        // If no roles are seeded yet (e.g., minimal unit-test in-memory context), fall back safely
        if (availableRoles.Count == 0)
        {
            return new List<string>(DefaultEndorsementOnlyRoles);
        }

        var matchedDefaults = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var role in availableRoles)
        {
            if (!EvaluationTakePolicyHelper.MatchesConfiguredRole(role.Key, role.Name, DefaultEndorsementOnlyRoles))
            {
                continue;
            }

            var rawToken = !string.IsNullOrWhiteSpace(role.Key) ? role.Key : role.Name;
            var normalized = EvaluationTakePolicyHelper.NormalizeRoleToken(rawToken);
            if (!string.IsNullOrEmpty(normalized) && seen.Add(normalized))
            {
                matchedDefaults.Add(normalized);
            }
        }

        return matchedDefaults;
    }

    private static List<string> ParseEndorsementOnlyEvaluationRoles(string? rawJson)
    {
        if (rawJson == null)
        {
            return new List<string>(DefaultEndorsementOnlyRoles);
        }

        if (string.IsNullOrWhiteSpace(rawJson))
        {
            return new List<string>();
        }

        try
        {
            var parsed = JsonSerializer.Deserialize<List<string>>(
                rawJson,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            return parsed == null
                ? new List<string>(DefaultEndorsementOnlyRoles)
                : NormalizeEndorsementOnlyEvaluationRoles(parsed);
        }
        catch
        {
            return new List<string>(DefaultEndorsementOnlyRoles);
        }
    }

    private static List<string> NormalizeEndorsementOnlyEvaluationRoles(IEnumerable<string>? rawRoles)
    {
        if (rawRoles == null)
        {
            return new List<string>(DefaultEndorsementOnlyRoles);
        }

        return rawRoles
            .Where(r => !string.IsNullOrWhiteSpace(r))
            .Select(r => r.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static string BuildSystemAdminDataVisibilityConfigKey(Guid tenantId) =>
        $"TenantConfig:{tenantId}:AllowSystemAdminDataVisibility";

    private static string BuildVisibilityConfigKey(Guid tenantId) =>
        $"TenantConfig:{tenantId}:ServicePrerequisitesVisibility";

    private static ServicePrerequisiteVisibilityDto NormalizeVisibility(ServicePrerequisiteVisibilityDto? raw)
    {
        if (raw == null) return new ServicePrerequisiteVisibilityDto();
        return new ServicePrerequisiteVisibilityDto
        {
            HiddenServiceIds = (raw.HiddenServiceIds ?? new List<Guid>())
                .Where(id => id != Guid.Empty)
                .Distinct()
                .OrderBy(id => id)
                .ToList(),
            HiddenVariantIds = (raw.HiddenVariantIds ?? new List<Guid>())
                .Where(id => id != Guid.Empty)
                .Distinct()
                .OrderBy(id => id)
                .ToList(),
            HiddenRequirementIds = (raw.HiddenRequirementIds ?? new List<Guid>())
                .Where(id => id != Guid.Empty)
                .Distinct()
                .OrderBy(id => id)
                .ToList(),
            HiddenNoteIds = (raw.HiddenNoteIds ?? new List<Guid>())
                .Where(id => id != Guid.Empty)
                .Distinct()
                .OrderBy(id => id)
                .ToList()
        };
    }

    private static ServicePrerequisiteVisibilityDto ParseVisibilityJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return new ServicePrerequisiteVisibilityDto();
        }
        try
        {
            var parsed = JsonSerializer.Deserialize<ServicePrerequisiteVisibilityDto>(
                json,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            return NormalizeVisibility(parsed);
        }
        catch
        {
            return new ServicePrerequisiteVisibilityDto();
        }
    }

    private async Task SetOrUpdateConfigAsync(string key, string value, string description, CancellationToken cancellationToken, string dataType = "String")
    {
        var existing = await _systemConfigRepository.GetByKeyAsync(key, cancellationToken);
        if (existing == null)
        {
            await _systemConfigRepository.AddAsync(new SystemConfig
            {
                Key = key,
                Value = value,
                Description = description,
                Category = CategoryName,
                DataType = dataType,
                IsPublic = true
            }, cancellationToken);
        }
        else
        {
            existing.Value = value;
            existing.Description = description;
            existing.DataType = dataType;
            _systemConfigRepository.Update(existing);
        }
    }

    private static string ExtractCodeDigits(string code)
    {
        if (string.IsNullOrWhiteSpace(code)) return "10";
        var match = Regex.Match(code, @"\d+");
        return match.Success ? match.Value : code.Replace("RC-", "").Replace("Region", "").Trim();
    }
}
