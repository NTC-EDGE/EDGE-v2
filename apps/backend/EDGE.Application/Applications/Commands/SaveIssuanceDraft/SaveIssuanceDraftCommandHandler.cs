using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.SaveIssuanceDraft;

public class SaveIssuanceDraftCommandHandler : IRequestHandler<SaveIssuanceDraftCommand, ApiResponse<IssuedDocumentDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUserAuthorizationService _userAuthService;
    private readonly ILogger<SaveIssuanceDraftCommandHandler> _logger;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;
    private readonly ISystemConfigRepository? _systemConfigRepository;

    public SaveIssuanceDraftCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUserAuthorizationService userAuthService,
        ILogger<SaveIssuanceDraftCommandHandler> logger,
        IInAppNotificationDispatcher? notificationDispatcher = null,
        ISystemConfigRepository? systemConfigRepository = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _userAuthService = userAuthService;
        _logger = logger;
        _notificationDispatcher = notificationDispatcher;
        _systemConfigRepository = systemConfigRepository;
    }

    public async Task<ApiResponse<IssuedDocumentDto>> Handle(SaveIssuanceDraftCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Issuance preparation is temporarily disabled.");
            }
        }

        var canPrepare = await _userAuthService.HasAnyPermissionAsync(
            new[] { Permissions.IssueApplication, Permissions.EvaluateApplication, Permissions.ApproveApplication },
            cancellationToken);

        if (!canPrepare)
        {
            return ApiResponse<IssuedDocumentDto>.Fail(
                "403 Forbidden: You do not have permission to prepare issuance drafts.");
        }

        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("Application not found.");
        }

        if (app.Status != ApplicationStatus.ForIssuance)
        {
            return ApiResponse<IssuedDocumentDto>.Fail(
                $"Cannot save issuance draft. Application must be in 'ForIssuance' status (Current Status: {app.Status}).");
        }

        var paidOp = (app.OrdersOfPayment ?? Enumerable.Empty<OrderOfPayment>()).FirstOrDefault(o => o.Status == OpStatus.Paid);
        if (paidOp == null && app.OrdersOfPayment != null && app.OrdersOfPayment.Count > 0)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("Cannot prepare issuance draft. Payment has not been verified for this application.");
        }

        var existingDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();

        if (existingDocs.Any(d => d.ApprovalStage == IssuanceApprovalStage.Released))
        {
            return ApiResponse<IssuedDocumentDto>.Fail("This application's document has already been released.");
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Evaluator", cancellationToken);
        var isAdmin = _currentUserService.IsAdminClaim
            || _currentUserService.IsSuperAdminClaim
            || AdministrativeIdentityPolicy.IsAdministrativeRole(userContext.StaffRole);

        if (!isAdmin && existingDocs.Any(d =>
                d.ApprovalStage == IssuanceApprovalStage.PendingChiefApproval ||
                d.ApprovalStage == IssuanceApprovalStage.PendingRdApproval ||
                d.ApprovalStage == IssuanceApprovalStage.ApprovedForRelease))
        {
            var currentStage = existingDocs.First().ApprovalStage;
            return ApiResponse<IssuedDocumentDto>.Fail(
                $"Issuance details are locked while in stage '{currentStage}'. Return the draft for revision before editing.");
        }

        // Resolve original evaluator from history
        string? originalEvaluatorName = null;
        Guid? originalEvaluatorUserId = null;
        var evalHistory = (app.Histories ?? Enumerable.Empty<ApplicationHistory>())
            .OrderBy(h => h.Timestamp)
            .FirstOrDefault(h => h.ToStatus == ApplicationStatus.ForAccountant ||
                                (h.Action != null && h.Action.Contains("Evaluation", StringComparison.OrdinalIgnoreCase)));
        if (evalHistory != null)
        {
            originalEvaluatorName = evalHistory.StaffName;
            originalEvaluatorUserId = evalHistory.PerformedByUserId;
        }

        bool isAlternateIssuer = !string.IsNullOrWhiteSpace(originalEvaluatorName) &&
            !string.Equals(originalEvaluatorName.Trim(), userContext.StaffName.Trim(), StringComparison.OrdinalIgnoreCase);

        if (!isAlternateIssuer)
        {
            originalEvaluatorName = userContext.StaffName;
            originalEvaluatorUserId = userContext.UserId;
        }

        var orderedAppApplicants = (app.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        var targetApplicantIds = orderedAppApplicants.Count > 1 && !request.ApplicantId.HasValue
            ? orderedAppApplicants.Select(aa => (Guid?)aa.ApplicantId).ToList()
            : new List<Guid?> { request.ApplicantId ?? orderedAppApplicants.FirstOrDefault()?.ApplicantId };

        var now = DateTime.UtcNow;
        var targetStage = request.EndorseToChief
            ? IssuanceApprovalStage.PendingChiefApproval
            : IssuanceApprovalStage.Draft;
        var endorsedToName = request.EndorseToChief
            ? (!string.IsNullOrWhiteSpace(request.TargetOfficerName) ? request.TargetOfficerName.Trim() : "Chief of EOD")
            : null;
        var endorsedToRole = request.EndorseToChief ? "Chief of EOD" : null;
        var endorsedToUserId = request.EndorseToChief && request.TargetUserId.HasValue && request.TargetUserId.Value != Guid.Empty
            ? request.TargetUserId
            : null;

        var baseFormNum = request.FormNumber.Trim();
        var baseLicNum = string.IsNullOrWhiteSpace(request.LicenseNumber) ? null : request.LicenseNumber.Trim();
        var orNumber = paidOp?.OfficialReceiptNumber;

        IssuedDocumentDetail? primaryDoc = null;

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

            var existingItem = (appApplicantId.HasValue
                ? existingDocs.FirstOrDefault(d => d.ApplicantId == appApplicantId.Value)
                : null) ?? (idx < existingDocs.Count ? existingDocs[idx] : null);

            if (existingItem != null)
            {
                existingItem.DocumentType = profile.CanonicalDocumentType;
                existingItem.FormNumber = itemFormNum;
                existingItem.LicenseNumber = profile.RequiresSecondaryNumber ? itemLicNum : null;
                existingItem.CallSign = profile.SupportsCallSign && !string.IsNullOrWhiteSpace(request.CallSign)
                    ? request.CallSign.Trim().ToUpperInvariant()
                    : null;
                existingItem.StationClass = profile.SupportsStationClass && !string.IsNullOrWhiteSpace(request.StationClass)
                    ? request.StationClass.Trim()
                    : null;
                existingItem.FrequencyBand = profile.SupportsFrequencyBand && !string.IsNullOrWhiteSpace(request.FrequencyBand)
                    ? request.FrequencyBand.Trim()
                    : null;
                existingItem.IssueDate = request.IssueDate;
                existingItem.ExpiryDate = profile.RequiresExpiryDate ? request.ExpiryDate : null;
                existingItem.OfficialReceiptNumber = itemOrNumber ?? existingItem.OfficialReceiptNumber;
                if (request.ServiceNotes != null)
                {
                    existingItem.ServiceNotes = request.ServiceNotes.Trim();
                    existingItem.ServiceNoteId = request.ServiceNoteId;
                }
                else if (string.IsNullOrWhiteSpace(existingItem.ServiceNotes) && !string.IsNullOrWhiteSpace(app.ServiceNotes))
                {
                    existingItem.ServiceNotes = app.ServiceNotes;
                    existingItem.ServiceNoteId = app.ServiceNoteId;
                }
                existingItem.IsServiceNotesLocked = targetStage != IssuanceApprovalStage.Draft;
                existingItem.Remarks = request.Remarks;
                existingItem.ApprovalStage = targetStage;
                existingItem.PreparedByUserId = userContext.UserId;
                existingItem.PreparedByStaffName = userContext.StaffName;
                existingItem.PreparedAt = now;
                existingItem.OriginalEvaluatorUserId ??= originalEvaluatorUserId;
                existingItem.OriginalEvaluatorName ??= originalEvaluatorName;
                existingItem.EndorsedToUserId = endorsedToUserId;
                existingItem.EndorsedToName = endorsedToName;
                existingItem.EndorsedToRole = endorsedToRole;
                existingItem.ChiefApprovedByUserId = null;
                existingItem.ChiefApprovedByName = null;
                existingItem.ChiefApprovedAt = null;
                existingItem.RdApprovedByUserId = null;
                existingItem.RdApprovedByName = null;
                existingItem.RdApprovedAt = null;
                existingItem.IssuanceReturnRemarks = null;
                existingItem.LastModifiedAt = now;

                primaryDoc ??= existingItem;
            }
            else
            {
                var newDraft = new IssuedDocumentDetail
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = app.Id,
                    ApplicantId = appApplicantId,
                    DocumentType = profile.CanonicalDocumentType,
                    FormNumber = itemFormNum,
                    LicenseNumber = profile.RequiresSecondaryNumber ? itemLicNum : null,
                    CallSign = profile.SupportsCallSign && !string.IsNullOrWhiteSpace(request.CallSign)
                        ? request.CallSign.Trim().ToUpperInvariant()
                        : null,
                    StationClass = profile.SupportsStationClass && !string.IsNullOrWhiteSpace(request.StationClass)
                        ? request.StationClass.Trim()
                        : null,
                    FrequencyBand = profile.SupportsFrequencyBand && !string.IsNullOrWhiteSpace(request.FrequencyBand)
                        ? request.FrequencyBand.Trim()
                        : null,
                    IssueDate = request.IssueDate,
                    ExpiryDate = profile.RequiresExpiryDate ? request.ExpiryDate : null,
                    OriginalEvaluatorUserId = originalEvaluatorUserId,
                    OriginalEvaluatorName = originalEvaluatorName,
                    IssuedByUserId = userContext.UserId,
                    IssuedByStaffName = userContext.StaffName,
                    IsAlternateIssuer = isAlternateIssuer,
                    ApprovalStage = targetStage,
                    PreparedByUserId = userContext.UserId,
                    PreparedByStaffName = userContext.StaffName,
                    PreparedAt = now,
                    EndorsedToUserId = endorsedToUserId,
                    EndorsedToName = endorsedToName,
                    EndorsedToRole = endorsedToRole,
                    OfficialReceiptNumber = itemOrNumber,
                    QrVerificationCode = $"NTC-VERIFY-{Guid.NewGuid().ToString("N")[..12].ToUpperInvariant()}",
                    ServiceNoteId = request.ServiceNotes != null ? request.ServiceNoteId : app.ServiceNoteId,
                    ServiceNotes = request.ServiceNotes != null ? request.ServiceNotes.Trim() : app.ServiceNotes,
                    IsServiceNotesLocked = targetStage != IssuanceApprovalStage.Draft,
                    Remarks = request.Remarks
                };

                await _repository.AddIssuedDocumentDetailAsync(newDraft, cancellationToken);
                primaryDoc ??= newDraft;
            }
        }

        var doc = primaryDoc!;
        if (request.ServiceNotes != null)
        {
            app.ServiceNotes = request.ServiceNotes.Trim();
            app.ServiceNoteId = request.ServiceNoteId;
        }
        if (targetStage != IssuanceApprovalStage.Draft)
        {
            app.IsServiceNotesLocked = true;
        }
        app.LastModifiedAt = now;

        var actionText = request.EndorseToChief
            ? $"Issuance Draft Endorsed to {endorsedToName} ({doc.DocumentType} Form No: {doc.FormNumber}{(doc.LicenseNumber != null ? $", No.: {doc.LicenseNumber}" : "")})"
            : $"Issuance Draft Saved ({doc.DocumentType} Form No: {doc.FormNumber}{(doc.LicenseNumber != null ? $", No.: {doc.LicenseNumber}" : "")})";

        await _repository.AddApplicationHistoryAsync(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Action = actionText,
            FromStatus = ApplicationStatus.ForIssuance,
            ToStatus = ApplicationStatus.ForIssuance,
            PerformedByUserId = userContext.UserId,
            StaffName = userContext.StaffName,
            StaffRole = userContext.StaffRole,
            Remarks = request.EndorseToChief
                ? (!string.IsNullOrWhiteSpace(request.EndorsementRemarks) ? request.EndorsementRemarks.Trim() : request.Remarks)
                : request.Remarks,
            IsInternalOnly = true,
            TargetStage = request.EndorseToChief ? "Chief" : "Issuing Officer",
            Timestamp = now
        }, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (request.EndorseToChief && _notificationDispatcher != null)
        {
            var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber)
                ? app.ReferenceNumber
                : app.Id.ToString("N")[..8].ToUpperInvariant();
            var notifBody = !string.IsNullOrWhiteSpace(request.EndorsementRemarks)
                ? $"{userContext.StaffName} prepared issuance draft for {refNo} (Form #{doc.FormNumber}) and endorsed it for Chief review: {request.EndorsementRemarks.Trim()}"
                : $"{userContext.StaffName} prepared issuance draft for {refNo} (Form #{doc.FormNumber}) and endorsed it for Chief of EOD approval.";

            if (endorsedToUserId.HasValue)
            {
                await _notificationDispatcher.DispatchToUsersAsync(
                    userIds: new[] { endorsedToUserId.Value },
                    tenantId: app.TenantId,
                    type: NotificationType.ApplicationEndorsed,
                    title: $"Issuance For Chief Review ({refNo})",
                    body: notifBody,
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"ISSUANCE_CHIEF:{app.Id}:{now:yyyyMMddHHmmss}",
                    targetRole: "chief_eod",
                    soundEvent: NotificationSoundEvents.EndorsedApplication,
                    excludeUserId: userContext.UserId,
                    cancellationToken: cancellationToken);
            }
            else
            {
                await _notificationDispatcher.DispatchToTenantRolesAsync(
                    tenantId: app.TenantId,
                    roleKeywords: new[] { "chief_eod", "chief", "supervisor" },
                    type: NotificationType.ApplicationEndorsed,
                    title: $"Issuance For Chief Review ({refNo})",
                    body: notifBody,
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"ISSUANCE_CHIEF:{app.Id}:{now:yyyyMMddHHmmss}",
                    soundEvent: NotificationSoundEvents.EndorsedApplication,
                    fieldOfficeId: null,
                    excludeUserId: userContext.UserId,
                    cancellationToken: cancellationToken);
            }
        }

        _logger.LogInformation(
            "Saved issuance draft for Application {ApplicationId} by {StaffName}. Stage: {Stage}, FormNumber: {FormNumber}",
            app.Id, userContext.StaffName, doc.ApprovalStage, doc.FormNumber);

        return ApiResponse<IssuedDocumentDto>.Success(
            MapToDto(doc),
            request.EndorseToChief
                ? "Issuance draft saved and endorsed to Chief of EOD."
                : "Issuance draft saved.");
    }

    internal static IssuedDocumentDto MapToDto(IssuedDocumentDetail doc) => new()
    {
        Id = doc.Id,
        ApplicationId = doc.ApplicationId,
        ApplicantId = doc.ApplicantId,
        DocumentType = doc.DocumentType,
        FormNumber = doc.FormNumber,
        LicenseNumber = doc.LicenseNumber,
        CallSign = doc.CallSign,
        StationClass = doc.StationClass,
        FrequencyBand = doc.FrequencyBand,
        IssueDate = doc.IssueDate,
        ExpiryDate = doc.ExpiryDate,
        IssuedByStaffName = doc.IssuedByStaffName,
        OriginalEvaluatorName = doc.OriginalEvaluatorName,
        IsAlternateIssuer = doc.IsAlternateIssuer,
        OfficialReceiptNumber = doc.OfficialReceiptNumber,
        QrVerificationCode = doc.QrVerificationCode,
        DocumentFileUrl = doc.DocumentFileUrl,
        Remarks = doc.Remarks,
        ApprovalStage = doc.ApprovalStage.ToString(),
        PreparedByUserId = doc.PreparedByUserId,
        PreparedByStaffName = doc.PreparedByStaffName,
        PreparedAt = doc.PreparedAt,
        EndorsedToUserId = doc.EndorsedToUserId,
        EndorsedToName = doc.EndorsedToName,
        EndorsedToRole = doc.EndorsedToRole,
        ChiefApprovedByUserId = doc.ChiefApprovedByUserId,
        ChiefApprovedByName = doc.ChiefApprovedByName,
        ChiefApprovedAt = doc.ChiefApprovedAt,
        RdApprovedByUserId = doc.RdApprovedByUserId,
        RdApprovedByName = doc.RdApprovedByName,
        RdApprovedAt = doc.RdApprovedAt,
        IssuanceReturnRemarks = doc.IssuanceReturnRemarks
    };
}
