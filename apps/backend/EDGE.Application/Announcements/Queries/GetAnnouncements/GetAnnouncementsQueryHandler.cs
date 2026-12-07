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

namespace EDGE.Application.Announcements.Queries.GetAnnouncements;

public class GetAnnouncementsQueryHandler : IRequestHandler<GetAnnouncementsQuery, PaginatedApiResponse<SystemAnnouncementDto>>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;

    public GetAnnouncementsQueryHandler(
        ISystemAnnouncementRepository repository,
        ITenantContextService tenantContextService,
        ICurrentUserService currentUserService,
        IUserRepository userRepository)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
    }

    public async Task<PaginatedApiResponse<SystemAnnouncementDto>> Handle(GetAnnouncementsQuery request, CancellationToken cancellationToken)
    {
        var items = await _repository.GetAllAsync(cancellationToken);
        var isAuthenticated = !string.IsNullOrWhiteSpace(_currentUserService.UserId) ||
                              !string.IsNullOrWhiteSpace(_currentUserService.Email);
        var isSuperAdmin = isAuthenticated && await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        var activeTenantIds = isAuthenticated
            ? (await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken)).ToHashSet()
            : new HashSet<Guid>();

        IEnumerable<SystemAnnouncement> filtered = items;

        if (!isAuthenticated)
        {
            var utcNow = DateTime.UtcNow;
            filtered = filtered.Where(a =>
                AnnouncementPolicyHelper.IsWithinActiveSchedule(a, utcNow) &&
                string.Equals(AnnouncementScopes.Normalize(a.Scope, a.TenantId), AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase) &&
                AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, AnnouncementAudiences.Clients));
        }
        else if (!isSuperAdmin && activeTenantIds.Count == 0)
        {
            // Authenticated external client: restrict to active System-Wide + transacted regional client notices.
            var utcNow = DateTime.UtcNow;
            var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
            var transactedTenantIds = currentUser != null
                ? await _repository.GetClientTransactedTenantIdsAsync(currentUser.Id, cancellationToken)
                : new HashSet<Guid>();

            filtered = filtered.Where(a =>
            {
                if (!AnnouncementPolicyHelper.IsWithinActiveSchedule(a, utcNow)) return false;
                if (!AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, AnnouncementAudiences.Clients)) return false;

                var scope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                return string.Equals(scope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase) ||
                       (a.TenantId.HasValue && transactedTenantIds.Contains(a.TenantId.Value));
            });
        }
        else if (!isSuperAdmin)
        {
            // Authenticated internal user: restrict to System-Wide or their active tenant(s).
            var headerTenantId = _tenantContextService.TenantId;
            var allowedTenantIds = headerTenantId.HasValue && activeTenantIds.Contains(headerTenantId.Value)
                ? new HashSet<Guid> { headerTenantId.Value }
                : activeTenantIds;

            filtered = filtered.Where(a =>
            {
                var scope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                return string.Equals(scope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase) ||
                       (a.TenantId.HasValue && allowedTenantIds.Contains(a.TenantId.Value));
            });
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var term = request.SearchTerm.Trim().ToLowerInvariant();
            filtered = filtered.Where(a =>
                a.Title.ToLowerInvariant().Contains(term) ||
                a.Message.ToLowerInvariant().Contains(term));
        }

        if (!string.IsNullOrWhiteSpace(request.Type) && !string.Equals(request.Type, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedType = AnnouncementTypes.Normalize(request.Type);
            filtered = filtered.Where(a =>
                string.Equals(AnnouncementTypes.Normalize(a.Type), normalizedType, StringComparison.OrdinalIgnoreCase));
        }

        if (request.IsActive.HasValue)
        {
            filtered = filtered.Where(a => a.IsActive == request.IsActive.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.TargetAudience) && !string.Equals(request.TargetAudience, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedAudience = AnnouncementAudiences.Normalize(request.TargetAudience);
            filtered = filtered.Where(a => AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, normalizedAudience));
        }

        var materialized = filtered.OrderByDescending(a => a.CreatedAt).ToList();
        var totalCount = materialized.Count;
        var pageNumber = request.PageNumber <= 0 ? 1 : request.PageNumber;
        var pageSize = request.PageSize <= 0 ? 10 : request.PageSize;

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
