using MediatR;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Fees.DTOs;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Fees.Queries;

public record GetFeesQuery(
    bool? ActiveOnly = null,
    int? PageNumber = null,
    int? PageSize = null,
    string? SearchTerm = null
) : IRequest<PaginatedApiResponse<FeeDto>>;

public class GetFeesQueryHandler : IRequestHandler<GetFeesQuery, PaginatedApiResponse<FeeDto>>
{
    private readonly IFeeRepository _feeRepository;

    public GetFeesQueryHandler(IFeeRepository feeRepository)
    {
        _feeRepository = feeRepository;
    }

    public async Task<PaginatedApiResponse<FeeDto>> Handle(GetFeesQuery request, CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? request.PageSize.Value : 10;

        var (items, totalCount) = await _feeRepository.GetPagedAsync(
            request.ActiveOnly,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken);

        var dtos = items.Select(f => new FeeDto(
            f.Id,
            f.Code,
            f.Name,
            f.Description,
            f.IsActive,
            f.CreatedAt,
            f.UacsAccountId,
            f.UacsAccount?.Code,
            f.UacsAccount?.Title
        )).ToList();

        return new PaginatedApiResponse<FeeDto>(dtos, pageNumber, pageSize, totalCount);
    }
}
