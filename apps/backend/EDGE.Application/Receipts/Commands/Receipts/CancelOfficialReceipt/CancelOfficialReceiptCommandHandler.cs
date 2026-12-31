using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Receipts.Dtos;

namespace EDGE.Application.Receipts.Commands.Receipts.CancelOfficialReceipt;

public record CancelOfficialReceiptCommand(
    Guid Id,
    string CancellationReason
) : IRequest<ApiResponse<OfficialReceiptDto>>;

public class CancelOfficialReceiptCommandValidator : AbstractValidator<CancelOfficialReceiptCommand>
{
    public CancelOfficialReceiptCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty().WithMessage("Official Receipt Id is required.");
        RuleFor(x => x.CancellationReason).NotEmpty().MaximumLength(500).WithMessage("Cancellation reason is required.");
    }
}

public class CancelOfficialReceiptCommandHandler : IRequestHandler<CancelOfficialReceiptCommand, ApiResponse<OfficialReceiptDto>>
{
    private readonly IOfficialReceiptRepository _receiptRepository;
    private readonly IApplicationFullRepository _appRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public CancelOfficialReceiptCommandHandler(
        IOfficialReceiptRepository receiptRepository,
        IApplicationFullRepository appRepository,
        IUserRepository userRepository,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _receiptRepository = receiptRepository;
        _appRepository = appRepository;
        _userRepository = userRepository;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<ApiResponse<OfficialReceiptDto>> Handle(CancelOfficialReceiptCommand request, CancellationToken cancellationToken)
    {
        var cashierContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Cashier", cancellationToken);

        var receipt = await _receiptRepository.GetByIdWithDetailsAsync(request.Id, cancellationToken);
        if (receipt == null)
        {
            return ApiResponse<OfficialReceiptDto>.Fail("Official Receipt not found.");
        }

        if (receipt.Status == ReceiptStatus.Cancelled)
        {
            return ApiResponse<OfficialReceiptDto>.Fail("Official Receipt is already cancelled.");
        }

        if (receipt.Status == ReceiptStatus.Deposited || receipt.DepositId != null || receipt.DstDepositId != null)
        {
            return ApiResponse<OfficialReceiptDto>.Fail("Cannot cancel an Official Receipt that has already been deposited to the bank.");
        }

        Guid? validCancelledByUserId = null;
        if (cashierContext.UserId.HasValue && await _appRepository.UserExistsAsync(cashierContext.UserId.Value, cancellationToken))
        {
            validCancelledByUserId = cashierContext.UserId.Value;
        }

        receipt.Status = ReceiptStatus.Cancelled;
        receipt.CancelledAt = DateTime.UtcNow;
        receipt.CancelledByUserId = validCancelledByUserId;
        receipt.CancellationReason = request.CancellationReason.Trim();

        // If tied to an Order of Payment, revert OP status to Billed/Processing so it can be settled again or corrected
        EDGE.Domain.Entities.Application? cancelledApp = null;
        if (receipt.OrderOfPaymentId.HasValue)
        {
            var op = await _appRepository.GetOpByIdAsync(receipt.OrderOfPaymentId.Value, cancellationToken);
            if (op != null)
            {
                cancelledApp = op.Application;
                var allOpReceipts = await _receiptRepository.GetByOrderOfPaymentIdAsync(op.Id, cancellationToken);
                var remainingValidReceipts = (allOpReceipts ?? Enumerable.Empty<OfficialReceipt>())
                    .Where(r => r.Id != receipt.Id && r.Status != ReceiptStatus.Cancelled)
                    .OrderBy(r => r.IssuedAt)
                    .ToList();

                var prevOpStatus = op.Status;
                var remainingAmount = remainingValidReceipts.Sum(r => r.Amount);
                var remainingOrNumbers = remainingValidReceipts
                    .Select(r => r.OfficialReceiptNumber)
                    .Where(n => !string.IsNullOrWhiteSpace(n))
                    .Distinct()
                    .ToList();

                op.AmountReceived = remainingAmount;
                op.OfficialReceiptNumber = remainingOrNumbers.Count > 0 ? string.Join(", ", remainingOrNumbers) : null;
                op.Status = remainingValidReceipts.Count > 0 ? OpStatus.Processing : OpStatus.Billed;
                op.PaidAt = null;

                Guid? validUserId = null;
                if (cashierContext.UserId.HasValue && await _appRepository.UserExistsAsync(cashierContext.UserId.Value, cancellationToken))
                {
                    validUserId = cashierContext.UserId.Value;
                }

                await _appRepository.AddOpHistoryAsync(new OpHistory
                {
                    Id = Guid.NewGuid(),
                    OrderOfPaymentId = op.Id,
                    Action = $"Official Receipt #{receipt.OfficialReceiptNumber} cancelled. Reason: {receipt.CancellationReason}",
                    FromStatus = prevOpStatus,
                    ToStatus = op.Status,
                    PerformedByUserId = validUserId,
                    StaffName = cashierContext.StaffName,
                    StaffRole = cashierContext.StaffRole,
                    OfficialReceiptNumber = receipt.OfficialReceiptNumber,
                    Timestamp = DateTime.UtcNow
                }, cancellationToken);

                if (op.Application != null)
                {
                    var prevAppStatus = op.Application.Status;
                    op.Application.Status = ApplicationStatus.PendingPayment;
                    op.Application.Remarks = $"Official Receipt #{receipt.OfficialReceiptNumber} cancelled ({receipt.CancellationReason}). Returned to Pending Payment.";

                    await _appRepository.AddApplicationStatusHistoryAsync(new ApplicationStatusHistory
                    {
                        Id = Guid.NewGuid(),
                        ApplicationId = op.ApplicationId,
                        Status = ApplicationStatus.PendingPayment,
                        Remarks = op.Application.Remarks,
                        Timestamp = DateTime.UtcNow,
                        UserId = validUserId
                    }, cancellationToken);

                    await _appRepository.AddApplicationHistoryAsync(new ApplicationHistory
                    {
                        Id = Guid.NewGuid(),
                        ApplicationId = op.ApplicationId,
                        Action = $"Official Receipt #{receipt.OfficialReceiptNumber} cancelled. Status reverted to Pending Payment.",
                        FromStatus = prevAppStatus,
                        ToStatus = ApplicationStatus.PendingPayment,
                        PerformedByUserId = validUserId,
                        StaffName = cashierContext.StaffName,
                        StaffRole = cashierContext.StaffRole,
                        Remarks = receipt.CancellationReason,
                        Timestamp = DateTime.UtcNow
                    }, cancellationToken);
                }
            }
        }

        await _receiptRepository.UpdateAsync(receipt, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_notificationDispatcher != null && cancelledApp != null)
        {
            var app = cancelledApp;
            var refNo = !string.IsNullOrWhiteSpace(app.ReferenceNumber) ? app.ReferenceNumber : app.Id.ToString("N")[..8].ToUpperInvariant();
            if (app.UserId.HasValue && app.UserId.Value != Guid.Empty)
            {
                await _notificationDispatcher.DispatchToUsersAsync(
                    userIds: new[] { app.UserId.Value },
                    tenantId: app.TenantId,
                    type: NotificationType.ApplicationReturned,
                    title: $"Official Receipt Cancelled ({refNo})",
                    body: $"Official Receipt #{receipt.OfficialReceiptNumber} was cancelled ({receipt.CancellationReason}). Status reverted to Pending Payment.",
                    actionUrl: $"/my-applications?applicationId={app.Id}",
                    referenceId: $"OR_CANCELLED:{receipt.Id}",
                    targetRole: "client",
                    soundEvent: NotificationSoundEvents.ReturnedApplication,
                    cancellationToken: cancellationToken);
            }

            await _notificationDispatcher.DispatchToTenantRolesAsync(
                tenantId: app.TenantId,
                roleKeywords: new[] { "accountant", "evaluator" },
                type: NotificationType.ApplicationReturned,
                title: $"Official Receipt #{receipt.OfficialReceiptNumber} Cancelled ({refNo})",
                body: $"Status for {refNo} reverted to Pending Payment. Reason: {receipt.CancellationReason}",
                actionUrl: $"/queue?applicationId={app.Id}",
                referenceId: $"OR_CANCELLED_STAFF:{receipt.Id}",
                soundEvent: NotificationSoundEvents.ReturnedApplication,
                fieldOfficeId: null,
                excludeUserId: cashierContext.UserId,
                cancellationToken: cancellationToken);
        }

        string? issuedByName = null;
        if (receipt.IssuedByUserId.HasValue)
        {
            var user = await _userRepository.GetByIdAsync(receipt.IssuedByUserId.Value, cancellationToken);
            issuedByName = user != null ? $"{user.FirstName} {user.LastName}".Trim() : null;
        }

        var dto = new OfficialReceiptDto(
            receipt.Id,
            receipt.TenantId,
            receipt.OfficialReceiptNumber,
            receipt.BookletId,
            receipt.Booklet?.BookletNumber,
            receipt.OrderOfPaymentId,
            receipt.OrderOfPayment?.OpNumber,
            receipt.ApplicationId,
            receipt.Application?.ApplicationNumber,
            receipt.PayorName,
            receipt.PayorAddress,
            receipt.Amount,
            receipt.PaymentMethod,
            receipt.CheckNumber,
            receipt.CheckBank,
            receipt.CheckDate,
            receipt.DepositId,
            receipt.Deposit?.DepositSlipNumber,
            receipt.Status,
            receipt.IssuedAt,
            receipt.IssuedByUserId,
            issuedByName,
            receipt.CancelledAt,
            receipt.CancelledByUserId,
            cashierContext.StaffName,
            receipt.CancellationReason,
            receipt.Remarks,
            receipt.LineItems.Select(l => new OfficialReceiptLineItemDto(l.Id, l.FeeCode, l.Description, l.Amount)).ToList()
        );

        return ApiResponse<OfficialReceiptDto>.Success(dto, $"Official Receipt #{receipt.OfficialReceiptNumber} cancelled successfully.");
    }
}
