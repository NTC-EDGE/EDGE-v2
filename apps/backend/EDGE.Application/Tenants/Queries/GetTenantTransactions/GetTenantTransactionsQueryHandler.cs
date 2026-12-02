using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries.GetTenantTransactions;

public class GetTenantTransactionsQueryHandler : IRequestHandler<GetTenantTransactionsQuery, PaginatedApiResponse<TenantTransactionDto>>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetTenantTransactionsQueryHandler(
        ITenantRepository tenantRepository,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _tenantRepository = tenantRepository;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<PaginatedApiResponse<TenantTransactionDto>> Handle(GetTenantTransactionsQuery request, CancellationToken cancellationToken)
    {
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
