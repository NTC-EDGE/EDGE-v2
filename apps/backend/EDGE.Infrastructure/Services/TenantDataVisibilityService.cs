using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Infrastructure.Services;

public class TenantDataVisibilityService : ITenantDataVisibilityService
{
    private readonly ApplicationDbContext _dbContext;
    private readonly ICurrentUserService _currentUserService;
    private readonly ITenantContextService _tenantContextService;
    private readonly IRegionalConfigurationService _regionalConfigurationService;

    private bool _userLoaded;
    private User? _cachedUser;
    private HashSet<Guid>? _cachedDirectActiveTenantIds;
    private HashSet<Guid>? _cachedHiddenTenantIds;

    public TenantDataVisibilityService(
        ApplicationDbContext dbContext,
        ICurrentUserService currentUserService,
        ITenantContextService tenantContextService,
        IRegionalConfigurationService regionalConfigurationService)
    {
        _dbContext = dbContext;
        _currentUserService = currentUserService;
        _tenantContextService = tenantContextService;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<bool> CanCurrentUserViewTenantOperationalDataAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty)
        {
            return true;
        }

        if (!await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            return true;
        }

        var directTenantIds = await GetDirectActiveTenantIdsAsync(cancellationToken);
        if (directTenantIds.Contains(tenantId))
        {
            return true;
        }

        var hiddenTenantIds = await GetHiddenTenantIdsAsync(cancellationToken);
        return !hiddenTenantIds.Contains(tenantId);
    }

    public async Task<bool> CanCurrentUserModifySystemAdminVisibilityAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty)
        {
            return false;
        }

        if (!await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            return await _tenantContextService.IsUserActiveMemberAsync(tenantId, cancellationToken);
        }

        var directTenantIds = await GetDirectActiveTenantIdsAsync(cancellationToken);
        return directTenantIds.Contains(tenantId);
    }

    public async Task<HashSet<Guid>> GetRestrictedTenantIdsForCurrentUserAsync(
        CancellationToken cancellationToken = default)
    {
        if (!await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            return new HashSet<Guid>();
        }

        var hiddenTenantIds = await GetHiddenTenantIdsAsync(cancellationToken);
        if (hiddenTenantIds.Count == 0)
        {
            return new HashSet<Guid>();
        }

        var directTenantIds = await GetDirectActiveTenantIdsAsync(cancellationToken);
        var restricted = new HashSet<Guid>(hiddenTenantIds);
        restricted.ExceptWith(directTenantIds);
        return restricted;
    }

    private async Task<HashSet<Guid>> GetHiddenTenantIdsAsync(CancellationToken cancellationToken)
    {
        if (_cachedHiddenTenantIds != null)
        {
            return _cachedHiddenTenantIds;
        }

        _cachedHiddenTenantIds = await _regionalConfigurationService.GetSystemAdminHiddenTenantIdsAsync(cancellationToken);
        return _cachedHiddenTenantIds;
    }

    private async Task<HashSet<Guid>> GetDirectActiveTenantIdsAsync(CancellationToken cancellationToken)
    {
        if (_cachedDirectActiveTenantIds != null)
        {
            return _cachedDirectActiveTenantIds;
        }

        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            _cachedDirectActiveTenantIds = new HashSet<Guid>();
            return _cachedDirectActiveTenantIds;
        }

        var tenantIds = await _dbContext.TenantMembers
            .AsNoTracking()
            .Where(m => m.UserId == user.Id
                && !m.IsDeleted
                && !m.IsVacant
                && m.Tenant.IsActive
                && !m.Tenant.IsDeleted)
            .Select(m => m.TenantId)
            .Distinct()
            .ToListAsync(cancellationToken);

        _cachedDirectActiveTenantIds = tenantIds.ToHashSet();
        return _cachedDirectActiveTenantIds;
    }

    private async Task<User?> GetCurrentUserAsync(CancellationToken cancellationToken)
    {
        if (_userLoaded)
        {
            return _cachedUser;
        }

        var authUserId = _currentUserService.UserId;
        var email = _currentUserService.Email;
        if (string.IsNullOrWhiteSpace(authUserId) && string.IsNullOrWhiteSpace(email))
        {
            _userLoaded = true;
            _cachedUser = null;
            return null;
        }

        if (!string.IsNullOrWhiteSpace(authUserId))
        {
            _cachedUser = await _dbContext.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.AuthUserId == authUserId && !u.IsDeleted, cancellationToken);
        }

        if (_cachedUser == null && !string.IsNullOrWhiteSpace(email))
        {
            var normalizedEmail = email.Trim().ToLowerInvariant();
            _cachedUser = await _dbContext.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.Email.ToLower() == normalizedEmail && !u.IsDeleted, cancellationToken);
        }

        _userLoaded = true;
        return _cachedUser;
    }
}
