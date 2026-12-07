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

namespace EDGE.Application.Announcements.Queries.GetAnnouncementFeed;

public class GetAnnouncementFeedQueryHandler : IRequestHandler<GetAnnouncementFeedQuery, PaginatedApiResponse<SystemAnnouncementDto>>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;

    public GetAnnouncementFeedQueryHandler(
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

    public async Task<PaginatedApiResponse<SystemAnnouncementDto>> Handle(GetAnnouncementFeedQuery request, CancellationToken cancellationToken)
    {
        var portal = (request.Portal ?? "public").Trim().ToLowerInvariant();
        var utcNow = DateTime.UtcNow;
        var pageNumber = request.PageNumber <= 0 ? 1 : request.PageNumber;
        var pageSize = request.PageSize <= 0 ? 50 : request.PageSize;

        var items = await _repository.GetAllAsync(cancellationToken);
        IEnumerable<SystemAnnouncement> query = items.Where(a => AnnouncementPolicyHelper.IsWithinActiveSchedule(a, utcNow));

        if (!string.IsNullOrWhiteSpace(request.Type) && !string.Equals(request.Type, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            var normalizedType = AnnouncementTypes.Normalize(request.Type);
            query = query.Where(a =>
                string.Equals(AnnouncementTypes.Normalize(a.Type), normalizedType, StringComparison.OrdinalIgnoreCase));
        }

        if (portal == "staff")
        {
            var isAuthenticated = !string.IsNullOrWhiteSpace(_currentUserService.UserId) ||
                                  !string.IsNullOrWhiteSpace(_currentUserService.Email);
            if (!isAuthenticated)
            {
                return new PaginatedApiResponse<SystemAnnouncementDto>(new List<SystemAnnouncementDto>(), pageNumber, pageSize, 0);
            }

            var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
            var activeTenantIds = (await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken)).ToHashSet();

            // Must be either a SuperAdmin or an active internal tenant member to read staff announcements.
            if (!isSuperAdmin && activeTenantIds.Count == 0)
            {
                return new PaginatedApiResponse<SystemAnnouncementDto>(new List<SystemAnnouncementDto>(), pageNumber, pageSize, 0);
            }

            HashSet<Guid> officerTenantIds;
            var headerTenantId = _tenantContextService.TenantId;
            if (headerTenantId.HasValue && headerTenantId.Value != Guid.Empty &&
                (isSuperAdmin || activeTenantIds.Contains(headerTenantId.Value)))
            {
                officerTenantIds = new HashSet<Guid> { headerTenantId.Value };
            }
            else
            {
                officerTenantIds = activeTenantIds;
            }

            query = query.Where(a =>
            {
                if (!AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, AnnouncementAudiences.Staff))
                {
                    return false;
                }

                var normalizedScope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                if (string.Equals(normalizedScope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }

                return a.TenantId.HasValue && officerTenantIds.Contains(a.TenantId.Value);
            });
        }
        else if (portal == "client")
        {
            var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
            var transactedTenantIds = currentUser != null
                ? await _repository.GetClientTransactedTenantIdsAsync(currentUser.Id, cancellationToken)
                : new HashSet<Guid>();

            query = query.Where(a =>
            {
                if (!AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, AnnouncementAudiences.Clients))
                {
                    return false;
                }

                var normalizedScope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                if (string.Equals(normalizedScope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }

                // Regional announcements are ONLY delivered to authenticated clients with transactions in that tenant.
                return a.TenantId.HasValue && transactedTenantIds.Contains(a.TenantId.Value);
            });
        }
        else
        {
            // Public / Guest landing feed: strictly System-Wide announcements for All or Clients.
            query = query.Where(a =>
            {
                var normalizedScope = AnnouncementScopes.Normalize(a.Scope, a.TenantId);
                return string.Equals(normalizedScope, AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase) &&
                       AnnouncementPolicyHelper.MatchesAudience(a.TargetAudience, AnnouncementAudiences.Clients);
            });
        }

        var materialized = query
            .OrderByDescending(a => a.CreatedAt)
            .ToList();

        var totalCount = materialized.Count;
        var paginated = materialized
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(a => AnnouncementPolicyHelper.MapToDto(a, canManage: false))
            .ToList();

        return new PaginatedApiResponse<SystemAnnouncementDto>(paginated, pageNumber, pageSize, totalCount);
    }
}
