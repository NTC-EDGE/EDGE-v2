using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Models;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Applications.Commands.ReturnSoa;

public class ReturnSoaCommandHandler : IRequestHandler<ReturnSoaCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public ReturnSoaCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<ApiResponse<bool>> Handle(ReturnSoaCommand request, CancellationToken cancellationToken)
    {
        StatementOfAccount? soa = null;
        if (request.SoaId.HasValue && request.SoaId.Value != Guid.Empty)
        {
            soa = await _repository.GetSoaByIdAsync(request.SoaId.Value, cancellationToken);
        }

        if (soa == null)
        {
            var targetAppId = (request.ApplicationId.HasValue && request.ApplicationId.Value != Guid.Empty)
                ? request.ApplicationId.Value
                : (request.SoaId.HasValue && request.SoaId.Value != Guid.Empty ? request.SoaId.Value : Guid.Empty);

            if (targetAppId != Guid.Empty)
            {
                var appLoaded = await _repository.GetByIdWithDetailsAsync(targetAppId, cancellationToken);
                if (appLoaded != null)
                {
                    soa = appLoaded.StatementsOfAccount.OrderByDescending(s => s.CreatedAt).FirstOrDefault(s => s.Status == SoaStatus.ForOrderOfPayment || s.Status == SoaStatus.Pending)
                          ?? appLoaded.StatementsOfAccount.OrderByDescending(s => s.CreatedAt).FirstOrDefault();
                    if (soa != null && soa.Application == null)
                    {
                        soa.Application = appLoaded;
                    }
                }
            }
        }

        if (soa == null) return ApiResponse<bool>.Fail("Statement of Account (SOA) not found for this return request.");
        if (soa.Status != SoaStatus.Pending && soa.Status != SoaStatus.ForOrderOfPayment && soa.Status != SoaStatus.Approved)
        {
            return ApiResponse<bool>.Fail("SOA must be in Pending or Approved status to return (or FOR Order of Payment).");
        }

        var app = soa.Application ?? await _repository.GetByIdWithDetailsAsync(soa.ApplicationId, cancellationToken) ?? await _repository.GetByIdAsync(soa.ApplicationId, cancellationToken);
        if (app != null)
        {
            if (app.Status == ApplicationStatus.ForIssuance ||
                app.Status == ApplicationStatus.Approved ||
                app.Status == ApplicationStatus.Completed ||
                (app.OrdersOfPayment != null && app.OrdersOfPayment.Any(o => !o.IsDeleted && o.Status == OpStatus.Paid)))
            {
                return ApiResponse<bool>.Fail("Cannot return an SOA after payment has been collected or the application has moved to issuance/completion.");
            }
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Accountant", cancellationToken);
        Guid? validUserId = null;
        if (userContext.UserId.HasValue && await _repository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
        {
            validUserId = userContext.UserId.Value;
        }

        var staffName = !string.IsNullOrWhiteSpace(userContext.StaffName) ? userContext.StaffName : "Accountant";
        var staffRole = !string.IsNullOrWhiteSpace(userContext.StaffRole) ? userContext.StaffRole : "Accountant";

        var prevSoaStatus = soa.Status;
        soa.Status = SoaStatus.Returned;
        // Preserve saved SOA Notes (soa.Remarks & soa.SoaNoteId) untouched; return reason is recorded in history and application remarks.

        await _repository.AddSoaHistoryAsync(new SoaHistory
        {
            Id = Guid.NewGuid(),
            StatementOfAccountId = soa.Id,
            Action = $"SOA returned. Reason: {request.Remarks}",
            FromStatus = prevSoaStatus,
            ToStatus = SoaStatus.Returned,
            PerformedByUserId = validUserId,
            StaffName = staffName,
            StaffRole = staffRole,
            Remarks = request.Remarks,
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        if (app != null)
        {
            var existingOp = app.OrdersOfPayment?.FirstOrDefault(o => o.StatementOfAccountId == soa.Id)
                             ?? app.OrdersOfPayment?.OrderByDescending(o => o.CreatedAt).FirstOrDefault(o => o.Status == OpStatus.Billed || o.Status == OpStatus.Processing);
            if (existingOp != null)
            {
                existingOp.Status = OpStatus.Returned;
                await _repository.AddOpHistoryAsync(new OpHistory
                {
                    Id = Guid.NewGuid(),
                    OrderOfPaymentId = existingOp.Id,
                    Action = $"Order of Payment returned. Reason: {request.Remarks}",
                    ToStatus = OpStatus.Returned,
                    PerformedByUserId = validUserId,
                    StaffName = staffName,
                    StaffRole = staffRole,
                    Remarks = request.Remarks,
                    Timestamp = DateTime.UtcNow
                }, cancellationToken);
            }

            var prevAppStatus = app.Status;
            app.Status = ApplicationStatus.ReturnedForEvaluation;
            app.IsServiceNotesLocked = false;
            app.Remarks = $"SOA returned by Accountant: {request.Remarks}";
            await _repository.UpdateAsync(app, cancellationToken);

            await _repository.AddApplicationStatusHistoryAsync(new ApplicationStatusHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Status = ApplicationStatus.ReturnedForEvaluation,
                Remarks = $"SOA returned by Accountant: {request.Remarks}",
                Timestamp = DateTime.UtcNow,
                UserId = validUserId
            }, cancellationToken);

            await _repository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = "SOA Returned to Evaluator",
                FromStatus = prevAppStatus,
                ToStatus = ApplicationStatus.ReturnedForEvaluation,
                PerformedByUserId = validUserId,
                StaffName = staffName,
                StaffRole = staffRole,
                Remarks = request.Remarks,
                IsInternalOnly = true,
                TargetStage = "Evaluator",
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_notificationDispatcher != null && app != null)
        {
            var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber) ? app.ReferenceNumber : app.Id.ToString("N")[..8].ToUpperInvariant();
            var assignedEvaluatorId = app.Histories?
                .Where(h => h.PerformedByUserId.HasValue && h.PerformedByUserId.Value != Guid.Empty &&
                            !string.IsNullOrWhiteSpace(h.StaffRole) &&
                            h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(h => h.Timestamp)
                .Select(h => h.PerformedByUserId)
                .FirstOrDefault();

            var body = !string.IsNullOrWhiteSpace(request.Remarks)
                ? $"Accountant ({staffName}) returned SOA for {refNo}: {request.Remarks}"
                : $"Accountant ({staffName}) returned SOA for {refNo} to Evaluator for revision.";

            if (assignedEvaluatorId.HasValue)
            {
                await _notificationDispatcher.DispatchToUsersAsync(
                    userIds: new[] { assignedEvaluatorId.Value },
                    tenantId: app.TenantId,
                    type: NotificationType.ApplicationReturned,
                    title: $"SOA Returned by Accountant ({refNo})",
                    body: body,
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"SOA_RETURNED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                    targetRole: "evaluator",
                    soundEvent: NotificationSoundEvents.ReturnedApplication,
                    excludeUserId: validUserId,
                    cancellationToken: cancellationToken);
            }
            else
            {
                await _notificationDispatcher.DispatchToTenantRolesAsync(
                    tenantId: app.TenantId,
                    roleKeywords: new[] { "evaluator" },
                    type: NotificationType.ApplicationReturned,
                    title: $"SOA Returned by Accountant ({refNo})",
                    body: body,
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"SOA_RETURNED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                    soundEvent: NotificationSoundEvents.ReturnedApplication,
                    fieldOfficeId: null,
                    excludeUserId: validUserId,
                    cancellationToken: cancellationToken);
            }
        }

        return ApiResponse<bool>.Success(true);
    }
}
