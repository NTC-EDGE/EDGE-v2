using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Applications.Commands.SaveIssuanceDraft;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Commands.TransitionIssuanceApproval;

public class TransitionIssuanceApprovalCommandHandler : IRequestHandler<TransitionIssuanceApprovalCommand, ApiResponse<IssuedDocumentDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUserAuthorizationService _userAuthService;
    private readonly ILogger<TransitionIssuanceApprovalCommandHandler> _logger;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;
    private readonly ISystemConfigRepository? _systemConfigRepository;

    public TransitionIssuanceApprovalCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUserAuthorizationService userAuthService,
        ILogger<TransitionIssuanceApprovalCommandHandler> logger,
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

    public async Task<ApiResponse<IssuedDocumentDto>> Handle(TransitionIssuanceApprovalCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Issuance workflow actions are temporarily disabled.");
            }
        }

        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("Application not found.");
        }

        if (app.Status != ApplicationStatus.ForIssuance)
        {
            return ApiResponse<IssuedDocumentDto>.Fail(
                $"Issuance approval actions require the application to be in 'ForIssuance' status (Current Status: {app.Status}).");
        }

        var existingDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();

        if (existingDocs.Count == 0)
        {
            return ApiResponse<IssuedDocumentDto>.Fail(
                "No issuance draft exists for this application yet. Save the accountable form and license/permit numbers first.");
        }

        var primaryDoc = existingDocs[0];
        if (primaryDoc.ApprovalStage == IssuanceApprovalStage.Released)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("This application's document has already been officially released.");
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Evaluator", cancellationToken);
        var roleStr = userContext.StaffRole ?? string.Empty;
        var isAdmin = _currentUserService.IsAdminClaim
            || _currentUserService.IsSuperAdminClaim
            || (AdministrativeIdentityPolicy.IsAdministrativeRole(roleStr) && !AdministrativeIdentityPolicy.IsRegionalDirectorRole(roleStr));
        var isChief = AdministrativeIdentityPolicy.IsChiefEodRole(roleStr);
        var isRd = AdministrativeIdentityPolicy.IsRegionalDirectorRole(roleStr);

        var hasStaffWorkflowPerm = await _userAuthService.HasAnyPermissionAsync(
            new[] { Permissions.IssueApplication, Permissions.ApproveApplication, Permissions.EvaluateApplication },
            cancellationToken);

        if (!hasStaffWorkflowPerm && !isAdmin && !isChief && !isRd)
        {
            return ApiResponse<IssuedDocumentDto>.Fail("403 Forbidden: You do not have permission to perform issuance approval actions.");
        }

        var now = DateTime.UtcNow;
        var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber)
            ? app.ReferenceNumber
            : app.Id.ToString("N")[..8].ToUpperInvariant();
        var cleanRemarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim();

        string historyAction;
        string responseMessage;

        if (string.Equals(request.Action, IssuanceTransitionActions.EndorseToChief, StringComparison.OrdinalIgnoreCase))
        {
            if (primaryDoc.ApprovalStage != IssuanceApprovalStage.Draft)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    $"Cannot endorse to Chief of EOD from stage '{primaryDoc.ApprovalStage}'.");
            }

            if (string.IsNullOrWhiteSpace(primaryDoc.FormNumber))
            {
                return ApiResponse<IssuedDocumentDto>.Fail("Form Control Number must be saved before endorsing to Chief of EOD.");
            }

            var targetName = !string.IsNullOrWhiteSpace(request.TargetOfficerName) ? request.TargetOfficerName.Trim() : "Chief of EOD";
            var targetUserId = request.TargetUserId.HasValue && request.TargetUserId.Value != Guid.Empty ? request.TargetUserId : null;

            foreach (var doc in existingDocs)
            {
                doc.ApprovalStage = IssuanceApprovalStage.PendingChiefApproval;
                doc.PreparedByUserId ??= userContext.UserId;
                doc.PreparedByStaffName ??= userContext.StaffName;
                doc.PreparedAt ??= now;
                doc.EndorsedToUserId = targetUserId;
                doc.EndorsedToName = targetName;
                doc.EndorsedToRole = "Chief of EOD";
                doc.IssuanceReturnRemarks = null;
                doc.LastModifiedAt = now;
            }

            historyAction = $"Issuance Endorsed to {targetName} ({primaryDoc.DocumentType} Form No: {primaryDoc.FormNumber})";
            responseMessage = $"Issuance draft endorsed to {targetName}.";

            await RecordAndSaveAsync(app, userContext, historyAction, cleanRemarks, now, cancellationToken);
            await DispatchEndorsementNotificationAsync(
                app.TenantId,
                app.Id,
                refNo,
                targetUserId,
                new[] { "chief_eod", "chief", "supervisor" },
                "chief_eod",
                $"Issuance For Chief Review ({refNo})",
                cleanRemarks != null
                    ? $"{userContext.StaffName} endorsed issuance draft for {refNo} (Form #{primaryDoc.FormNumber}) to Chief of EOD: {cleanRemarks}"
                    : $"{userContext.StaffName} endorsed issuance draft for {refNo} (Form #{primaryDoc.FormNumber}) for Chief of EOD approval.",
                $"ISSUANCE_CHIEF:{app.Id}:{now:yyyyMMddHHmmss}",
                userContext.UserId,
                cancellationToken);
        }
        else if (string.Equals(request.Action, IssuanceTransitionActions.EndorseToRd, StringComparison.OrdinalIgnoreCase))
        {
            if (primaryDoc.ApprovalStage != IssuanceApprovalStage.PendingChiefApproval)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    $"Cannot endorse to Regional Director from stage '{primaryDoc.ApprovalStage}'.");
            }

            var hasApprovePerm = await _userAuthService.HasPermissionAsync(Permissions.ApproveApplication, cancellationToken);
            if (!isChief && !isAdmin && !hasApprovePerm)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "403 Forbidden: Only the Chief of EOD or an authorized approving officer can endorse issuance to the Regional Director.");
            }

            var targetName = !string.IsNullOrWhiteSpace(request.TargetOfficerName) ? request.TargetOfficerName.Trim() : "Regional Director";
            var targetUserId = request.TargetUserId.HasValue && request.TargetUserId.Value != Guid.Empty ? request.TargetUserId : null;

            foreach (var doc in existingDocs)
            {
                doc.ApprovalStage = IssuanceApprovalStage.PendingRdApproval;
                doc.ChiefApprovedByUserId = userContext.UserId;
                doc.ChiefApprovedByName = userContext.StaffName;
                doc.ChiefApprovedAt = now;
                doc.EndorsedToUserId = targetUserId;
                doc.EndorsedToName = targetName;
                doc.EndorsedToRole = "Regional Director";
                doc.IssuanceReturnRemarks = null;
                doc.LastModifiedAt = now;
            }

            historyAction = $"Issuance Reviewed by Chief & Endorsed to {targetName} ({primaryDoc.DocumentType} Form No: {primaryDoc.FormNumber})";
            responseMessage = $"Issuance reviewed and endorsed to {targetName}.";

            await RecordAndSaveAsync(app, userContext, historyAction, cleanRemarks, now, cancellationToken);
            await DispatchEndorsementNotificationAsync(
                app.TenantId,
                app.Id,
                refNo,
                targetUserId,
                new[] { "regional_director", "director" },
                "regional_director",
                $"Issuance For RD Approval ({refNo})",
                cleanRemarks != null
                    ? $"{userContext.StaffName} (Chief) endorsed issuance for {refNo} (Form #{primaryDoc.FormNumber}) to Regional Director: {cleanRemarks}"
                    : $"{userContext.StaffName} (Chief) endorsed issuance for {refNo} (Form #{primaryDoc.FormNumber}) for Regional Director final approval.",
                $"ISSUANCE_RD:{app.Id}:{now:yyyyMMddHHmmss}",
                userContext.UserId,
                cancellationToken);
        }
        else if (string.Equals(request.Action, IssuanceTransitionActions.ApproveForRelease, StringComparison.OrdinalIgnoreCase))
        {
            if (primaryDoc.ApprovalStage != IssuanceApprovalStage.PendingRdApproval)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    $"Cannot grant final RD issuance approval from stage '{primaryDoc.ApprovalStage}'.");
            }

            if (!isRd && !isAdmin)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "403 Forbidden: Only the Regional Director (or Regional Administrator) can grant final issuance approval.");
            }

            var evaluatorUserId = request.TargetUserId.HasValue && request.TargetUserId.Value != Guid.Empty
                ? request.TargetUserId
                : (primaryDoc.PreparedByUserId ?? primaryDoc.OriginalEvaluatorUserId);
            var evaluatorName = !string.IsNullOrWhiteSpace(request.TargetOfficerName)
                ? request.TargetOfficerName.Trim()
                : (!string.IsNullOrWhiteSpace(primaryDoc.PreparedByStaffName)
                    ? primaryDoc.PreparedByStaffName
                    : (!string.IsNullOrWhiteSpace(primaryDoc.OriginalEvaluatorName) ? primaryDoc.OriginalEvaluatorName : "Evaluator"));

            foreach (var doc in existingDocs)
            {
                doc.ApprovalStage = IssuanceApprovalStage.ApprovedForRelease;
                doc.RdApprovedByUserId = userContext.UserId;
                doc.RdApprovedByName = userContext.StaffName;
                doc.RdApprovedAt = now;
                doc.EndorsedToUserId = evaluatorUserId;
                doc.EndorsedToName = evaluatorName;
                doc.EndorsedToRole = "Evaluator";
                doc.IssuanceReturnRemarks = null;
                doc.LastModifiedAt = now;
            }

            historyAction = $"Issuance Approved by Regional Director ({userContext.StaffName}) — Returned to {evaluatorName} for Printing & Release";
            responseMessage = $"Issuance approved and routed back to {evaluatorName} for printing and release.";

            await RecordAndSaveAsync(app, userContext, historyAction, cleanRemarks, now, cancellationToken);
            await DispatchEndorsementNotificationAsync(
                app.TenantId,
                app.Id,
                refNo,
                evaluatorUserId,
                new[] { "evaluator", "engineer" },
                "evaluator",
                $"Issuance Approved by RD — Ready to Print ({refNo})",
                cleanRemarks != null
                    ? $"{userContext.StaffName} approved issuance for {refNo} (Form #{primaryDoc.FormNumber}): {cleanRemarks}"
                    : $"{userContext.StaffName} approved issuance for {refNo} (Form #{primaryDoc.FormNumber}). Ready for printing and final release.",
                $"ISSUANCE_RD_APPROVED:{app.Id}:{now:yyyyMMddHHmmss}",
                userContext.UserId,
                cancellationToken);
        }
        else if (string.Equals(request.Action, IssuanceTransitionActions.ReturnForRevision, StringComparison.OrdinalIgnoreCase))
        {
            if (primaryDoc.ApprovalStage != IssuanceApprovalStage.PendingChiefApproval &&
                primaryDoc.ApprovalStage != IssuanceApprovalStage.PendingRdApproval)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    $"Cannot return issuance draft from stage '{primaryDoc.ApprovalStage}'.");
            }

            var hasApprovePerm = await _userAuthService.HasPermissionAsync(Permissions.ApproveApplication, cancellationToken);
            if (primaryDoc.ApprovalStage == IssuanceApprovalStage.PendingChiefApproval && !isChief && !isAdmin && !hasApprovePerm)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "403 Forbidden: Only the Chief of EOD or an authorized approving officer can return this issuance draft.");
            }
            if (primaryDoc.ApprovalStage == IssuanceApprovalStage.PendingRdApproval && !isRd && !isAdmin)
            {
                return ApiResponse<IssuedDocumentDto>.Fail(
                    "403 Forbidden: Only the Regional Director or Regional Administrator can return an issuance awaiting RD approval.");
            }

            var returnToChief = primaryDoc.ApprovalStage == IssuanceApprovalStage.PendingRdApproval
                && string.Equals(request.ReturnTarget, IssuanceReturnTargets.Chief, StringComparison.OrdinalIgnoreCase);

            var nextStage = returnToChief
                ? IssuanceApprovalStage.PendingChiefApproval
                : IssuanceApprovalStage.Draft;

            var targetUserId = returnToChief
                ? (request.TargetUserId ?? primaryDoc.ChiefApprovedByUserId)
                : (request.TargetUserId ?? primaryDoc.PreparedByUserId ?? primaryDoc.OriginalEvaluatorUserId);

            var targetName = !string.IsNullOrWhiteSpace(request.TargetOfficerName)
                ? request.TargetOfficerName.Trim()
                : (returnToChief
                    ? (!string.IsNullOrWhiteSpace(primaryDoc.ChiefApprovedByName) ? primaryDoc.ChiefApprovedByName : "Chief of EOD")
                    : (!string.IsNullOrWhiteSpace(primaryDoc.PreparedByStaffName)
                        ? primaryDoc.PreparedByStaffName
                        : (!string.IsNullOrWhiteSpace(primaryDoc.OriginalEvaluatorName) ? primaryDoc.OriginalEvaluatorName : "Evaluator")));

            var targetRoleLabel = returnToChief ? "Chief of EOD" : "Evaluator";

            foreach (var doc in existingDocs)
            {
                doc.ApprovalStage = nextStage;
                doc.EndorsedToUserId = targetUserId;
                doc.EndorsedToName = targetName;
                doc.EndorsedToRole = targetRoleLabel;
                doc.RdApprovedByUserId = null;
                doc.RdApprovedByName = null;
                doc.RdApprovedAt = null;
                if (!returnToChief)
                {
                    doc.ChiefApprovedByUserId = null;
                    doc.ChiefApprovedByName = null;
                    doc.ChiefApprovedAt = null;
                }
                doc.IssuanceReturnRemarks = cleanRemarks;
                doc.IsServiceNotesLocked = nextStage != IssuanceApprovalStage.Draft;
                doc.LastModifiedAt = now;
            }
            if (nextStage == IssuanceApprovalStage.Draft)
            {
                app.IsServiceNotesLocked = false;
            }

            historyAction = $"Issuance Returned to {targetName} for Revision";
            responseMessage = $"Issuance returned to {targetName} for revision.";

            await RecordAndSaveAsync(app, userContext, historyAction, cleanRemarks, now, cancellationToken);

            if (_notificationDispatcher != null)
            {
                var body = $"{userContext.StaffName} returned issuance draft for {refNo} (Form #{primaryDoc.FormNumber}): {cleanRemarks}";
                if (targetUserId.HasValue && targetUserId.Value != Guid.Empty)
                {
                    await _notificationDispatcher.DispatchToUsersAsync(
                        userIds: new[] { targetUserId.Value },
                        tenantId: app.TenantId,
                        type: NotificationType.ApplicationReturned,
                        title: $"Issuance Returned for Revision ({refNo})",
                        body: body,
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"ISSUANCE_RETURNED:{app.Id}:{now:yyyyMMddHHmmss}",
                        targetRole: returnToChief ? "chief_eod" : "evaluator",
                        soundEvent: NotificationSoundEvents.ReturnedApplication,
                        excludeUserId: userContext.UserId,
                        cancellationToken: cancellationToken);
                }
                else
                {
                    await _notificationDispatcher.DispatchToTenantRolesAsync(
                        tenantId: app.TenantId,
                        roleKeywords: returnToChief ? new[] { "chief_eod", "chief", "supervisor" } : new[] { "evaluator", "engineer" },
                        type: NotificationType.ApplicationReturned,
                        title: $"Issuance Returned for Revision ({refNo})",
                        body: body,
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"ISSUANCE_RETURNED:{app.Id}:{now:yyyyMMddHHmmss}",
                        soundEvent: NotificationSoundEvents.ReturnedApplication,
                        fieldOfficeId: null,
                        excludeUserId: userContext.UserId,
                        cancellationToken: cancellationToken);
                }
            }
        }
        else
        {
            return ApiResponse<IssuedDocumentDto>.Fail($"Unsupported issuance transition action '{request.Action}'.");
        }

        _logger.LogInformation(
            "Issuance transition '{Action}' completed for Application {ApplicationId} by {StaffName}. New stage: {Stage}",
            request.Action, app.Id, userContext.StaffName, primaryDoc.ApprovalStage);

        return ApiResponse<IssuedDocumentDto>.Success(SaveIssuanceDraftCommandHandler.MapToDto(primaryDoc), responseMessage);
    }

    private async Task RecordAndSaveAsync(
        Domain.Entities.Application app,
        StaffUserContext userContext,
        string actionTitle,
        string? remarks,
        DateTime now,
        CancellationToken cancellationToken)
    {
        app.LastModifiedAt = now;
        await _repository.AddApplicationHistoryAsync(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Action = actionTitle,
            FromStatus = ApplicationStatus.ForIssuance,
            ToStatus = ApplicationStatus.ForIssuance,
            PerformedByUserId = userContext.UserId,
            StaffName = userContext.StaffName,
            StaffRole = userContext.StaffRole,
            Remarks = remarks,
            IsInternalOnly = true,
            TargetStage = EDGE.Application.Applications.Helpers.OfficerHandoffHelper.ResolveTargetStage(ApplicationStatus.ForIssuance, actionTitle),
            Timestamp = now
        }, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private async Task DispatchEndorsementNotificationAsync(
        Guid tenantId,
        Guid applicationId,
        string refNo,
        Guid? targetUserId,
        string[] roleKeywords,
        string targetRole,
        string title,
        string body,
        string referenceId,
        Guid? excludeUserId,
        CancellationToken cancellationToken)
    {
        if (_notificationDispatcher == null) return;

        if (targetUserId.HasValue && targetUserId.Value != Guid.Empty)
        {
            await _notificationDispatcher.DispatchToUsersAsync(
                userIds: new[] { targetUserId.Value },
                tenantId: tenantId,
                type: NotificationType.ApplicationEndorsed,
                title: title,
                body: body,
                actionUrl: $"/queue?applicationId={applicationId}",
                referenceId: referenceId,
                targetRole: targetRole,
                soundEvent: NotificationSoundEvents.EndorsedApplication,
                excludeUserId: excludeUserId,
                cancellationToken: cancellationToken);
        }
        else
        {
            await _notificationDispatcher.DispatchToTenantRolesAsync(
                tenantId: tenantId,
                roleKeywords: roleKeywords,
                type: NotificationType.ApplicationEndorsed,
                title: title,
                body: body,
                actionUrl: $"/queue?applicationId={applicationId}",
                referenceId: referenceId,
                soundEvent: NotificationSoundEvents.EndorsedApplication,
                fieldOfficeId: null,
                excludeUserId: excludeUserId,
                cancellationToken: cancellationToken);
        }
    }
}
