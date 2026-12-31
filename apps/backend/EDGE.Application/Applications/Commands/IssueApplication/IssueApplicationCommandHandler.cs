using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.IssueApplication;

public class IssueApplicationCommandHandler : IRequestHandler<IssueApplicationCommand, ApiResponse<IssuedDocumentDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUserAuthorizationService _userAuthService;
    private readonly ILogger<IssueApplicationCommandHandler> _logger;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;

    public IssueApplicationCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUserAuthorizationService userAuthService,
        ILogger<IssueApplicationCommandHandler> logger,
        IApplicationEmailNotificationService? emailNotificationService = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IRegionalConfigurationService? regionalConfigurationService = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _userAuthService = userAuthService;
        _logger = logger;
        _emailNotificationService = emailNotificationService;
        _systemConfigRepository = systemConfigRepository;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<ApiResponse<IssuedDocumentDto>> Handle(IssueApplicationCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Document issuance and officer account interactions are temporarily disabled.");
            }
        }

        // 1. Validate authorization: user must have IssueApplication, ApproveApplication, or regional evaluator/supervisor role
        var canIssue = await _userAuthService.HasAnyPermissionAsync(
            new[] { Permissions.IssueApplication, Permissions.ApproveApplication, Permissions.EvaluateApplication },
            cancellationToken);

        if (!canIssue)
        {
            var isStaff = await _userAuthService.HasAnyPermissionAsync(
                new[] { Permissions.ViewAllApplications, Permissions.ReadApplication },
                cancellationToken);

            if (!isStaff)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "403 Forbidden: You do not have permission to issue documents and licenses.");
            }
        }

        // 2. Fetch Application with full details
        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("Application not found.");
        }

        // 3. Status validation: Application must be in ForIssuance (or PendingPayment if payment was recorded)
        if (app.Status != ApplicationStatus.ForIssuance && app.Status != ApplicationStatus.PendingPayment && app.Status != ApplicationStatus.Approved)
        {
            return ApiResponse<IssuedDocumentDto>.Fail(
                $"Cannot issue document. Application is not in 'ForIssuance' status (Current Status: {app.Status}).");
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Evaluator", cancellationToken);

        // 4. Resolve Original Evaluator from Application history (to identify alternate issuing officer)
        string? originalEvaluatorName = null;
        Guid? originalEvaluatorUserId = null;

        var evalHistory = app.Histories
            .OrderBy(h => h.Timestamp)
            .FirstOrDefault(h => h.ToStatus == ApplicationStatus.ForAccountant ||
                                (h.Action != null && h.Action.Contains("Evaluation", StringComparison.OrdinalIgnoreCase)));

        if (evalHistory != null)
        {
            originalEvaluatorName = evalHistory.StaffName;
            originalEvaluatorUserId = evalHistory.PerformedByUserId;
        }

        bool isAlternateIssuer = false;
        if (!string.IsNullOrWhiteSpace(originalEvaluatorName) &&
            !string.Equals(originalEvaluatorName.Trim(), userContext.StaffName.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            isAlternateIssuer = true;
        }
        else
        {
            originalEvaluatorName = userContext.StaffName;
            originalEvaluatorUserId = userContext.UserId;
        }

        // 5. Cross-reference Official Receipt number from paid Order of Payment
        var paidOp = app.OrdersOfPayment.FirstOrDefault(o => o.Status == OpStatus.Paid);
        if (paidOp == null && app.OrdersOfPayment.Count > 0)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("Cannot issue document. Payment has not been verified for this application.");
        }
        var orNumber = paidOp?.OfficialReceiptNumber;

        var existingIssuedDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();

        // 6. Enforce per-region Post-Payment Issuance Approval Chain when enabled
        bool stampRdApprovalOnDirectRelease = false;
        if (_regionalConfigurationService != null && app.TenantId != Guid.Empty)
        {
            var regionalConfig = await _regionalConfigurationService.GetConfigurationAsync(app.TenantId, cancellationToken);
            if (regionalConfig.RequireIssuanceApprovalChain)
            {
                var primaryDraft = existingIssuedDocs.FirstOrDefault();
                if (primaryDraft == null)
                {
                    return ApiResponse<IssuedDocumentDto>.Fail(
                        "Cannot finalize release yet. Save the issuance draft and obtain Chief of EOD and Regional Director approval first.");
                }

                if (primaryDraft.ApprovalStage == IssuanceApprovalStage.ApprovedForRelease)
                {
                    // Ready for final release by Evaluator / authorized staff
                }
                else if (!regionalConfig.ReturnToEvaluatorAfterRdApproval &&
                         primaryDraft.ApprovalStage == IssuanceApprovalStage.PendingRdApproval)
                {
                    var roleStr = userContext.StaffRole ?? string.Empty;
                    var isRdOrAdmin = AdministrativeIdentityPolicy.IsRegionalDirectorRole(roleStr)
                        || AdministrativeIdentityPolicy.IsAdministrativeRole(roleStr)
                        || _currentUserService.IsAdminClaim
                        || _currentUserService.IsSuperAdminClaim;

                    if (!isRdOrAdmin)
                    {
                        return ApiResponse<IssuedDocumentDto>.Fail(
                            "Cannot finalize release yet. This issuance is awaiting Regional Director approval.");
                    }

                    stampRdApprovalOnDirectRelease = true;
                }
                else if (primaryDraft.ApprovalStage != IssuanceApprovalStage.Released)
                {
                    var stageMsg = primaryDraft.ApprovalStage switch
                    {
                        IssuanceApprovalStage.Draft => "Draft must be endorsed to the Chief of EOD and approved by the Regional Director before release.",
                        IssuanceApprovalStage.PendingChiefApproval => "This issuance is still awaiting Chief of EOD review and Regional Director approval.",
                        IssuanceApprovalStage.PendingRdApproval => "This issuance is still awaiting Regional Director approval before release.",
                        _ => "Regional issuance approval is incomplete."
                    };
                    return ApiResponse<IssuedDocumentDto>.Fail($"Cannot finalize release yet. {stageMsg}");
                }
            }
        }

        // 7. Construct or finalize IssuedDocumentDetail (for all applicants in bulk application, or single applicant)
        var orderedAppApplicants = (app.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        var targetApplicantIds = orderedAppApplicants.Count > 1 && !request.ApplicantId.HasValue
            ? orderedAppApplicants.Select(aa => (Guid?)aa.ApplicantId).ToList()
            : new System.Collections.Generic.List<Guid?> { request.ApplicantId ?? orderedAppApplicants.FirstOrDefault()?.ApplicantId };

        IssuedDocumentDetail? primaryIssuedDoc = null;
        var baseFormNum = request.FormNumber.Trim();
        var baseLicNum = string.IsNullOrWhiteSpace(request.LicenseNumber) ? null : request.LicenseNumber.Trim();

        DateTime? effectiveExpiryDate = request.ExpiryDate;
        var primaryVariantForRenewal = orderedAppApplicants.FirstOrDefault()?.Applicant?.ServiceVariant;
        var isRenewalIssuance = app.RenewedFromApplicationId.HasValue ||
            primaryVariantForRenewal?.Type == ServiceVariantType.Renewal ||
            (primaryVariantForRenewal?.Description?.Contains("Renew", StringComparison.OrdinalIgnoreCase) ?? false);

        if (isRenewalIssuance &&
            (!effectiveExpiryDate.HasValue || effectiveExpiryDate.Value.Year <= request.IssueDate.Year))
        {
            int defaultValidityYears = 1;
            var soaValidityYears = app.StatementsOfAccount?
                .Where(s => !s.IsDeleted)
                .SelectMany(s => s.LineItems ?? Enumerable.Empty<SoaLineItem>())
                .Where(li => li.ValidityYears > 0)
                .Select(li => (int)Math.Ceiling((decimal)li.ValidityYears))
                .DefaultIfEmpty(0)
                .Max() ?? 0;

            if (soaValidityYears > 0)
            {
                defaultValidityYears = soaValidityYears;
            }
            else if (_systemConfigRepository != null)
            {
                var validityCfg = await _systemConfigRepository.GetByKeyAsync("Renewal:DefaultValidityYears", cancellationToken);
                if (validityCfg != null && int.TryParse(validityCfg.Value?.Trim(), out var parsedYears) && parsedYears > 0)
                {
                    defaultValidityYears = parsedYears;
                }
            }

            DateTime? prevExpiry = null;
            if (app.RenewedFromApplicationId.HasValue)
            {
                var prevApp = await _repository.GetByIdWithDetailsAsync(app.RenewedFromApplicationId.Value, cancellationToken);
                prevExpiry = prevApp?.IssuedDocumentDetails?
                    .Where(d => d.ExpiryDate.HasValue)
                    .OrderByDescending(d => d.ExpiryDate)
                    .FirstOrDefault()?.ExpiryDate;
            }

            // Renewal expiry must always advance past the issue year (Row 114)
            var baseDateForRenewal = prevExpiry.HasValue && prevExpiry.Value.Date >= request.IssueDate.Date
                ? prevExpiry.Value.Date
                : request.IssueDate.Date;

            effectiveExpiryDate = baseDateForRenewal.AddYears(defaultValidityYears);
        }

        for (int idx = 0; idx < targetApplicantIds.Count; idx++)
        {
            var appApplicantId = targetApplicantIds[idx];
            var itemFormNum = targetApplicantIds.Count > 1 ? $"{baseFormNum}-{idx + 1:D2}" : baseFormNum;
            var itemLicNum = baseLicNum != null
                ? (targetApplicantIds.Count > 1 ? $"{baseLicNum}-{idx + 1:D2}" : baseLicNum)
                : null;

            var matchedSoa = appApplicantId.HasValue
                ? app.StatementsOfAccount?.FirstOrDefault(s => !s.IsDeleted && s.ApplicantId == appApplicantId.Value)
                : null;
            var matchedOp = matchedSoa != null
                ? app.OrdersOfPayment?.FirstOrDefault(o => o.StatementOfAccountId == matchedSoa.Id && o.Status == OpStatus.Paid)
                : null;
            var itemOrNumber = matchedOp?.OfficialReceiptNumber ?? orNumber;

            var matchedApplicant = appApplicantId.HasValue
                ? app.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == appApplicantId.Value)?.Applicant
                : app.ApplicationApplicants?.FirstOrDefault()?.Applicant;
            var applicantService = matchedApplicant?.Service;
            var applicantVariant = matchedApplicant?.ServiceVariant;

            var hasServiceContext = applicantService != null &&
                (!string.IsNullOrWhiteSpace(applicantService.Name) ||
                 !string.IsNullOrWhiteSpace(applicantService.Code) ||
                 !string.IsNullOrWhiteSpace(applicantService.ServiceCategory?.Name) ||
                 !string.IsNullOrWhiteSpace(applicantService.Group));

            var profile = hasServiceContext
                ? IssuedDocumentTypeHelper.ResolveProfile(
                    applicantService?.Code,
                    applicantService?.Name,
                    applicantService?.ServiceCategory?.Name ?? applicantService?.Group,
                    applicantVariant?.Description ?? applicantVariant?.Type.ToString())
                : IssuedDocumentTypeHelper.ResolveProfile(
                    null,
                    request.DocumentType,
                    null,
                    null);

            if (hasServiceContext && !IssuedDocumentTypeHelper.IsAllowedForProfile(request.DocumentType, profile))
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    $"Document type '{request.DocumentType}' is not valid for this {profile.CanonicalDocumentType} application.");
            }

            var normalizedDocumentType = profile.CanonicalDocumentType;
            var matchedExistingDoc = (appApplicantId.HasValue
                ? existingIssuedDocs.FirstOrDefault(d => d.ApplicantId == appApplicantId.Value)
                : null) ?? (idx < existingIssuedDocs.Count ? existingIssuedDocs[idx] : null);

            if (matchedExistingDoc != null)
            {
                matchedExistingDoc.DocumentType = normalizedDocumentType;
                matchedExistingDoc.FormNumber = itemFormNum;
                matchedExistingDoc.LicenseNumber = profile.RequiresSecondaryNumber ? itemLicNum : null;
                matchedExistingDoc.CallSign = profile.SupportsCallSign && !string.IsNullOrWhiteSpace(request.CallSign) ? request.CallSign.Trim().ToUpper() : null;
                matchedExistingDoc.StationClass = profile.SupportsStationClass && !string.IsNullOrWhiteSpace(request.StationClass) ? request.StationClass.Trim() : null;
                matchedExistingDoc.FrequencyBand = profile.SupportsFrequencyBand && !string.IsNullOrWhiteSpace(request.FrequencyBand) ? request.FrequencyBand.Trim() : null;
                matchedExistingDoc.IssueDate = request.IssueDate;
                matchedExistingDoc.ExpiryDate = profile.RequiresExpiryDate ? effectiveExpiryDate : null;
                matchedExistingDoc.OriginalEvaluatorUserId ??= originalEvaluatorUserId;
                matchedExistingDoc.OriginalEvaluatorName ??= originalEvaluatorName;
                matchedExistingDoc.IssuedByUserId = userContext.UserId;
                matchedExistingDoc.IssuedByStaffName = userContext.StaffName;
                matchedExistingDoc.IsAlternateIssuer = isAlternateIssuer;
                matchedExistingDoc.OfficialReceiptNumber = itemOrNumber ?? matchedExistingDoc.OfficialReceiptNumber;
                matchedExistingDoc.QrVerificationCode ??= $"NTC-VERIFY-{Guid.NewGuid().ToString("N")[..12].ToUpper()}";
                if (request.ServiceNotes != null && matchedExistingDoc.ApprovalStage == IssuanceApprovalStage.Draft)
                {
                    matchedExistingDoc.ServiceNotes = request.ServiceNotes.Trim();
                    matchedExistingDoc.ServiceNoteId = request.ServiceNoteId;
                }
                else if (string.IsNullOrWhiteSpace(matchedExistingDoc.ServiceNotes) && !string.IsNullOrWhiteSpace(app.ServiceNotes))
                {
                    matchedExistingDoc.ServiceNotes = app.ServiceNotes;
                    matchedExistingDoc.ServiceNoteId = app.ServiceNoteId;
                }
                matchedExistingDoc.IsServiceNotesLocked = true;
                matchedExistingDoc.Remarks = request.Remarks;
                matchedExistingDoc.ApprovalStage = IssuanceApprovalStage.Released;
                matchedExistingDoc.EndorsedToUserId = null;
                matchedExistingDoc.EndorsedToName = null;
                matchedExistingDoc.EndorsedToRole = null;
                matchedExistingDoc.IssuanceReturnRemarks = null;
                if (stampRdApprovalOnDirectRelease)
                {
                    matchedExistingDoc.RdApprovedByUserId = userContext.UserId;
                    matchedExistingDoc.RdApprovedByName = userContext.StaffName;
                    matchedExistingDoc.RdApprovedAt = DateTime.UtcNow;
                }
                matchedExistingDoc.LastModifiedAt = DateTime.UtcNow;

                primaryIssuedDoc ??= matchedExistingDoc;
            }
            else
            {
                var issuedDocItem = new IssuedDocumentDetail
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = app.Id,
                    ApplicantId = appApplicantId,
                    DocumentType = normalizedDocumentType,
                    FormNumber = itemFormNum,
                    LicenseNumber = profile.RequiresSecondaryNumber ? itemLicNum : null,
                    CallSign = profile.SupportsCallSign && !string.IsNullOrWhiteSpace(request.CallSign) ? request.CallSign.Trim().ToUpper() : null,
                    StationClass = profile.SupportsStationClass && !string.IsNullOrWhiteSpace(request.StationClass) ? request.StationClass.Trim() : null,
                    FrequencyBand = profile.SupportsFrequencyBand && !string.IsNullOrWhiteSpace(request.FrequencyBand) ? request.FrequencyBand.Trim() : null,
                    IssueDate = request.IssueDate,
                    ExpiryDate = profile.RequiresExpiryDate ? effectiveExpiryDate : null,
                    OriginalEvaluatorUserId = originalEvaluatorUserId,
                    OriginalEvaluatorName = originalEvaluatorName,
                    IssuedByUserId = userContext.UserId,
                    IssuedByStaffName = userContext.StaffName,
                    IsAlternateIssuer = isAlternateIssuer,
                    ApprovalStage = IssuanceApprovalStage.Released,
                    OfficialReceiptNumber = itemOrNumber,
                    QrVerificationCode = $"NTC-VERIFY-{Guid.NewGuid().ToString("N")[..12].ToUpper()}",
                    ServiceNoteId = request.ServiceNotes != null ? request.ServiceNoteId : app.ServiceNoteId,
                    ServiceNotes = request.ServiceNotes != null ? request.ServiceNotes.Trim() : app.ServiceNotes,
                    IsServiceNotesLocked = true,
                    Remarks = request.Remarks
                };

                await _repository.AddIssuedDocumentDetailAsync(issuedDocItem, cancellationToken);
                primaryIssuedDoc ??= issuedDocItem;
            }
        }

        var issuedDoc = primaryIssuedDoc!;

        // 8. Transition Application Status to Completed & lock Service Notes permanently
        var prevAppStatus = app.Status;
        app.Status = ApplicationStatus.Completed;
        if (!string.IsNullOrWhiteSpace(issuedDoc.ServiceNotes))
        {
            app.ServiceNotes = issuedDoc.ServiceNotes;
            app.ServiceNoteId = issuedDoc.ServiceNoteId;
        }
        app.IsServiceNotesLocked = true;
        app.LastModifiedAt = DateTime.UtcNow;

        var docLabel = issuedDoc.DocumentType;
        var historyAction = isAlternateIssuer
            ? $"{docLabel} issued by {userContext.StaffName} (Alternate Issuing Officer) on behalf of {originalEvaluatorName}. Form No: {issuedDoc.FormNumber}{(issuedDoc.LicenseNumber != null ? $", No.: {issuedDoc.LicenseNumber}" : "")}"
            : $"{docLabel} issued by {userContext.StaffName}. Form No: {issuedDoc.FormNumber}{(issuedDoc.LicenseNumber != null ? $", No.: {issuedDoc.LicenseNumber}" : "")}";

        var releaseRemark = !string.IsNullOrWhiteSpace(request.HandoffRemarks)
            ? request.HandoffRemarks.Trim()
            : (!string.IsNullOrWhiteSpace(request.Remarks) ? request.Remarks.Trim() : null);

        await _repository.AddApplicationHistoryAsync(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Action = historyAction,
            FromStatus = prevAppStatus,
            ToStatus = ApplicationStatus.Completed,
            PerformedByUserId = userContext.UserId,
            StaffName = userContext.StaffName,
            StaffRole = userContext.StaffRole,
            Remarks = releaseRemark,
            IsInternalOnly = false,
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_emailNotificationService != null)
        {
            var docSummary = !string.IsNullOrWhiteSpace(issuedDoc.LicenseNumber)
                ? $"{issuedDoc.DocumentType} #{issuedDoc.LicenseNumber}"
                : $"{issuedDoc.DocumentType} (Form #{issuedDoc.FormNumber})";
            await _emailNotificationService.SendApplicationCompletedAsync(app.Id, docSummary, cancellationToken);
        }

        _logger.LogInformation(
            "Application {ApplicationId} successfully issued by {StaffName}. FormNumber: {FormNumber}, LicenseNumber: {LicenseNumber}, IsAlternate: {IsAlternate}",
            app.Id, userContext.StaffName, issuedDoc.FormNumber, issuedDoc.LicenseNumber, isAlternateIssuer);

        var dto = new IssuedDocumentDto
        {
            Id = issuedDoc.Id,
            ApplicationId = issuedDoc.ApplicationId,
            ApplicantId = issuedDoc.ApplicantId,
            DocumentType = issuedDoc.DocumentType,
            FormNumber = issuedDoc.FormNumber,
            LicenseNumber = issuedDoc.LicenseNumber,
            CallSign = issuedDoc.CallSign,
            StationClass = issuedDoc.StationClass,
            FrequencyBand = issuedDoc.FrequencyBand,
            IssueDate = issuedDoc.IssueDate,
            ExpiryDate = issuedDoc.ExpiryDate,
            IssuedByStaffName = issuedDoc.IssuedByStaffName,
            OriginalEvaluatorName = issuedDoc.OriginalEvaluatorName,
            IsAlternateIssuer = issuedDoc.IsAlternateIssuer,
            OfficialReceiptNumber = issuedDoc.OfficialReceiptNumber,
            QrVerificationCode = issuedDoc.QrVerificationCode,
            Remarks = issuedDoc.Remarks,
            ApprovalStage = issuedDoc.ApprovalStage.ToString(),
            PreparedByUserId = issuedDoc.PreparedByUserId,
            PreparedByStaffName = issuedDoc.PreparedByStaffName,
            PreparedAt = issuedDoc.PreparedAt,
            EndorsedToUserId = issuedDoc.EndorsedToUserId,
            EndorsedToName = issuedDoc.EndorsedToName,
            EndorsedToRole = issuedDoc.EndorsedToRole,
            ChiefApprovedByUserId = issuedDoc.ChiefApprovedByUserId,
            ChiefApprovedByName = issuedDoc.ChiefApprovedByName,
            ChiefApprovedAt = issuedDoc.ChiefApprovedAt,
            RdApprovedByUserId = issuedDoc.RdApprovedByUserId,
            RdApprovedByName = issuedDoc.RdApprovedByName,
            RdApprovedAt = issuedDoc.RdApprovedAt,
            IssuanceReturnRemarks = issuedDoc.IssuanceReturnRemarks
        };

        return ApiResponse<IssuedDocumentDto>.Success(dto, $"{issuedDoc.DocumentType} issued successfully.");
    }
}
