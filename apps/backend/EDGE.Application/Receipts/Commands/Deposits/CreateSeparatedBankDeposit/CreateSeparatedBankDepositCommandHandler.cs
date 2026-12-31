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

namespace EDGE.Application.Receipts.Commands.Deposits.CreateSeparatedBankDeposit;

public record CreateSeparatedBankDepositCommand(
    Guid TenantId,
    DateTime DepositDate,
    List<Guid> OfficialReceiptIds,
    string OtherDepositSlipNumber,
    Guid OtherBankAccountId,
    string DstDepositSlipNumber,
    Guid DstBankAccountId,
    string? OtherRemarks = null,
    string? DstRemarks = null,
    Guid? DepositSlipAttachmentId = null
) : IRequest<ApiResponse<List<BankDepositDto>>>;

public class CreateSeparatedBankDepositCommandValidator : AbstractValidator<CreateSeparatedBankDepositCommand>
{
    public CreateSeparatedBankDepositCommandValidator()
    {
        RuleFor(x => x.TenantId).NotEmpty().WithMessage("TenantId is required.");
        RuleFor(x => x.DepositDate).NotEmpty().WithMessage("Deposit date is required.");
        RuleFor(x => x.OfficialReceiptIds)
            .NotNull()
            .Must(ids => ids != null && ids.Count > 0)
            .WithMessage("Select at least one official receipt to deposit.");
        RuleFor(x => x.OtherDepositSlipNumber)
            .NotEmpty()
            .MaximumLength(100)
            .WithMessage("Deposit slip number for Other Collections is required.");
        RuleFor(x => x.DstDepositSlipNumber)
            .NotEmpty()
            .MaximumLength(100)
            .WithMessage("Deposit slip number for Documentary Stamp Tax (DST) is required.");
        RuleFor(x => x.OtherBankAccountId).NotEmpty().WithMessage("Other Collections depository bank account is required.");
        RuleFor(x => x.DstBankAccountId).NotEmpty().WithMessage("DST depository bank account is required.");
        RuleFor(x => x)
            .Must(x => x.OtherBankAccountId != x.DstBankAccountId)
            .WithMessage("Per NTC MO No. 007-07-2026, DST and Other Collections must be deposited into separate depository bank accounts.");
        RuleFor(x => x)
            .Must(x => !string.Equals(x.OtherDepositSlipNumber?.Trim(), x.DstDepositSlipNumber?.Trim(), StringComparison.OrdinalIgnoreCase))
            .WithMessage("Per NTC MO No. 007-07-2026, DST and Other Collections require separate deposit slip numbers.");
    }
}

