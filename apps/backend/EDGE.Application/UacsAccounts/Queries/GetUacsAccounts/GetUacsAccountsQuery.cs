using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Queries.GetUacsAccounts;

public sealed record GetUacsAccountsQuery(
    bool? ActiveOnly = null,
    bool? IncludeTax = null,
    string? SearchTerm = null,
    int? PageNumber = null,
    int? PageSize = null
) : IRequest<PaginatedApiResponse<UacsAccountDto>>;

public class GetUacsAccountsQueryValidator : AbstractValidator<GetUacsAccountsQuery>
{
    public GetUacsAccountsQueryValidator()
    {
        When(x => x.PageNumber.HasValue, () =>
        {
            RuleFor(x => x.PageNumber!.Value)
                .GreaterThan(0).WithMessage("Page number must be greater than 0.");
        });

        When(x => x.PageSize.HasValue, () =>
        {
            RuleFor(x => x.PageSize!.Value)
                .InclusiveBetween(1, 500).WithMessage("Page size must be between 1 and 500.");
        });
    }
}

public class GetUacsAccountsQueryHandler : IRequestHandler<GetUacsAccountsQuery, PaginatedApiResponse<UacsAccountDto>>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;

    public GetUacsAccountsQueryHandler(IUacsAccountRepository uacsAccountRepository)
    {
        _uacsAccountRepository = uacsAccountRepository;
    }

    public async Task<PaginatedApiResponse<UacsAccountDto>> Handle(
        GetUacsAccountsQuery request,
        CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? request.PageSize.Value : 50;

        var (items, totalCount) = await _uacsAccountRepository.GetPagedAsync(
            request.ActiveOnly,
            request.IncludeTax,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken);

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);
        var linkedFeeCounts = await _uacsAccountRepository.GetLinkedFeeCountsAsync(cancellationToken);
        var supersededCounts = await _uacsAccountRepository.GetSupersededAccountCountsAsync(cancellationToken);

        var dtos = items
            .Select(a => UacsAccountValidationConstants.ToDto(a, byId, linkedFeeCounts, supersededCounts))
            .ToList();

        return new PaginatedApiResponse<UacsAccountDto>(dtos, pageNumber, pageSize, totalCount);
    }
}
