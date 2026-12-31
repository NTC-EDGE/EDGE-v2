using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Receipts.Dtos;

namespace EDGE.Application.Receipts.Commands.BankAccounts.SetAgencyBankAccountStatus;

public record SetAgencyBankAccountStatusCommand(
    Guid Id,
    Guid TenantId,
    bool IsActive
) : IRequest<ApiResponse<AgencyBankAccountDto>>;

public class SetAgencyBankAccountStatusCommandValidator : AbstractValidator<SetAgencyBankAccountStatusCommand>
{
    public SetAgencyBankAccountStatusCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty().WithMessage("Bank account Id is required.");
    }
}

public class SetAgencyBankAccountStatusCommandHandler
    : IRequestHandler<SetAgencyBankAccountStatusCommand, ApiResponse<AgencyBankAccountDto>>
{
    private readonly IAgencyBankAccountRepository _bankAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public SetAgencyBankAccountStatusCommandHandler(
        IAgencyBankAccountRepository bankAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _bankAccountRepository = bankAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<AgencyBankAccountDto>> Handle(
        SetAgencyBankAccountStatusCommand request,
        CancellationToken cancellationToken)
    {
        var account = await _bankAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return ApiResponse<AgencyBankAccountDto>.NotFound("Agency bank account not found.");
        }

        if (request.TenantId != Guid.Empty && account.TenantId != request.TenantId)
        {
            return ApiResponse<AgencyBankAccountDto>.Fail("Agency bank account does not belong to this tenant.", ApiErrorCode.Forbidden);
        }

        account.IsActive = request.IsActive;
        await _bankAccountRepository.UpdateAsync(account, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var hasTransactions = await _bankAccountRepository.HasDepositsAsync(account.Id, cancellationToken);
        var depositCounts = hasTransactions
            ? await _bankAccountRepository.GetDepositCountsByTenantAsync(account.TenantId, cancellationToken)
            : new Dictionary<Guid, int>();
        depositCounts.TryGetValue(account.Id, out var count);

        var dto = new AgencyBankAccountDto(
            account.Id,
            account.TenantId,
            account.BankName,
            account.AccountName,
            account.AccountNumber,
            account.Branch,
            account.FundCluster,
            account.IsActive,
            account.Remarks,
            count,
            hasTransactions
        );

        var statusLabel = account.IsActive ? "activated" : "deactivated";
        return ApiResponse<AgencyBankAccountDto>.Success(dto, $"Agency bank account {statusLabel} successfully.");
    }
}