public class CreateSeparatedBankDepositCommandHandler
    : IRequestHandler<CreateSeparatedBankDepositCommand, ApiResponse<List<BankDepositDto>>>
{
    private readonly IBankDepositRepository _depositRepository;
    private readonly IAgencyBankAccountRepository _bankAccountRepository;
    private readonly IOfficialReceiptRepository _receiptRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IUacsAccountRepository? _uacsAccountRepository;

    public CreateSeparatedBankDepositCommandHandler(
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

    public async Task<ApiResponse<List<BankDepositDto>>> Handle(
        CreateSeparatedBankDepositCommand request,
        CancellationToken cancellationToken)
    {
        var cashierContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Cashier", cancellationToken);

        var otherBankAccount = await _bankAccountRepository.GetByIdAsync(request.OtherBankAccountId, cancellationToken);
        if (otherBankAccount == null || otherBankAccount.TenantId != request.TenantId)
        {
            return ApiResponse<List<BankDepositDto>>.Fail("Other Collections depository bank account not found or does not belong to this tenant.");
        }
        if (!otherBankAccount.IsActive)
        {
            return ApiResponse<List<BankDepositDto>>.Fail("Other Collections depository bank account is inactive.");
        }
        if (NgcdsFeeBucketClassifier.IsDstBankAccount(otherBankAccount))
        {
            return ApiResponse<List<BankDepositDto>>.Fail(
                "Per NTC MO No. 007-07-2026 (BTr TC No. 03-2025), select a Regular Agency / Other Collections depository account for non-DST fees (not a DST-only account).",
                ApiErrorCode.Validation);
        }

        var dstBankAccount = await _bankAccountRepository.GetByIdAsync(request.DstBankAccountId, cancellationToken);
        if (dstBankAccount == null || dstBankAccount.TenantId != request.TenantId)
        {
            return ApiResponse<List<BankDepositDto>>.Fail("DST depository bank account not found or does not belong to this tenant.");
        }
        if (!dstBankAccount.IsActive)
        {
            return ApiResponse<List<BankDepositDto>>.Fail("DST depository bank account is inactive.");
        }
        if (!NgcdsFeeBucketClassifier.IsDstBankAccount(dstBankAccount))
        {
            return ApiResponse<List<BankDepositDto>>.Fail(
                "Per NTC MO No. 007-07-2026 (BTr TC No. 03-2025), Documentary Stamp Tax (DST) must be deposited into a designated DST depository account (e.g. BTr-BIR-Doc Stamp / 3402-2829-15).",
                ApiErrorCode.Validation);
        }

        var otherSlip = request.OtherDepositSlipNumber.Trim();
        var dstSlip = request.DstDepositSlipNumber.Trim();

        if (await _depositRepository.ExistsDepositSlipNumberAsync(request.TenantId, otherSlip, null, cancellationToken))
        {
            return ApiResponse<List<BankDepositDto>>.Fail($"Deposit slip number '{otherSlip}' already exists for this tenant.");
        }
        if (await _depositRepository.ExistsDepositSlipNumberAsync(request.TenantId, dstSlip, null, cancellationToken))
        {
            return ApiResponse<List<BankDepositDto>>.Fail($"Deposit slip number '{dstSlip}' already exists for this tenant.");
        }

        var linkedReceipts = new List<OfficialReceipt>();
        foreach (var receiptId in request.OfficialReceiptIds.Distinct())
        {
            var receipt = await _receiptRepository.GetByIdWithDetailsAsync(receiptId, cancellationToken);
            if (receipt != null
                && receipt.TenantId == request.TenantId
                && receipt.Status == ReceiptStatus.Issued
                && (receipt.DepositId == null || receipt.DstDepositId == null))
            {
                linkedReceipts.Add(receipt);
            }
        }

        if (linkedReceipts.Count == 0)
        {
            return ApiResponse<List<BankDepositDto>>.Fail("No eligible undeposited official receipts found.");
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

        var separation = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(linkedReceipts, uacsCatalog, remainingOnly: true);
        if (!separation.RequiresSeparation)
        {
            return ApiResponse<List<BankDepositDto>>.Fail(
                "Selected official receipts do not contain both DST and Other Collections. Submit a standard single deposit instead.",
                ApiErrorCode.Validation);
        }

        var otherDeposit = new BankDeposit
        {
            TenantId = request.TenantId,
            DepositSlipNumber = otherSlip,
            BankAccountId = otherBankAccount.Id,
            DepositDate = request.DepositDate,
            CashAmount = separation.OtherCash,
            CheckAmount = separation.OtherCheck,
            TotalAmount = separation.OtherTotal,
            Status = DepositStatus.Deposited,
            DepositCategory = NgcdsFeeBucketClassifier.DepositCategoryOtherCollections,
            DepositedByUserId = cashierContext.UserId,
            DepositSlipAttachmentId = request.DepositSlipAttachmentId,
            Remarks = string.IsNullOrWhiteSpace(request.OtherRemarks)
                ? "Other Collections remittance separated per NTC MO No. 007-07-2026"
                : request.OtherRemarks.Trim()
        };

        var dstDeposit = new BankDeposit
        {
            TenantId = request.TenantId,
            DepositSlipNumber = dstSlip,
            BankAccountId = dstBankAccount.Id,
            DepositDate = request.DepositDate,
            CashAmount = separation.DstCash,
            CheckAmount = separation.DstCheck,
            TotalAmount = separation.DstTotal,
            Status = DepositStatus.Deposited,
            DepositCategory = NgcdsFeeBucketClassifier.DepositCategoryDst,
            DepositedByUserId = cashierContext.UserId,
            DepositSlipAttachmentId = request.DepositSlipAttachmentId,
            Remarks = string.IsNullOrWhiteSpace(request.DstRemarks)
                ? "Documentary Stamp Tax (DST) remittance separated per NTC MO No. 007-07-2026"
                : request.DstRemarks.Trim()
        };

        foreach (var receipt in linkedReceipts)
        {
            var perOrRemaining = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(new[] { receipt }, uacsCatalog, remainingOnly: true);
            var perOrFull = NgcdsFeeBucketClassifier.ComputeReceiptSeparation(new[] { receipt }, uacsCatalog, remainingOnly: false);

            if (perOrRemaining.HasOtherCollections && receipt.DepositId == null)
            {
                receipt.DepositId = otherDeposit.Id;
                otherDeposit.Receipts.Add(receipt);
            }
            if (perOrRemaining.HasDst && receipt.DstDepositId == null)
            {
                receipt.DstDepositId = dstDeposit.Id;
                dstDeposit.DstReceipts.Add(receipt);
            }

            bool otherDone = !perOrFull.HasOtherCollections || receipt.DepositId != null;
            bool dstDone = !perOrFull.HasDst || receipt.DstDepositId != null;
            if (otherDone && dstDone)
            {
                receipt.Status = ReceiptStatus.Deposited;
            }
        }

        await _depositRepository.AddAsync(otherDeposit, cancellationToken);
        await _depositRepository.AddAsync(dstDeposit, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var resultDtos = new List<BankDepositDto>
        {
            MapDepositDto(otherDeposit, otherBankAccount, cashierContext.StaffName, otherDeposit.Receipts),
            MapDepositDto(dstDeposit, dstBankAccount, cashierContext.StaffName, dstDeposit.DstReceipts)
        };

        return ApiResponse<List<BankDepositDto>>.Success(
            resultDtos,
            $"Separated deposits recorded per NTC MO No. 007-07-2026: Other Collections (#{otherSlip}) and DST (#{dstSlip}).");
    }

    private static BankDepositDto MapDepositDto(
        BankDeposit deposit,
        AgencyBankAccount bankAccount,
        string? cashierName,
        ICollection<OfficialReceipt> receipts)
    {
        return new BankDepositDto(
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
            receipts.Count,
            deposit.Status,
            deposit.DepositedByUserId,
            cashierName,
            deposit.VerifiedByUserId,
            null,
            deposit.DepositSlipAttachmentId,
            deposit.Remarks,
            receipts.Select(r => new OfficialReceiptDto(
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
    }
}
