using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.ServiceFees.DTOs;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.ServiceFees.Queries;

public record GetServiceFeesQuery(
    Guid? ServiceId = null,
    Guid? FeeId = null,
    bool? ActiveOnly = null,
    int? PageNumber = null,
    int? PageSize = null,
    string? SearchTerm = null
) : IRequest<PaginatedApiResponse<ServiceFeeGroupDto>>;

public class GetServiceFeesQueryHandler : IRequestHandler<GetServiceFeesQuery, PaginatedApiResponse<ServiceFeeGroupDto>>
{
    private readonly IServiceFeeRepository _serviceFeeRepository;

    public GetServiceFeesQueryHandler(IServiceFeeRepository serviceFeeRepository)
    {
        _serviceFeeRepository = serviceFeeRepository;
    }

    public async Task<PaginatedApiResponse<ServiceFeeGroupDto>> Handle(GetServiceFeesQuery request, CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? request.PageSize.Value : 10;

        var (serviceFees, totalGroupCount) = await _serviceFeeRepository.GetPagedByServiceAsync(
            request.ServiceId,
            request.FeeId,
            request.ActiveOnly,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken
        );

        var allDtos = serviceFees.Select(sf => new ServiceFeeDto(
            sf.Id,
            sf.ServiceId,
            sf.Service?.Name,
            sf.Service?.Code,
            sf.FeeId,
            sf.Fee?.Code,
            sf.Fee?.Name,
            sf.Amount,
            sf.IsActive,
            sf.CreatedAt
        )).ToList();

        var groups = allDtos
            .GroupBy(sf => new { sf.ServiceId, sf.ServiceName, sf.ServiceCode })
            .Select(g => new ServiceFeeGroupDto(
                g.Key.ServiceId,
                g.Key.ServiceName,
                g.Key.ServiceCode,
                g.Sum(x => x.Amount),
                g.ToList()
            ))
            .ToList();

        return new PaginatedApiResponse<ServiceFeeGroupDto>(groups, pageNumber, pageSize, totalGroupCount);
    }
}
