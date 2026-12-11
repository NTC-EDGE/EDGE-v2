using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.SetUacsAccountStatus;

public sealed record SetUacsAccountStatusCommand(Guid Id, bool IsActive) : IRequest<UacsAccountDto?>;

public class SetUacsAccountStatusCommandValidator : AbstractValidator<SetUacsAccountStatusCommand>
{
    public SetUacsAccountStatusCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("UACS Account ID is required.");
    }
}

public class SetUacsAccountStatusCommandHandler : IRequestHandler<SetUacsAccountStatusCommand, UacsAccountDto?>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public SetUacsAccountStatusCommandHandler(
        IUacsAccountRepository uacsAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _uacsAccountRepository = uacsAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<UacsAccountDto?> Handle(
        SetUacsAccountStatusCommand request,
        CancellationToken cancellationToken)
    {
        var account = await _uacsAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return null;
        }

        account.IsActive = request.IsActive;
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);
        var linkedFeeCounts = await _uacsAccountRepository.GetLinkedFeeCountsAsync(cancellationToken);
        var supersededCounts = await _uacsAccountRepository.GetSupersededAccountCountsAsync(cancellationToken);

        return UacsAccountValidationConstants.ToDto(account, byId, linkedFeeCounts, supersededCounts);
    }
}
