using System;
using System.Collections.Generic;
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
using EDGE.Application.Receipts.Helpers;
using EDGE.Application.Reports.Helpers;

namespace EDGE.Application.Receipts.Commands.Deposits.CreateBankDeposit;

public record CreateBankDepositCommand(
    Guid TenantId,
    string DepositSlipNumber,
    Guid BankAccountId,
    DateTime DepositDate,
    decimal CashAmount,
    decimal CheckAmount,
    List<Guid> OfficialReceiptIds,
    Guid? DepositSlipAttachmentId = null,
    string? Remarks = null,
    string? DepositCategory = null
) : IRequest<ApiResponse<BankDepositDto>>;

public class CreateBankDepositCommandValidator : AbstractValidator<CreateBankDepositCommand>
{
    public CreateBankDepositCommandValidator()
    {
        RuleFor(x => x.TenantId).NotEmpty().WithMessage("TenantId is required.");
        RuleFor(x => x.DepositSlipNumber).NotEmpty().MaximumLength(100).WithMessage("Deposit slip number is required.");
        RuleFor(x => x.BankAccountId).NotEmpty().WithMessage("Bank account is required.");
        RuleFor(x => x.DepositDate).NotEmpty().WithMessage("Deposit date is required.");
        RuleFor(x => x).Must(x => x.CashAmount > 0 || x.CheckAmount > 0 || (x.OfficialReceiptIds != null && x.OfficialReceiptIds.Count > 0))
            .WithMessage("Deposit must have at least cash, checks, or linked official receipts.");
    }
}

public class CreateBankDepositCommandHandler : IRequestHandler<CreateBankDepositCommand, ApiResponse<BankDepositDto>>
{
    private readonly IBankDepositRepository _depositRepository;
    private readonly IAgencyBankAccountRepository _bankAccountRepository;
    private readonly IOfficialReceiptRepository _receiptRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IUacsAccountRepository? _uacsAccountRepository;

    public CreateBankDepositCommandHandler(
        IBankDepositRepository depositRepository,
        IAgencyBankAccountRepository bankAccountRepository,
        IOfficialReceiptRepository receiptRepository,
        IUserRepository userRepository,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork,
        IUacsAccountRepository? uacsAccountRepository = null)
    {
        _depositRepository = depositRepository;
        _bankAccountRepository = bankAccountRepository;
        _receiptRepository = receiptRepository;
        _userRepository = userRepository;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
        _uacsAccountRepository = uacsAccountRepository;
    }

