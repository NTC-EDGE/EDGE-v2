using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries.GetTenantClientDetails;

public class GetTenantClientDetailsQueryHandler : IRequestHandler<GetTenantClientDetailsQuery, TenantClientDetailsDto?>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;
    private readonly ITenantContextService? _tenantContextService;

    public GetTenantClientDetailsQueryHandler(
        ITenantRepository tenantRepository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null,
        ITenantContextService? tenantContextService = null)
    {
        _tenantRepository = tenantRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
        _tenantContextService = tenantContextService;
    }

    public async Task<TenantClientDetailsDto?> Handle(GetTenantClientDetailsQuery request, CancellationToken cancellationToken)
    {
        if (_tenantContextService != null &&
            !await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken) &&
            (request.TenantId == Guid.Empty || !await _tenantContextService.IsUserActiveMemberAsync(request.TenantId, cancellationToken)))
        {
            return null;
        }

        if (_tenantDataVisibilityService != null &&
            !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(request.TenantId, cancellationToken))
        {
            return null;
        }

        return await _tenantRepository.GetTenantClientDetailsAsync(request.TenantId, request.ClientId, cancellationToken);
    }
}
