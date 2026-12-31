using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries.GetTenantTransactions;

public class GetTenantTransactionsQueryHandler : IRequestHandler<GetTenantTransactionsQuery, PaginatedApiResponse<TenantTransactionDto>>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;
    private readonly ITenantContextService? _tenantContextService;

    public GetTenantTransactionsQueryHandler(
        ITenantRepository tenantRepository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null,
        ITenantContextService? tenantContextService = null)
    {
        _tenantRepository = tenantRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
        _tenantContextService = tenantContextService;
    }

    public async Task<PaginatedApiResponse<TenantTransactionDto>> Handle(GetTenantTransactionsQuery request, CancellationToken cancellationToken)
    {
        if (_tenantContextService != null &&
            !await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken) &&
            (request.TenantId == Guid.Empty || !await _tenantContextService.IsUserActiveMemberAsync(request.TenantId, cancellationToken)))
        {
            return new PaginatedApiResponse<TenantTransactionDto>(
                new System.Collections.Generic.List<TenantTransactionDto>(),
                request.PageNumber,
                request.PageSize,
                0);
        }

        if (_tenantDataVisibilityService != null &&
            !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(request.TenantId, cancellationToken))
        {
            return new PaginatedApiResponse<TenantTransactionDto>(
                new System.Collections.Generic.List<TenantTransactionDto>(),
                request.PageNumber,
                request.PageSize,
                0);
        }

        var (items, totalCount) = await _tenantRepository.GetTenantTransactionsAsync(
            request.TenantId,
            request.Search,
            request.PageNumber,
            request.PageSize,
            cancellationToken
        );

        return new PaginatedApiResponse<TenantTransactionDto>(items, request.PageNumber, request.PageSize, totalCount);
    }
}
