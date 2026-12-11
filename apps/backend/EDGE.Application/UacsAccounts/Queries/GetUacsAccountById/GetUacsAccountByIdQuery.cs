using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Queries.GetUacsAccountById;

public sealed record GetUacsAccountByIdQuery(Guid Id) : IRequest<UacsAccountDto?>;

public class GetUacsAccountByIdQueryValidator : AbstractValidator<GetUacsAccountByIdQuery>
{
    public GetUacsAccountByIdQueryValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("UACS Account ID is required.");
    }
}

public class GetUacsAccountByIdQueryHandler : IRequestHandler<GetUacsAccountByIdQuery, UacsAccountDto?>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;

    public GetUacsAccountByIdQueryHandler(IUacsAccountRepository uacsAccountRepository)
    {
        _uacsAccountRepository = uacsAccountRepository;
    }

    public async Task<UacsAccountDto?> Handle(
        GetUacsAccountByIdQuery request,
        CancellationToken cancellationToken)
    {
        var account = await _uacsAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return null;
        }

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);
        var linkedFeeCounts = await _uacsAccountRepository.GetLinkedFeeCountsAsync(cancellationToken);
        var supersededCounts = await _uacsAccountRepository.GetSupersededAccountCountsAsync(cancellationToken);

        return UacsAccountValidationConstants.ToDto(account, byId, linkedFeeCounts, supersededCounts);
    }
}
