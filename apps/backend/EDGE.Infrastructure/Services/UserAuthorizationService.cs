using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Infrastructure.Services;

public class UserAuthorizationService : IUserAuthorizationService
{
    private readonly ICurrentUserService _currentUserService;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUserRepository _userRepository;
    private readonly ApplicationDbContext _dbContext;
    private readonly ILogger<UserAuthorizationService> _logger;


    private User? _cachedUser;
    private List<string>? _cachedPermissions;
    private List<Guid>? _cachedInactiveTenantIds;

    private async Task<List<Guid>> GetInactiveOrDeletedTenantIdsAsync(CancellationToken cancellationToken = default)
    {
        if (_cachedInactiveTenantIds != null)
        {
            return _cachedInactiveTenantIds;
        }

        _cachedInactiveTenantIds = await _dbContext.Tenants
            .IgnoreQueryFilters()
            .Where(t => !t.IsActive || t.IsDeleted)
            .Select(t => t.Id)
            .ToListAsync(cancellationToken);

        return _cachedInactiveTenantIds;
    }

    public UserAuthorizationService(
        ICurrentUserService currentUserService,
        ITenantContextService tenantContextService,
        IUserRepository userRepository,
        ApplicationDbContext dbContext,
        ILogger<UserAuthorizationService> logger)
    {
        _currentUserService = currentUserService;
        _tenantContextService = tenantContextService;
        _userRepository = userRepository;
        _dbContext = dbContext;
        _logger = logger;
    }

    private async Task<User?> GetCurrentUserAsync(CancellationToken cancellationToken = default)
    {
        if (_cachedUser != null)
        {
            return _cachedUser;
        }

        var authUserId = _currentUserService.UserId;
        if (string.IsNullOrEmpty(authUserId))
        {
            _logger.LogWarning("No authenticated user ID found in context claims.");
            return null;
        }

        try
        {
            _cachedUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
            return _cachedUser;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error retrieving current database user for AuthUserId: {AuthUserId}", authUserId);
            return null;
        }
    }

    private static readonly HashSet<string> ApplicationFilingPermissions = new(StringComparer.OrdinalIgnoreCase)
    {
        Permissions.SubmitApplication,
        Permissions.UploadStorage,
        Permissions.ReadStorage,
        Permissions.DownloadStorage,
        Permissions.ReadApplication,
        Permissions.ViewOwnApplications,
        Permissions.ReadRequirements,
        Permissions.ReadServices,
        Permissions.ReadServiceVariantElements,
        Permissions.ReadSchedules,
        Permissions.ReadTenants
    };

