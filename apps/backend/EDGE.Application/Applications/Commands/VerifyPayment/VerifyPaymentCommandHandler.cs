using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Models;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Applications.Commands.VerifyPayment;

public class VerifyPaymentCommandHandler : IRequestHandler<VerifyPaymentCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;
    private readonly ISystemConfigRepository? _systemConfigRepository;

    public VerifyPaymentCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IApplicationEmailNotificationService? emailNotificationService = null,
        ISystemConfigRepository? systemConfigRepository = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _emailNotificationService = emailNotificationService;
        _systemConfigRepository = systemConfigRepository;
    }

    public async Task<ApiResponse<bool>> Handle(VerifyPaymentCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var internalMaintCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (internalMaintCfg != null && string.Equals(internalMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<bool>.Fail(
                    "Internal Officer Portal is currently under scheduled maintenance. Cashier payment verifications and officer interactions are temporarily disabled.");
            }
        }

        var op = await _repository.GetOpByIdAsync(request.OpId, cancellationToken);

        if (op == null) return ApiResponse<bool>.Fail("Order of Payment not found.");
        if (op.Status != OpStatus.Processing && op.Status != OpStatus.Billed) return ApiResponse<bool>.Fail("OP is not in correct status.");

        // Validate OP Payment Amount: Ensure AmountReceived >= AmountDue before completing application
        if (request.AmountReceived < op.AmountDue)
        {
            return ApiResponse<bool>.Fail($"Amount received ({request.AmountReceived:F2}) is less than the required amount due ({op.AmountDue:F2}).");
        }

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Cashier", cancellationToken);

        Guid? validUserId = null;
        if (userContext.UserId.HasValue && await _repository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
        {
            validUserId = userContext.UserId.Value;
        }

        var prevOpStatus = op.Status;
        op.Status = OpStatus.Paid;
        op.OfficialReceiptNumber = request.OfficialReceiptNumber;
        op.AmountReceived = request.AmountReceived;
        op.VerifiedByCashierId = validUserId;
        op.PaidAt = DateTime.UtcNow;

        if (op.Application != null)
        {
            var prevAppStatus = op.Application.Status;
            var activeSiblingOps = op.Application.OrdersOfPayment?
                .Where(o => o.Status != OpStatus.Returned)
                .ToList();
            var allAppOpsPaid = activeSiblingOps == null ||
                                activeSiblingOps.Count == 0 ||
                                activeSiblingOps.All(o => o.Id == op.Id || o.Status == OpStatus.Paid);

            var nextAppStatus = allAppOpsPaid ? ApplicationStatus.ForIssuance : ApplicationStatus.PendingPayment;
            op.Application.Status = nextAppStatus;
            op.Application.LastModifiedAt = DateTime.UtcNow;

            await _repository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = op.ApplicationId,
                Action = allAppOpsPaid
                    ? $"Payment verified. OR: {request.OfficialReceiptNumber}. Forwarded for Document & License Issuance."
                    : $"Payment verified for OP #{op.OpNumber}. OR: {request.OfficialReceiptNumber}. Remaining Order(s) of Payment pending.",
                FromStatus = prevAppStatus,
                ToStatus = nextAppStatus,
                PerformedByUserId = validUserId,
                StaffName = userContext.StaffName,
                StaffRole = userContext.StaffRole,
                Remarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim(),
                IsInternalOnly = !string.IsNullOrWhiteSpace(request.Remarks),
                TargetStage = allAppOpsPaid ? "Issuing Officer" : "Cashier",
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        await _repository.AddOpHistoryAsync(new OpHistory
        {
            Id = Guid.NewGuid(),
            OrderOfPaymentId = op.Id,
            Action = $"Payment verified. OR: {request.OfficialReceiptNumber}",
            FromStatus = prevOpStatus,
            ToStatus = OpStatus.Paid,
            PerformedByUserId = validUserId,
            StaffName = userContext.StaffName,
            StaffRole = userContext.StaffRole,
            OfficialReceiptNumber = request.OfficialReceiptNumber,
            Remarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim(),
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_emailNotificationService != null && op.ApplicationId != Guid.Empty && op.Application?.Status == ApplicationStatus.ForIssuance)
        {
            await _emailNotificationService.SendPaymentConfirmedForIssuanceAsync(
                op.ApplicationId,
                request.OfficialReceiptNumber,
                request.AmountReceived,
                cancellationToken);
        }

        return ApiResponse<bool>.Success(true);
    }
}