    public async Task<ApiResponse<BankDepositDto>> Handle(CreateBankDepositCommand request, CancellationToken cancellationToken)
    {
        var cashierContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Cashier", cancellationToken);

        var bankAccount = await _bankAccountRepository.GetByIdAsync(request.BankAccountId, cancellationToken);
        if (bankAccount == null || bankAccount.TenantId != request.TenantId)
        {
            return ApiResponse<BankDepositDto>.Fail("Agency bank account not found or does not belong to this tenant.");
        }

        if (!bankAccount.IsActive)
        {
            return ApiResponse<BankDepositDto>.Fail("Selected depository bank account is inactive. Activate it or choose an active account.");
        }

        var existsSlip = await _depositRepository.ExistsDepositSlipNumberAsync(request.TenantId, request.DepositSlipNumber.Trim(), null, cancellationToken);
        if (existsSlip)
        {
            return ApiResponse<BankDepositDto>.Fail($"Deposit slip number '{request.DepositSlipNumber}' already exists for this tenant.");
        }

        var candidateReceipts = new List<OfficialReceipt>();
        if (request.OfficialReceiptIds != null && request.OfficialReceiptIds.Count > 0)
        {
            foreach (var receiptId in request.OfficialReceiptIds.Distinct())
            {
                var receipt = await _receiptRepository.GetByIdWithDetailsAsync(receiptId, cancellationToken);
                if (receipt != null
                    && receipt.TenantId == request.TenantId
                    && receipt.Status == ReceiptStatus.Issued
                    && (receipt.DepositId == null || receipt.DstDepositId == null))
                {
                    candidateReceipts.Add(receipt);
                }
            }
        }

        UacsCatalogSnapshot? uacsCatalog = null;
        if (_uacsAccountRepository != null)
        {
            var (uacsAccounts, catalogFees) = await _uacsAccountRepository.GetCatalogDataAsync(cancellationToken);
            if (uacsAccounts.Count > 0)
            {
                uacsCatalog = UacsCatalogSnapshot.FromEntities(uacsAccounts, catalogFees);
            }
        }

        var remaining = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(candidateReceipts, uacsCatalog, remainingOnly: true);
        var isDstAccount = NgcdsFeeBucketClassifier.IsDstBankAccount(bankAccount);

        var requestedCategoryRaw = request.DepositCategory?.Trim();
        string? explicitCategory = string.Equals(requestedCategoryRaw, NgcdsFeeBucketClassifier.DepositCategoryDst, StringComparison.OrdinalIgnoreCase)
            ? NgcdsFeeBucketClassifier.DepositCategoryDst
            : string.Equals(requestedCategoryRaw, NgcdsFeeBucketClassifier.DepositCategoryOtherCollections, StringComparison.OrdinalIgnoreCase)
                ? NgcdsFeeBucketClassifier.DepositCategoryOtherCollections
                : null;

        var depositCategory = explicitCategory
            ?? (isDstAccount
                ? NgcdsFeeBucketClassifier.DepositCategoryDst
                : NgcdsFeeBucketClassifier.DepositCategoryOtherCollections);

        var linkedReceipts = new List<OfficialReceipt>();
        decimal legCash = request.CashAmount;
        decimal legCheck = request.CheckAmount;
        decimal legTotal = request.CashAmount + request.CheckAmount;

        if (candidateReceipts.Count > 0)
        {
            // Legacy/unscoped single-deposit request with both legs remaining must explicitly choose a single leg or separated deposit
            if (explicitCategory == null && remaining.RequiresSeparation)
            {
                return ApiResponse<BankDepositDto>.Fail(
                    $"Per NTC MO No. 007-07-2026 (BTr TC No. 03-2025), Documentary Stamp Tax (DST: PHP {remaining.DstTotal:N2}) must be deposited separately from Other Collections (PHP {remaining.OtherTotal:N2}). Select either Other Fees, DST, or Both.",
                    ApiErrorCode.Validation);
            }

            if (depositCategory == NgcdsFeeBucketClassifier.DepositCategoryDst)
            {
                if (!isDstAccount)
                {
                    return ApiResponse<BankDepositDto>.Fail(
                        "Per NTC MO No. 007-07-2026 (BTr TC No. 03-2025), Documentary Stamp Tax (DST) collections must be deposited to a designated DST depository bank account (e.g. BTr-BIR-Doc Stamp / 3402-2829-15).",
                        ApiErrorCode.Validation);
                }
                if (!remaining.HasDst)
                {
                    return ApiResponse<BankDepositDto>.Fail(
                        "Selected official receipts have no remaining undeposited Documentary Stamp Tax (DST).",
                        ApiErrorCode.Validation);
                }

                foreach (var r in candidateReceipts)
                {
                    if (r.DstDepositId != null) continue;
                    var perOrRemaining = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(new[] { r }, uacsCatalog, remainingOnly: true);
                    if (perOrRemaining.HasDst)
                    {
                        linkedReceipts.Add(r);
                    }
                }

                legCash = remaining.DstCash;
                legCheck = remaining.DstCheck;
                legTotal = remaining.DstTotal;
            }
            else
            {
                if (isDstAccount)
                {
                    return ApiResponse<BankDepositDto>.Fail(
                        "Per NTC MO No. 007-07-2026 (BTr TC No. 03-2025), non-DST collections cannot be deposited into a DST-only depository bank account (BTr-BIR-Doc Stamp). Select a Regular Agency / Other Collections depository account.",
                        ApiErrorCode.Validation);
                }
                if (!remaining.HasOtherCollections)
                {
                    return ApiResponse<BankDepositDto>.Fail(
                        "Selected official receipts have no remaining undeposited Other Collections.",
                        ApiErrorCode.Validation);
                }

                foreach (var r in candidateReceipts)
                {
                    if (r.DepositId != null) continue;
                    var perOrRemaining = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(new[] { r }, uacsCatalog, remainingOnly: true);
                    if (perOrRemaining.HasOtherCollections)
                    {
                        linkedReceipts.Add(r);
                    }
                }

                legCash = remaining.OtherCash;
                legCheck = remaining.OtherCheck;
                legTotal = remaining.OtherTotal;
            }
        }

        var deposit = new BankDeposit
        {
            TenantId = request.TenantId,
            DepositSlipNumber = request.DepositSlipNumber.Trim(),
            BankAccountId = request.BankAccountId,
            DepositDate = request.DepositDate,
            CashAmount = legCash,
            CheckAmount = legCheck,
            TotalAmount = legTotal,
            Status = DepositStatus.Deposited,
            DepositCategory = depositCategory,
            DepositedByUserId = cashierContext.UserId,
            DepositSlipAttachmentId = request.DepositSlipAttachmentId,
            Remarks = request.Remarks?.Trim()
        };

        foreach (var receipt in linkedReceipts)
        {
            var fullBreakdown = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(new[] { receipt }, uacsCatalog, remainingOnly: false);
            if (depositCategory == NgcdsFeeBucketClassifier.DepositCategoryDst)
            {
                receipt.DstDepositId = deposit.Id;
                deposit.DstReceipts.Add(receipt);
            }
            else
            {
                receipt.DepositId = deposit.Id;
                deposit.Receipts.Add(receipt);
            }

            bool otherDone = !fullBreakdown.HasOtherCollections || receipt.DepositId != null;
            bool dstDone = !fullBreakdown.HasDst || receipt.DstDepositId != null;
            if (otherDone && dstDone)
            {
                receipt.Status = ReceiptStatus.Deposited;
            }
        }

        await _depositRepository.AddAsync(deposit, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var dto = new BankDepositDto(
            deposit.Id,
            deposit.TenantId,
            deposit.DepositSlipNumber,
            deposit.BankAccountId,
            bankAccount.BankName,
            bankAccount.AccountNumber,
            bankAccount.AccountName,
            bankAccount.FundCluster,
            deposit.DepositDate,
            deposit.TotalAmount,
            deposit.CashAmount,
            deposit.CheckAmount,
            linkedReceipts.Count,
            deposit.Status,
            deposit.DepositedByUserId,
            cashierContext.StaffName,
            deposit.VerifiedByUserId,
            null,
            deposit.DepositSlipAttachmentId,
            deposit.Remarks,
            linkedReceipts.Select(r => new OfficialReceiptDto(
                r.Id,
                r.TenantId,
                r.OfficialReceiptNumber,
                r.BookletId,
                r.Booklet?.BookletNumber,
                r.OrderOfPaymentId,
                r.OrderOfPayment?.OpNumber,
                r.ApplicationId,
                r.Application?.ApplicationNumber,
                r.PayorName,
                r.PayorAddress,
                r.Amount,
                r.PaymentMethod,
                r.CheckNumber,
                r.CheckBank,
                r.CheckDate,
                r.DepositId,
                deposit.DepositSlipNumber,
                r.Status,
                r.IssuedAt,
                r.IssuedByUserId,
                null,
                r.CancelledAt,
                r.CancelledByUserId,
                null,
                r.CancellationReason,
                r.Remarks,
                r.LineItems.Select(l => new OfficialReceiptLineItemDto(l.Id, l.FeeCode, l.Description, l.Amount)).ToList(),
                r.DstDepositId
            )).ToList(),
            deposit.DepositCategory
        );

        return ApiResponse<BankDepositDto>.Success(dto, $"Bank deposit slip #{deposit.DepositSlipNumber} recorded successfully.");
    }
}
