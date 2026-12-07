using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Announcements.DTOs;

namespace EDGE.Application.Announcements.Queries.GetManagedAnnouncements;

public class GetManagedAnnouncementsQueryHandler : IRequestHandler<GetManagedAnnouncementsQuery, PaginatedApiResponse<SystemAnnouncementDto>>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantContextService _tenantContextService;

    public GetManagedAnnouncementsQueryHandler(
        ISystemAnnouncementRepository repository,
        ITenantContextService tenantContextService)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
    }

    public async Task<PaginatedApiResponse<SystemAnnouncementDto>> Handle(GetManagedAnnouncementsQuery request, CancellationToken cancellationToken)
    {
        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        var activeTenantIds = (await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken)).ToHashSet();

        var items = await _repository.GetAllAsync(cancellationToken);
        IEnumerable<SystemAnnouncement> query = items;

        if (isSuperAdmin)
        {
            if (!string.IsNullOrWhiteSpace(request.Scope) && !string.Equals(request.Scope, "ALL", StringComparison.OrdinalIgnoreCase))
            {
                var scopeFilter = AnnouncementScopes.Normalize(request.Scope, null);
                query = query.Where(a =>
                    string.Equals(AnnouncementScopes.Normalize(a.Scope, a.TenantId), scopeFilter, StringComparison.OrdinalIgnoreCase));
            }

            if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
            {
                query = query.Where(a => a.TenantId == request.TenantId.Value);
            }
        }
        else
        {
            // Strictly scope to the regional admin's active tenant(s).
            HashSet<Guid> allowedTenantIds;
            var requestedTenant = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
                ? request.TenantId
                : _tenantContextService.TenantId;

            if (requestedTenant.HasValue && requestedTenant.Value != Guid.Empty)
            {
                if (!activeTenantIds.Contains(requestedTenant.Value))
                {
                    return new PaginatedApiResponse<SystemAnnouncementDto>(
                        new List<SystemAnnouncementDto>(),
                        request.PageNumber <= 0 ? 1 : request.PageNumber,
                        request.PageSize <= 0 ? 50 : request.PageSize,
                        0);
                }

                allowedTenantIds = new HashSet<Guid> { requestedTenant.Value };
            }
            else
            {
                allowedTenantIds = activeTenantIds;
            }

            query = query.Where(a =>
            {
                var normalizedScope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                if (string.Equals(normalizedScope, AnnouncementScopes.Regional, StringComparison.OrdinalIgnoreCase))
                {
                    return a.TenantId.HasValue && allowedTenantIds.Contains(a.TenantId.Value);
                }

                // For System-Wide notices, Regional Admins only see active ones as read-only reference when requested.
                return request.IncludeSystemWide && a.IsActive;
            });

            if (!string.IsNullOrWhiteSpace(request.Scope) && !string.Equals(request.Scope, "ALL", StringComparison.OrdinalIgnoreCase))
            {
                var scopeFilter = AnnouncementScopes.Normalize(request.Scope, null);
                query = query.Where(a =>
                    string.Equals(AnnouncementScopes.Normalize(a.Scope, a.TenantId), scopeFilter, StringComparison.OrdinalIgnoreCase));
            }
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var term = request.SearchTerm.Trim().ToLowerInvariant();
            query = query.Where(a =>
                a.Title.ToLowerInvariant().Contains(term) ||
                a.Message.ToLowerInvariant().Contains(term) ||
                (a.Tenant?.Name?.ToLowerInvariant().Contains(term) ?? false));
        }

        if (!string.IsNullOrWhiteSpace(request.Type) && !string.Equals(request.Type, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedType = AnnouncementTypes.Normalize(request.Type);
            query = query.Where(a =>
                string.Equals(AnnouncementTypes.Normalize(a.Type), normalizedType, StringComparison.OrdinalIgnoreCase));
        }

        if (request.IsActive.HasValue)
        {
            query = query.Where(a => a.IsActive == request.IsActive.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.TargetAudience) && !string.Equals(request.TargetAudience, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedAudience = AnnouncementAudiences.Normalize(request.TargetAudience);
            query = query.Where(a =>
                string.Equals(AnnouncementAudiences.Normalize(a.TargetAudience), normalizedAudience, StringComparison.OrdinalIgnoreCase));
        }

        var materialized = query
            .OrderByDescending(a => a.CreatedAt)
            .ToList();

        var totalCount = materialized.Count;
        var pageNumber = request.PageNumber <= 0 ? 1 : request.PageNumber;
        var pageSize = request.PageSize <= 0 ? 50 : request.PageSize;

        var paginated = materialized
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(a => AnnouncementPolicyHelper.MapToDto(
                a,
                AnnouncementPolicyHelper.CanManageAnnouncement(a, isSuperAdmin, activeTenantIds)))
            .ToList();

        return new PaginatedApiResponse<SystemAnnouncementDto>(paginated, pageNumber, pageSize, totalCount);
    }
}
