using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries.GetTenantClientDetails;

public class GetTenantClientDetailsQueryHandler : IRequestHandler<GetTenantClientDetailsQuery, TenantClientDetailsDto?>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetTenantClientDetailsQueryHandler(
        ITenantRepository tenantRepository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _tenantRepository = tenantRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<TenantClientDetailsDto?> Handle(GetTenantClientDetailsQuery request, CancellationToken cancellationToken)
    {
        if (_tenantDataVisibilityService != null &&
            !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(request.TenantId, cancellationToken))
        {
            return null;
        }

        return await _tenantRepository.GetTenantClientDetailsAsync(request.TenantId, request.ClientId, cancellationToken);
    }
}
