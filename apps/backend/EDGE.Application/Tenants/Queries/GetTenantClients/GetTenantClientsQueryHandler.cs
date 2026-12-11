using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries.GetTenantClients;

public class GetTenantClientsQueryHandler : IRequestHandler<GetTenantClientsQuery, PaginatedApiResponse<TenantClientDto>>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetTenantClientsQueryHandler(
        ITenantRepository tenantRepository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _tenantRepository = tenantRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<PaginatedApiResponse<TenantClientDto>> Handle(GetTenantClientsQuery request, CancellationToken cancellationToken)
    {
        if (_tenantDataVisibilityService != null &&
            !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(request.TenantId, cancellationToken))
        {
            return new PaginatedApiResponse<TenantClientDto>(
                new System.Collections.Generic.List<TenantClientDto>(),
                request.PageNumber,
                request.PageSize,
                0);
        }

        var (items, totalCount) = await _tenantRepository.GetTenantClientsAsync(
            request.TenantId,
            request.Search,
            request.PageNumber,
            request.PageSize,
            cancellationToken
        );

        return new PaginatedApiResponse<TenantClientDto>(items, request.PageNumber, request.PageSize, totalCount);
    }
}
