using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using MediatR;

namespace EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes;

public sealed partial class UpdateApplicationServiceNotesCommandHandler
    : IRequestHandler<UpdateApplicationServiceNotesCommand, UpdateApplicationServiceNotesResult>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly IServiceNoteRepository _serviceNoteRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserAuthorizationService? _userAuthorizationService;
    private readonly IUnitOfWork _unitOfWork;

    [GeneratedRegex(@"<[^>]+>", RegexOptions.CultureInvariant)]
    private static partial Regex HtmlTagRegex();

    public UpdateApplicationServiceNotesCommandHandler(
        IApplicationFullRepository applicationRepository,
        IServiceNoteRepository serviceNoteRepository,
        IUserRepository userRepository,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork,
        IUserAuthorizationService? userAuthorizationService = null)
    {
        _applicationRepository = applicationRepository;
        _serviceNoteRepository = serviceNoteRepository;
        _userRepository = userRepository;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
        _userAuthorizationService = userAuthorizationService;
    }

    public async Task<UpdateApplicationServiceNotesResult> Handle(
        UpdateApplicationServiceNotesCommand request,
        CancellationToken cancellationToken)
    {
        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            throw new NotFoundException($"Application '{request.ApplicationId}' was not found.");
        }

        var activeDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>())
            .Where(d => !d.IsDeleted)
            .ToList();

        var targetDoc = request.IssuedDocumentDetailId.HasValue
            ? activeDocs.FirstOrDefault(d => d.Id == request.IssuedDocumentDetailId.Value)
            : activeDocs.FirstOrDefault();

        bool isLocked = IsServiceNotesLocked(app, activeDocs, targetDoc);

        var userContext = await _userRepository.GetStaffUserContextAsync(
            _currentUserService.UserId,
            request.StaffRole ?? "Evaluator",
            cancellationToken);

        var actorName = !string.IsNullOrWhiteSpace(request.StaffName)
            ? request.StaffName.Trim()
            : userContext.StaffName;
        var actorRole = !string.IsNullOrWhiteSpace(request.StaffRole)
            ? request.StaffRole.Trim()
            : userContext.StaffRole;

        bool wasAmended = false;
        if (isLocked)
        {
            if (!request.IsAmendment)
            {
                throw new InvalidOperationException(
                    "Service notes are locked after approval and cannot be altered or deleted. Return the application or submit an authorized amendment with a reason if changes are required.");
            }

            if (!HasVisibleContent(request.ServiceNotes))
            {
                throw new InvalidOperationException("Approved service notes cannot be deleted or cleared.");
            }

            var canAmend = await CanPerformPostApprovalAmendmentAsync(userContext.StaffRole, cancellationToken);
            if (!canAmend)
            {
                throw new UnauthorizedAccessException(
                    "Only System Admins, Regional Admins, or Authorized Approvers can amend service notes after approval.");
            }

            wasAmended = true;
        }

        // Validate referenced template if provided
        Guid? resolvedNoteId = request.ServiceNoteId;
        if (resolvedNoteId.HasValue && resolvedNoteId.Value != Guid.Empty)
        {
            var template = await _serviceNoteRepository.GetByIdAsync(resolvedNoteId.Value, cancellationToken);
            if (template == null)
            {
                resolvedNoteId = null;
            }
        }
        else
        {
            resolvedNoteId = null;
        }

        var normalizedNotes = request.ServiceNotes.Trim();
        var previousNotes = targetDoc?.ServiceNotes ?? app.ServiceNotes ?? string.Empty;

        if (targetDoc != null)
        {
            targetDoc.ServiceNotes = normalizedNotes;
            targetDoc.ServiceNoteId = resolvedNoteId;
        }

        // Keep application-level snapshot in sync (for single apps or default bulk snapshot)
        if (!request.IssuedDocumentDetailId.HasValue || activeDocs.Count <= 1)
        {
            app.ServiceNotes = normalizedNotes;
            app.ServiceNoteId = resolvedNoteId;
        }

        if (wasAmended)
        {
            await _applicationRepository.AddCorrectionAuditTrailAsync(new CorrectionAuditTrail
            {
                ApplicationId = app.Id,
                Category = "Service Notes Amendment",
                FieldName = targetDoc != null ? $"ServiceNotes ({targetDoc.FormNumber})" : "ServiceNotes",
                OldValue = previousNotes,
                NewValue = normalizedNotes,
                CorrectedByStaff = $"{actorName} ({actorRole}) — Reason: {request.AmendmentReason?.Trim()}",
                CorrectedAt = DateTime.UtcNow
            }, cancellationToken);

            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                ApplicationId = app.Id,
                Action = "Service Notes Amended",
                FromStatus = app.Status,
                ToStatus = app.Status,
                PerformedByUserId = userContext.UserId,
                StaffName = actorName,
                StaffRole = actorRole,
                Remarks = $"Service notes amended: {request.AmendmentReason?.Trim()}",
                IsInternalOnly = true,
                TargetStage = null,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }
        else if (!string.Equals(previousNotes, normalizedNotes, StringComparison.Ordinal))
        {
            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                ApplicationId = app.Id,
                Action = "Service Notes Updated",
                FromStatus = app.Status,
                ToStatus = app.Status,
                PerformedByUserId = userContext.UserId,
                StaffName = actorName,
                StaffRole = actorRole,
                Remarks = "Updated printable document service notes.",
                IsInternalOnly = true,
                TargetStage = null,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return new UpdateApplicationServiceNotesResult(
            app.Id,
            resolvedNoteId,
            normalizedNotes,
            IsServiceNotesLocked(app, activeDocs, targetDoc),
            wasAmended);
    }

    public static bool IsServiceNotesLocked(
        Domain.Entities.Application app,
        IReadOnlyCollection<IssuedDocumentDetail>? activeDocs = null,
        IssuedDocumentDetail? targetDoc = null)
    {
        if (targetDoc != null)
        {
            if (targetDoc.IsServiceNotesLocked ||
                targetDoc.ApprovalStage == IssuanceApprovalStage.PendingChiefApproval ||
                targetDoc.ApprovalStage == IssuanceApprovalStage.PendingRdApproval ||
                targetDoc.ApprovalStage == IssuanceApprovalStage.ApprovedForRelease ||
                targetDoc.ApprovalStage == IssuanceApprovalStage.Released)
            {
                return true;
            }
        }

        if (activeDocs != null && activeDocs.Any(d =>
                d.IsServiceNotesLocked ||
                d.ApprovalStage == IssuanceApprovalStage.PendingChiefApproval ||
                d.ApprovalStage == IssuanceApprovalStage.PendingRdApproval ||
                d.ApprovalStage == IssuanceApprovalStage.ApprovedForRelease ||
                d.ApprovalStage == IssuanceApprovalStage.Released))
        {
            return true;
        }

        if (app.Status == ApplicationStatus.Evaluating ||
            app.Status == ApplicationStatus.ReturnedForEvaluation)
        {
            return false;
        }

        if (app.Status == ApplicationStatus.ForIssuance)
        {
            // Editable during pre-approval Draft stage (or before any draft exists)
            return app.IsServiceNotesLocked;
        }

        // ForAccountant, PendingPayment, Approved, Completed, Rejected, Cancelled, Returned (to client)
        return true;
    }

    private async Task<bool> CanPerformPostApprovalAmendmentAsync(string staffRole, CancellationToken cancellationToken)
    {
        if (_currentUserService.IsAdminClaim ||
            _currentUserService.IsSuperAdminClaim ||
            AdministrativeIdentityPolicy.IsAdministrativeRole(staffRole))
        {
            return true;
        }

        if (_userAuthorizationService != null)
        {
            if (await _userAuthorizationService.HasPermissionAsync(Permissions.SystemAdmin, cancellationToken) ||
                await _userAuthorizationService.HasPermissionAsync(Permissions.ApproveApplication, cancellationToken) ||
                await _userAuthorizationService.HasPermissionAsync(Permissions.ManageUsers, cancellationToken))
            {
                return true;
            }
        }

        return false;
    }

    private static bool HasVisibleContent(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var stripped = HtmlTagRegex().Replace(raw, string.Empty).Replace("&nbsp;", " ");
        return !string.IsNullOrWhiteSpace(stripped);
    }
}