    public async Task<bool> HasPermissionAsync(string permission, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrEmpty(permission))
        {
            return false;
        }

        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            return true;
        }

        if (ApplicationFilingPermissions.Contains(permission) && await CanSubmitApplicationAsync(cancellationToken))
        {
            return true;
        }

        var permissions = await GetUserPermissionsAsync(cancellationToken);
        return permissions.Contains(permission);
    }

    public async Task<bool> HasAnyPermissionAsync(IEnumerable<string> permissions, CancellationToken cancellationToken = default)
    {
        if (permissions == null || !permissions.Any())
        {
            return false;
        }

        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            return true;
        }

        if (permissions.Any(p => ApplicationFilingPermissions.Contains(p)) && await CanSubmitApplicationAsync(cancellationToken))
        {
            return true;
        }

        var userPermissions = await GetUserPermissionsAsync(cancellationToken);
        return permissions.Any(p => userPermissions.Contains(p));
    }

    public async Task<bool> HasAllPermissionsAsync(IEnumerable<string> permissions, CancellationToken cancellationToken = default)
    {
        if (permissions == null || !permissions.Any())
        {
            return true;
        }

        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            return true;
        }

        var userPermissions = await GetUserPermissionsAsync(cancellationToken);
        return permissions.All(p => userPermissions.Contains(p));
    }

    public async Task<bool> HasRoleAsync(string role, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrEmpty(role))
        {
            return false;
        }

        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            return true;
        }

        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return false;
        }

        if (user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
        {
            return true;
        }

        var isCheckingSuperAdminRole = AdministrativeIdentityPolicy.IsSuperAdminRole(role);
        var isCheckingAdminRole = !isCheckingSuperAdminRole && AdministrativeIdentityPolicy.IsAdministrativeRole(role);

        var inactiveTenantIds = await GetInactiveOrDeletedTenantIdsAsync(cancellationToken);
        var tenantId = _tenantContextService.TenantId;
        if (!tenantId.HasValue)
        {
            var memberships = await (
                from tm in _dbContext.TenantMembers
                join r in _dbContext.Roles on tm.RoleId equals r.Id
                where tm.UserId == user.Id && !tm.IsDeleted && !tm.IsVacant && !r.IsDeleted && !inactiveTenantIds.Contains(tm.TenantId)
                select r.Key
            ).ToListAsync(cancellationToken);

            return memberships.Any(k =>
                k.Equals(role, StringComparison.OrdinalIgnoreCase) ||
                (isCheckingAdminRole && AdministrativeIdentityPolicy.IsAdministrativeRole(k)));
        }

        var memberRoles = await (
            from tm in _dbContext.TenantMembers
            join r in _dbContext.Roles on tm.RoleId equals r.Id
            where tm.UserId == user.Id && tm.TenantId == tenantId.Value && !tm.IsDeleted && !tm.IsVacant && !r.IsDeleted && !inactiveTenantIds.Contains(tm.TenantId)
            select r.Key
        ).ToListAsync(cancellationToken);

        return memberRoles.Any(k =>
            k.Equals(role, StringComparison.OrdinalIgnoreCase) ||
            (isCheckingAdminRole && AdministrativeIdentityPolicy.IsAdministrativeRole(k)));
    }

    public async Task<bool> IsInternalUserAsync(CancellationToken cancellationToken = default)
    {
        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            return true;
        }

        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            return false;
        }

        if (user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
        {
            return true;
        }

        // An internal user is an active, non-vacant tenant member in an active tenant whose role is NOT external 'client'
        var inactiveTenantIds = await GetInactiveOrDeletedTenantIdsAsync(cancellationToken);
        return await (
            from tm in _dbContext.TenantMembers
            join r in _dbContext.Roles on tm.RoleId equals r.Id
            where tm.UserId == user.Id && !tm.IsDeleted && !tm.IsVacant && !r.IsDeleted && !inactiveTenantIds.Contains(tm.TenantId)
            where r.Key.ToLower() != "client"
            select tm.Id
        ).AnyAsync(cancellationToken);
    }

    public async Task<bool> CanSubmitApplicationAsync(CancellationToken cancellationToken = default)
    {
        var authUserId = _currentUserService.UserId;
        if (string.IsNullOrEmpty(authUserId))
        {
            return false;
        }

        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            // Unregistered / new authenticated user acting as client applicant
            return true;
        }

        if (user.IsSuperAdmin)
        {
            return true;
        }

        var isInternal = await IsInternalUserAsync(cancellationToken);
        if (!isInternal)
        {
            // Public client applicant
            return true;
        }

        // Internal staff account: check if user holds SubmitApplication permission in an active membership
        var inactiveTenantIds = await GetInactiveOrDeletedTenantIdsAsync(cancellationToken);
        var activeTenantId = _tenantContextService.TenantId;
        var submitQuery =
            from tm in _dbContext.TenantMembers
            join rp in _dbContext.RolePermissions on tm.RoleId equals rp.RoleId
            where tm.UserId == user.Id && !tm.IsDeleted && !tm.IsVacant && !rp.IsDeleted && !inactiveTenantIds.Contains(tm.TenantId)
            where rp.PermissionKey == Permissions.SubmitApplication
            select new { tm.TenantId, rp.Id };

        if (activeTenantId.HasValue)
        {
            return await submitQuery.AnyAsync(x => x.TenantId == activeTenantId.Value, cancellationToken);
        }

        return await submitQuery.AnyAsync(cancellationToken);
    }

    public async Task<List<string>> GetUserPermissionsAsync(CancellationToken cancellationToken = default)
    {
        if (_cachedPermissions != null)
        {
            return _cachedPermissions;
        }

        var authUserId = _currentUserService.UserId;
        if (string.IsNullOrEmpty(authUserId))
        {
            _cachedPermissions = [];
            return _cachedPermissions;
        }

        // Only true Super Administrators bypass DB RolePermissions and hold global Permissions.AllKeys
        if (_currentUserService.IsSuperAdminClaim || AdministrativeIdentityPolicy.IsSuperAdminEmail(_currentUserService.Email))
        {
            _cachedPermissions = Permissions.AllKeys.ToList();
            return _cachedPermissions;
        }

        var user = await GetCurrentUserAsync(cancellationToken);
        if (user == null)
        {
            // Assign default client/applicant permissions for authenticated users who have no database record yet
            _cachedPermissions = new List<string>
            {
                Permissions.ReadTenants,
                Permissions.ReadRoles,
                Permissions.ReadServices,
                Permissions.ReadRequirements,
                Permissions.SubmitApplication,
                Permissions.ViewOwnApplications,
                Permissions.ReadApplication,
                Permissions.UploadStorage,
                Permissions.ReadStorage,
                Permissions.DownloadStorage,
                Permissions.ReadChat,
                Permissions.SendChat,
                Permissions.ReadMeetings,
                Permissions.ReceiptsRead,
                Permissions.ReadSchedules,
                Permissions.ReadServiceVariantElements
            };
            return _cachedPermissions;
        }

        // SuperAdmin user has ALL permissions across the system
        if (user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
        {
            _cachedPermissions = Permissions.AllKeys.ToList();
            return _cachedPermissions;
        }

        try
        {
            var isInternal = await IsInternalUserAsync(cancellationToken);
            if (!isInternal)
            {
                // Public client applicant permissions
                _cachedPermissions = new List<string>
                {
                    Permissions.ReadTenants,
                    Permissions.ReadRoles,
                    Permissions.ReadServices,
                    Permissions.ReadRequirements,
                    Permissions.SubmitApplication,
                    Permissions.ViewOwnApplications,
                    Permissions.ReadApplication,
                    Permissions.UploadStorage,
                    Permissions.ReadStorage,
                    Permissions.DownloadStorage,
                    Permissions.ReadChat,
                    Permissions.SendChat,
                    Permissions.ReadMeetings,
                    Permissions.ReceiptsRead,
                    Permissions.ReadSchedules,
                    Permissions.ReadServiceVariantElements
                };
                return _cachedPermissions;
            }

            // Strictly resolve active memberships & DB RolePermissions for the active tenant scope
            var inactiveTenantIds = await GetInactiveOrDeletedTenantIdsAsync(cancellationToken);
            var tenantId = _tenantContextService.TenantId;
            var activeMembershipsQuery =
                from tm in _dbContext.TenantMembers
                join r in _dbContext.Roles on tm.RoleId equals r.Id
                where tm.UserId == user.Id && !tm.IsDeleted && !tm.IsVacant && !r.IsDeleted && !inactiveTenantIds.Contains(tm.TenantId)
                select new { tm.TenantId, tm.RoleId, r.Key, r.Name };

            if (tenantId.HasValue)
            {
                activeMembershipsQuery = activeMembershipsQuery.Where(x => x.TenantId == tenantId.Value);
            }

            var activeMemberships = await activeMembershipsQuery.ToListAsync(cancellationToken);
            if (activeMemberships.Count == 0)
            {
                _cachedPermissions = [];
                return _cachedPermissions;
            }

            var activeRoleIds = activeMemberships.Select(m => m.RoleId).Distinct().ToList();
            var memberRoleKeys = activeMemberships.Select(m => m.Key).Distinct().ToList();

            var dbPermissions = await _dbContext.Set<RolePermission>()
                .Where(rp => activeRoleIds.Contains(rp.RoleId) && !rp.IsDeleted)
                .Select(rp => rp.PermissionKey)
                .Distinct()
                .ToListAsync(cancellationToken);

            // Ensure foundational read permissions are always available to active staff members within their authorized tenant
            var basePermissions = new List<string>
            {
                Permissions.ReadTenants,
                Permissions.ReadRoles,
                Permissions.ReadServices,
                Permissions.ReadRequirements,
                Permissions.ReadUsers
            };

            // Every active internal tenant member (non-client staff, including custom regional roles)
            // is allowed to access Chat & Regional/Inter-Regional Meetings.
            var hasInternalStaffMembership = activeMemberships.Any(m =>
                !GetMembersByTenantQueryHandler.IsExcludedNonEmployeeRole(m.Key, m.Name));

            if (hasInternalStaffMembership)
            {
                basePermissions.AddRange(new[]
                {
                    Permissions.ReadChat,
                    Permissions.CreateChat,
                    Permissions.SendChat,
                    Permissions.ManageChatParticipants,
                    Permissions.ReadMeetings,
                    Permissions.CreateMeetings,
                    Permissions.ManageMeetingParticipants,
                    Permissions.ManageMeetingHostControls
                });
            }

            foreach (var basePerm in basePermissions)
            {
                if (!dbPermissions.Contains(basePerm))
                {
                    dbPermissions.Add(basePerm);
                }
            }

            var receiptActionPermissions = new[]
            {
                Permissions.ReceiptsBundleEntry,
                Permissions.ReceiptsIssue,
                Permissions.ReceiptsEdit,
                Permissions.ReceiptsCancel,
                Permissions.ReceiptsDeposit,
                Permissions.BankAccountsManage,
                Permissions.CashierReports,
                Permissions.CollectPayment,
                Permissions.ReturnOp
            };

            if (memberRoleKeys.Any(k => k.Equals("cashier", StringComparison.OrdinalIgnoreCase)))
            {
                if (!dbPermissions.Contains(Permissions.ReceiptsRead))
                {
                    dbPermissions.Add(Permissions.ReceiptsRead);
                }
                foreach (var cashierPerm in receiptActionPermissions)
                {
                    if (!dbPermissions.Contains(cashierPerm))
                    {
                        dbPermissions.Add(cashierPerm);
                    }
                }
            }
            else if (receiptActionPermissions.Any(p => dbPermissions.Contains(p)))
            {
                // Anyone granted any Receipt Management action permission by Admin must also have ReceiptsRead
                if (!dbPermissions.Contains(Permissions.ReceiptsRead))
                {
                    dbPermissions.Add(Permissions.ReceiptsRead);
                }
            }

            if (dbPermissions.Contains(Permissions.SubmitApplication))
            {
                foreach (var filingPerm in ApplicationFilingPermissions)
                {
                    if (!dbPermissions.Contains(filingPerm))
                    {
                        dbPermissions.Add(filingPerm);
                    }
                }
            }

            _cachedPermissions = dbPermissions;
            return _cachedPermissions;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error retrieving database permissions for user: {UserId}", user.Id);
            _cachedPermissions = [];
            return _cachedPermissions;
        }
    }
}
