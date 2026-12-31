using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Models;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Applications.Commands.ReturnOp;

public class ReturnOpCommandHandler : IRequestHandler<ReturnOpCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public ReturnOpCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IApplicationEmailNotificationService? emailNotificationService = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _emailNotificationService = emailNotificationService;
        _systemConfigRepository = systemConfigRepository;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<ApiResponse<bool>> Handle(ReturnOpCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<bool>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Cashier actions and officer interactions are temporarily disabled.");
            }
        }

        var op = await _repository.GetOpByIdAsync(request.OpId, cancellationToken);

        if (op == null) return ApiResponse<bool>.Fail("Order of Payment not found.");
        if (op.Status == OpStatus.Paid)
        {
            return ApiResponse<bool>.Fail("Cannot return a paid Order of Payment. Cancel the Official Receipt first if a correction is needed.");
        }

        var app = await _repository.GetByIdWithDetailsAsync(op.ApplicationId, cancellationToken)
                  ?? await _repository.GetByIdAsync(op.ApplicationId, cancellationToken);
        if (app != null && (app.Status == ApplicationStatus.ForIssuance || app.Status == ApplicationStatus.Approved || app.Status == ApplicationStatus.Completed))
        {
            return ApiResponse<bool>.Fail("Cannot return Order of Payment after the application has moved to issuance or completion.");
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Cashier", cancellationToken);

        Guid? validUserId = null;
        if (userContext.UserId.HasValue && await _repository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
        {
            validUserId = userContext.UserId.Value;
        }

        op.Status = OpStatus.Returned;
        op.Remarks = request.Remarks;
        op.AmountReceived = 0;
        op.PaymentMethod = null;
        op.CheckNumber = null;
        op.CheckBank = null;
        op.CheckDate = null;
        op.PaidAt = null;
        op.OfficialReceiptNumber = null;

        await _repository.AddOpHistoryAsync(new OpHistory
        {
            Id = Guid.NewGuid(),
            OrderOfPaymentId = op.Id,
            Action = $"OP returned to {request.ReturnTo}. Reason: {request.Remarks}",
            ToStatus = OpStatus.Returned,
            PerformedByUserId = validUserId,
            StaffName = userContext.StaffName,
            StaffRole = userContext.StaffRole,
            Remarks = request.Remarks,
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        if (op.StatementOfAccount != null)
        {
            var soa = op.StatementOfAccount;
            var prevSoaStatus = soa.Status;
            var nextSoaStatus = request.ReturnTo == ReturnTarget.Accountant
                ? SoaStatus.ForOrderOfPayment
                : SoaStatus.Returned;
            soa.Status = nextSoaStatus;

            await _repository.AddSoaHistoryAsync(new SoaHistory
            {
                Id = Guid.NewGuid(),
                StatementOfAccountId = soa.Id,
                Action = $"SOA returned along with OP to {request.ReturnTo}. Reason: {request.Remarks}",
                FromStatus = prevSoaStatus,
                ToStatus = nextSoaStatus,
                PerformedByUserId = validUserId,
                StaffName = userContext.StaffName,
                StaffRole = userContext.StaffRole,
                Remarks = request.Remarks,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        if (app != null)
        {
            var targetAppStatus = request.ReturnTo switch
            {
                ReturnTarget.Accountant => ApplicationStatus.ReturnedForOp,
                ReturnTarget.Supervisor => ApplicationStatus.Evaluating,
                _ => ApplicationStatus.ReturnedForEvaluation
            };

            var actionName = request.ReturnTo switch
            {
                ReturnTarget.Accountant => "OP Returned to Accountant",
                ReturnTarget.Supervisor => "OP Endorsed to Supervisor",
                _ => "OP Returned to Evaluator"
            };

            var targetStage = request.ReturnTo switch
            {
                ReturnTarget.Accountant => "Accountant",
                ReturnTarget.Supervisor => "Supervisor",
                _ => "Evaluator"
            };

            var prevAppStatus = app.Status;
            app.Status = targetAppStatus;
            if (targetAppStatus == ApplicationStatus.ReturnedForEvaluation || targetAppStatus == ApplicationStatus.Evaluating)
            {
                app.IsServiceNotesLocked = false;
            }
            app.Remarks = $"Order of Payment returned by Cashier: {request.Remarks}";
            await _repository.UpdateAsync(app, cancellationToken);

            await _repository.AddApplicationStatusHistoryAsync(new ApplicationStatusHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Status = targetAppStatus,
                Remarks = $"Order of Payment returned by Cashier: {request.Remarks}",
                Timestamp = DateTime.UtcNow,
                UserId = validUserId
            }, cancellationToken);

            await _repository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = actionName,
                FromStatus = prevAppStatus,
                ToStatus = targetAppStatus,
                PerformedByUserId = validUserId,
                StaffName = userContext.StaffName,
                StaffRole = userContext.StaffRole,
                Remarks = request.Remarks,
                IsInternalOnly = true,
                TargetStage = targetStage,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Strictly notify ONLY the internal target role/officer of the OP return — NEVER the external Client!
        if (_notificationDispatcher != null && app != null)
        {
            var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber) ? app.ReferenceNumber : app.Id.ToString("N")[..8].ToUpperInvariant();
            var remarksText = !string.IsNullOrWhiteSpace(request.Remarks) ? $": {request.Remarks}" : string.Empty;

            if (request.ReturnTo == ReturnTarget.Accountant)
            {
                await _notificationDispatcher.DispatchToTenantRolesAsync(
                    tenantId: app.TenantId,
                    roleKeywords: new[] { "accountant" },
                    type: NotificationType.ApplicationReturned,
                    title: $"OP Returned by Cashier ({refNo})",
                    body: $"Cashier ({userContext.StaffName}) returned Order of Payment for {refNo} to Accounting{remarksText}.",
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"OP_RETURNED_ACCT:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                    soundEvent: NotificationSoundEvents.ReturnedApplication,
                    fieldOfficeId: null,
                    excludeUserId: validUserId,
                    cancellationToken: cancellationToken);
            }
            else if (request.ReturnTo == ReturnTarget.Supervisor)
            {
                await _notificationDispatcher.DispatchToTenantRolesAsync(
                    tenantId: app.TenantId,
                    roleKeywords: new[] { "chief_eod" },
                    type: NotificationType.ApplicationReturned,
                    title: $"OP Endorsed to Supervisor ({refNo})",
                    body: $"Cashier ({userContext.StaffName}) endorsed Order of Payment for {refNo} to Supervisor{remarksText}.",
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"OP_RETURNED_SUP:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                    soundEvent: NotificationSoundEvents.ReturnedApplication,
                    fieldOfficeId: null,
                    excludeUserId: validUserId,
                    cancellationToken: cancellationToken);
            }
            else
            {
                var assignedEvaluatorId = app.Histories?
                    .Where(h => h.PerformedByUserId.HasValue && h.PerformedByUserId.Value != Guid.Empty &&
                                !string.IsNullOrWhiteSpace(h.StaffRole) &&
                                h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))
                    .OrderByDescending(h => h.Timestamp)
                    .Select(h => h.PerformedByUserId)
                    .FirstOrDefault();

                if (assignedEvaluatorId.HasValue)
                {
                    await _notificationDispatcher.DispatchToUsersAsync(
                        userIds: new[] { assignedEvaluatorId.Value },
                        tenantId: app.TenantId,
                        type: NotificationType.ApplicationReturned,
                        title: $"OP Returned to Evaluator ({refNo})",
                        body: $"Cashier ({userContext.StaffName}) returned Order of Payment for {refNo} to Evaluator{remarksText}.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"OP_RETURNED_EVAL:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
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
                        title: $"OP Returned to Evaluator ({refNo})",
                        body: $"Cashier ({userContext.StaffName}) returned Order of Payment for {refNo} to Evaluator{remarksText}.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"OP_RETURNED_EVAL:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                        soundEvent: NotificationSoundEvents.ReturnedApplication,
                        fieldOfficeId: null,
                        excludeUserId: validUserId,
                        cancellationToken: cancellationToken);
                }
            }
        }

        return ApiResponse<bool>.Success(true);
    }
}
