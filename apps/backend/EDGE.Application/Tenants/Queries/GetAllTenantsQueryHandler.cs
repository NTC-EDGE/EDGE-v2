using System.Linq;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Tenants.DTOs;

namespace EDGE.Application.Tenants.Queries;

public class GetAllTenantsQueryHandler : IRequestHandler<GetAllTenantsQuery, PaginatedApiResponse<TenantDto>>
{
    private readonly ITenantRepository _tenantRepository;
    private readonly IFieldOfficeRepository _fieldOfficeRepository;
    private readonly IRegionalConfigurationService _regionalConfigurationService;

    public GetAllTenantsQueryHandler(
        ITenantRepository tenantRepository,
        IFieldOfficeRepository fieldOfficeRepository,
        IRegionalConfigurationService regionalConfigurationService)
    {
        _tenantRepository = tenantRepository;
        _fieldOfficeRepository = fieldOfficeRepository;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<PaginatedApiResponse<TenantDto>> Handle(GetAllTenantsQuery request, CancellationToken cancellationToken)
    {
        var tenants = await _tenantRepository.GetAllAsync(cancellationToken);
        var queryable = tenants.AsQueryable();

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var term = request.SearchTerm.Trim().ToLower();
            queryable = queryable.Where(t =>
                t.Name.ToLower().Contains(term) ||
                t.Code.ToLower().Contains(term) ||
                (t.Description != null && t.Description.ToLower().Contains(term))
            );
        }

        if (request.IsActive.HasValue)
        {
            queryable = queryable.Where(t => t.IsActive == request.IsActive.Value);
        }

        var totalCount = queryable.Count();
        var pageNumber = request.PageNumber <= 0 ? 1 : request.PageNumber;
        var pageSize = request.PageSize <= 0 ? 10 : request.PageSize;

        var filteredTenants = queryable
            .OrderBy(t => t.Name)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        var allOffices = await _fieldOfficeRepository.GetAllAsync(cancellationToken);
        var officeCounts = allOffices.GroupBy(o => o.TenantId).ToDictionary(g => g.Key, g => g.Count());
        var hiddenTenantIds = await _regionalConfigurationService.GetSystemAdminHiddenTenantIdsAsync(cancellationToken);

        var dtos = filteredTenants.Select(t => new TenantDto
        {
            Id = t.Id,
            Name = t.Name,
            Code = t.Code,
            Description = t.Description,
            IsActive = t.IsActive,
            RegionId = t.RegionId,
            CreatedAt = t.CreatedAt,
            CreatedBy = t.CreatedBy,
            LastModifiedAt = t.LastModifiedAt,
            LastModifiedBy = t.LastModifiedBy,
            TenantMembersTotal = t.Members?.Count ?? 0,
            FieldOfficesCount = officeCounts.GetValueOrDefault(t.Id, 0),
            ClientTotal = 0,
            AllowSystemAdminDataVisibility = !hiddenTenantIds.Contains(t.Id)
        }).ToList();

        return new PaginatedApiResponse<TenantDto>(dtos, pageNumber, pageSize, totalCount);
    }
}
