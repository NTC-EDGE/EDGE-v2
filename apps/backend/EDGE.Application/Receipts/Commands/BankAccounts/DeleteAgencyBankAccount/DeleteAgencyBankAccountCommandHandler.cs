using System;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Receipts.Commands.BankAccounts.DeleteAgencyBankAccount;

public record DeleteAgencyBankAccountCommand(
    Guid Id,
    Guid TenantId
) : IRequest<ApiResponse<bool>>;

public class DeleteAgencyBankAccountCommandValidator : AbstractValidator<DeleteAgencyBankAccountCommand>
{
    public DeleteAgencyBankAccountCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty().WithMessage("Bank account Id is required.");
    }
}

public class DeleteAgencyBankAccountCommandHandler
    : IRequestHandler<DeleteAgencyBankAccountCommand, ApiResponse<bool>>
{
    private readonly IAgencyBankAccountRepository _bankAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public DeleteAgencyBankAccountCommandHandler(
        IAgencyBankAccountRepository bankAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _bankAccountRepository = bankAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<bool>> Handle(
        DeleteAgencyBankAccountCommand request,
        CancellationToken cancellationToken)
    {
        var account = await _bankAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return ApiResponse<bool>.NotFound("Agency bank account not found.");
        }

        if (request.TenantId != Guid.Empty && account.TenantId != request.TenantId)
        {
            return ApiResponse<bool>.Fail("Agency bank account does not belong to this tenant.", ApiErrorCode.Forbidden);
        }

        var hasDeposits = await _bankAccountRepository.HasDepositsAsync(account.Id, cancellationToken);
        if (hasDeposits)
        {
            return ApiResponse<bool>.Fail(
                "This bank account has recorded deposit transactions and cannot be deleted. Set it to Inactive instead.",
                ApiErrorCode.Conflict);
        }

        await _bankAccountRepository.DeleteAsync(account, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return ApiResponse<bool>.Success(true, "Agency bank account deleted successfully.");
    }
}
