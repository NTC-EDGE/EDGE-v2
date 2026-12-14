using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Services.Dtos;

namespace EDGE.Application.Services.Queries.GetServices;

public class GetServicesQueryHandler : IRequestHandler<GetServicesQuery, PaginatedApiResponse<ServiceDto>>
{
    private readonly IServiceRepository _serviceRepository;

    public GetServicesQueryHandler(IServiceRepository serviceRepository)
    {
        _serviceRepository = serviceRepository;
    }

    public async Task<PaginatedApiResponse<ServiceDto>> Handle(GetServicesQuery request, CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? Math.Min(request.PageSize.Value, 500) : 10;

        var (services, totalCount) = await _serviceRepository.GetPagedAsync(
            request.ServiceCategoryId,
            request.TenantId,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken);

        var dtos = services.Select(s => new ServiceDto
        {
            Id = s.Id,
            ServiceCategoryId = s.ServiceCategoryId,
            ServiceCategoryName = s.ServiceCategory?.Name ?? string.Empty,
            ServiceCategoryCode = s.ServiceCategory?.Code ?? string.Empty,
            ServiceCategoryType = s.ServiceCategory?.Type.ToString() ?? string.Empty,
            Name = s.Name,
            Group = s.Group,
            Code = s.Code,
            Description = s.Description,
            TenantId = s.TenantId
        }).ToList();

        return new PaginatedApiResponse<ServiceDto>(dtos, pageNumber, pageSize, totalCount);
    }
}
