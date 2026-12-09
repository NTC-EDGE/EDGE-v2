using System;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.UacsAccounts.Commands.DeleteUacsAccount;

public sealed record DeleteUacsAccountCommand(Guid Id) : IRequest<bool>;

public class DeleteUacsAccountCommandValidator : AbstractValidator<DeleteUacsAccountCommand>
{
    public DeleteUacsAccountCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("UACS Account ID is required.");
    }
}

public class DeleteUacsAccountCommandHandler : IRequestHandler<DeleteUacsAccountCommand, bool>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public DeleteUacsAccountCommandHandler(
        IUacsAccountRepository uacsAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _uacsAccountRepository = uacsAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<bool> Handle(DeleteUacsAccountCommand request, CancellationToken cancellationToken)
    {
        var account = await _uacsAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return false;
        }

        bool hasDependents = await _uacsAccountRepository.HasDependentsAsync(account.Id, cancellationToken);
        if (hasDependents)
        {
            throw new InvalidOperationException(
                $"Cannot delete UACS account '{account.Code}' because Master Fees or superseded UACS accounts still reference it. Remap or deactivate it instead.");
        }

        _uacsAccountRepository.Delete(account);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return true;
    }
}
