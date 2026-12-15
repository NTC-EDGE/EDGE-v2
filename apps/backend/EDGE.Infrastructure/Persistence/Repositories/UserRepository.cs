using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Entities;
using EDGE.Domain.Constants;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class UserRepository : IUserRepository
{
    private readonly ApplicationDbContext _context;
    private readonly ILogger<UserRepository>? _logger;
    private readonly IClerkUserService? _clerkUserService;

    public UserRepository(
        ApplicationDbContext context,
        ILogger<UserRepository>? logger = null,
        IClerkUserService? clerkUserService = null)
    {
        _context = context;
        _logger = logger;
        _clerkUserService = clerkUserService;
    }

    public async Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(email)) return null;
        var cleanEmail = email.Trim().ToLowerInvariant();

        var local = _context.Users.Local
            .FirstOrDefault(x => x.Email != null && x.Email.Trim().ToLowerInvariant() == cleanEmail);
        if (local != null) return local;

        return await _context.Users
            .IgnoreQueryFilters()
            .Include(x => x.CompanyDetail)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Role)
            .FirstOrDefaultAsync(x => x.Email.ToLower() == cleanEmail, cancellationToken);
    }

    public async Task<User?> GetByAuthUserIdAsync(string authUserId, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(authUserId)) return null;

        var local = _context.Users.Local
            .FirstOrDefault(x => x.AuthUserId != null && x.AuthUserId.Equals(authUserId, StringComparison.OrdinalIgnoreCase));
        if (local != null) return local;

        return await _context.Users
            .IgnoreQueryFilters()
            .Include(x => x.CompanyDetail)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Role)
            .FirstOrDefaultAsync(x => x.AuthUserId == authUserId, cancellationToken);
    }

    public async Task AddAsync(User user, CancellationToken cancellationToken = default)
    {
        await _context.Users.AddAsync(user, cancellationToken);
    }

    public async Task<User?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var local = _context.Users.Local
            .FirstOrDefault(x => x.Id == id);
        if (local != null) return local;

        return await _context.Users
            .IgnoreQueryFilters()
            .Include(x => x.CompanyDetail)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Role)
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken);
    }

    public async Task<List<User>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await _context.Users
            .IgnoreQueryFilters()
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Role)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Tenant)
                    .ThenInclude(t => t.Region)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.FieldOffice)
            .ToListAsync(cancellationToken);
    }

    public async Task<(List<User> Items, int TotalCount)> GetPaginatedUsersAsync(
        int pageNumber,
        int pageSize,
        string? searchTerm = null,
        Guid? tenantId = null,
        Guid? regionId = null,
        bool? isActive = null,
        bool staffOnly = false,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Users
            .AsNoTracking()
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Role)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.Tenant)
                    .ThenInclude(t => t.Region)
            .Include(x => x.TenantMemberships)
                .ThenInclude(tm => tm.FieldOffice)
            .AsQueryable();

        if (staffOnly)
        {
            var excludedTokens = new[]
            {
                "client",
                "applicant",
                "standard_user",
                "standarduser",
                "customer",
                "public",
                "guest",
                "external"
            };

            query = query.Where(u =>
                !u.IsDeleted &&
                u.TenantMemberships != null &&
                u.TenantMemberships.Any(tm =>
                    !tm.IsDeleted &&
                    !tm.IsVacant &&
                    tm.TenantId != Guid.Empty &&
                    tm.Tenant != null &&
                    !tm.Tenant.IsDeleted &&
                    tm.Tenant.IsActive &&
                    tm.Role != null &&
                    !tm.Role.IsDeleted &&
                    (!tenantId.HasValue || tenantId.Value == Guid.Empty || tm.TenantId == tenantId.Value) &&
                    !excludedTokens.Contains(tm.Role.Key.ToLower()) &&
                    !excludedTokens.Contains(tm.Role.Name.ToLower()) &&
                    !tm.Role.Key.ToLower().Contains("client") &&
                    !tm.Role.Key.ToLower().Contains("applicant") &&
                    !tm.Role.Name.ToLower().Contains("client") &&
                    !tm.Role.Name.ToLower().Contains("applicant")));
        }
        else if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(u => u.TenantMemberships != null && u.TenantMemberships.Any(tm => tm.TenantId == tenantId.Value));
        }

        if (regionId.HasValue && regionId.Value != Guid.Empty)
        {
            query = query.Where(u => u.TenantMemberships != null && u.TenantMemberships.Any(tm => tm.Tenant != null && tm.Tenant.RegionId == regionId.Value));
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLower();
            query = query.Where(u =>
                (!string.IsNullOrEmpty(u.FirstName) && u.FirstName.ToLower().Contains(term)) ||
                (!string.IsNullOrEmpty(u.LastName) && u.LastName.ToLower().Contains(term)) ||
                (!string.IsNullOrEmpty(u.Email) && u.Email.ToLower().Contains(term)) ||
                (!string.IsNullOrEmpty(u.ContactNumber) && u.ContactNumber.Contains(term))
            );
        }

        var totalCount = await query.CountAsync(cancellationToken);
        var page = Math.Max(1, pageNumber);
        var size = Math.Clamp(pageSize <= 0 ? 50 : pageSize, 1, 1000);

        var items = await query
            .OrderBy(u => u.FirstName)
            .ThenBy(u => u.LastName)
            .Skip((page - 1) * size)
            .Take(size)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<int> CountSuperAdminsAsync(CancellationToken cancellationToken = default)
    {
        return await _context.Users
            .AsNoTracking()
            .CountAsync(u => u.IsSuperAdmin, cancellationToken);
    }

    public async Task<StaffUserContext> GetStaffUserContextAsync(string? userIdStr, string defaultRole, CancellationToken cancellationToken = default)
    {
        if (!string.IsNullOrWhiteSpace(userIdStr))
        {
            User? user = null;
            if (Guid.TryParse(userIdStr, out var parsedUserId))
            {
                user = await GetByIdAsync(parsedUserId, cancellationToken);
            }

            if (user == null && userIdStr.Contains('@'))
            {
                user = await GetByEmailAsync(userIdStr, cancellationToken);
            }

            if (user == null)
            {
                user = await GetByAuthUserIdAsync(userIdStr, cancellationToken);
            }

            if (user != null)
            {
                var staffName = user.GetFullName();
                if (string.IsNullOrEmpty(staffName)) staffName = user.Email;

                var activeMembership = user.TenantMemberships?
                    .FirstOrDefault(m => !m.IsDeleted && !m.IsVacant);
                var memberRole = activeMembership?.Role?.Name
                              ?? activeMembership?.Position;

                var staffRole = !string.IsNullOrWhiteSpace(memberRole) ? memberRole : defaultRole;

                return new StaffUserContext(user.Id, staffName, staffRole);
            }

            _logger?.LogWarning("Staff user context lookup failed for '{UserIdStr}'. Falling back to default role '{DefaultRole}'.", userIdStr, defaultRole);
        }
        else
        {
            _logger?.LogWarning("Staff user context requested with null/empty user ID. Falling back to default role '{DefaultRole}'.", defaultRole);
        }

        return new StaffUserContext(null, "System Staff", defaultRole);
    }

    public async Task<User?> ResolveCurrentUserAsync(ICurrentUserService currentUserService, CancellationToken cancellationToken = default)
    {
        var authUserId = currentUserService.UserId;
        if (string.IsNullOrWhiteSpace(authUserId))
        {
            return null;
        }

        // 1. Direct AuthUserId lookup
        var user = await GetByAuthUserIdAsync(authUserId, cancellationToken);
        if (user != null)
        {
            if (user.IsDeleted)
            {
                _logger?.LogWarning("Blocked login resolution for soft-deleted user {UserId} (AuthUserId: {AuthUserId}).", user.Id, authUserId);
                return null;
            }
            return user;
        }

        // 2. Parsed GUID lookup (system accounts or internal IDs)
        if (Guid.TryParse(authUserId, out var parsedUserId))
        {
            user = await GetByIdAsync(parsedUserId, cancellationToken);
            if (user != null)
            {
                if (user.IsDeleted)
                {
                    _logger?.LogWarning("Blocked login resolution for soft-deleted user {UserId}.", user.Id);
                    return null;
                }
                return user;
            }
        }

        var ipAddress = currentUserService.IpAddress ?? "Unknown IP";
        var tenantScope = currentUserService.TenantId?.ToString() ?? "Global";

        // 2b. If JWT lacks email (default Clerk session token), resolve primary email & metadata via Clerk API
        string? effectiveEmail = currentUserService.Email;
        bool isEmailVerified = currentUserService.IsEmailVerified;
        string? clerkFullName = currentUserService.FullName;
        bool clerkMetaSuperAdmin = false;
        string? clerkMetaRoleKey = null;
        Guid? clerkMetaTenantId = null;

        if (string.IsNullOrWhiteSpace(effectiveEmail) &&
            _clerkUserService != null &&
            authUserId.StartsWith("user_", StringComparison.Ordinal))
        {
            try
            {
                var clerkUser = await _clerkUserService.GetUserByIdAsync(authUserId);
                if (clerkUser != null)
                {
                    effectiveEmail = clerkUser.GetPrimaryEmail();
                    isEmailVerified = !string.IsNullOrWhiteSpace(effectiveEmail);
                    var combinedName = string.Join(" ", new[] { clerkUser.FirstName, clerkUser.LastName }
                        .Where(s => !string.IsNullOrWhiteSpace(s))
                        .Select(s => s!.Trim()));
                    if (!string.IsNullOrWhiteSpace(combinedName))
                    {
                        clerkFullName = combinedName;
                    }

                    if (clerkUser.PublicMetadata.HasValue && clerkUser.PublicMetadata.Value.ValueKind == System.Text.Json.JsonValueKind.Object)
                    {
                        var meta = clerkUser.PublicMetadata.Value;
                        if (meta.TryGetProperty("is_super_admin", out var isa))
                        {
                            if (isa.ValueKind == System.Text.Json.JsonValueKind.True) clerkMetaSuperAdmin = true;
                            else if (isa.ValueKind == System.Text.Json.JsonValueKind.String && bool.TryParse(isa.GetString(), out var parsedB)) clerkMetaSuperAdmin = parsedB;
                        }
                        if (meta.TryGetProperty("role", out var r) && r.ValueKind == System.Text.Json.JsonValueKind.String)
                        {
                            clerkMetaRoleKey = r.GetString()?.Trim();
                            if (string.Equals(clerkMetaRoleKey, "superadmin", StringComparison.OrdinalIgnoreCase))
                            {
                                clerkMetaSuperAdmin = true;
                            }
                        }
                        if (meta.TryGetProperty("tenant_id", out var tid) && tid.ValueKind == System.Text.Json.JsonValueKind.String &&
                            Guid.TryParse(tid.GetString(), out var parsedTid))
                        {
                            clerkMetaTenantId = parsedTid;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "Clerk identity lookup fallback failed for AuthUserId '{AuthUserId}'.", authUserId);
            }
        }

        // 3. Fallback auto-linking via verified email
        if (!string.IsNullOrWhiteSpace(effectiveEmail) && isEmailVerified)
        {
            var cleanEmail = effectiveEmail.Trim().ToLowerInvariant();
            var candidateUser = await GetByEmailAsync(cleanEmail, cancellationToken);

            if (candidateUser != null)
            {
                if (candidateUser.IsDeleted)
                {
                    _logger?.LogWarning("Blocked auto-link for soft-deleted user {UserId} ({Email}).", candidateUser.Id, cleanEmail);
                    return null;
                }

                if (!candidateUser.TryLinkExternalAuthUserId(authUserId))
                {
                    _logger?.LogWarning(
                        "Security Audit: Rejected auto-link of AuthUserId '{IncomingId}' to email '{Email}' because account is already bound to '{ExistingId}'.",
                        authUserId, cleanEmail, candidateUser.AuthUserId);
                    return null;
                }

                if (currentUserService.IsSuperAdminClaim || clerkMetaSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(cleanEmail))
                {
                    candidateUser.IsSuperAdmin = true;
                }

                try
                {
                    await _context.SaveChangesAsync(cancellationToken);
                    _logger?.LogInformation("Security Audit: Auto-linked verified email '{Email}' to AuthUserId '{AuthUserId}' from IP '{IpAddress}' [Tenant: {TenantScope}]", cleanEmail, authUserId, ipAddress, tenantScope);
                    return candidateUser;
                }
                catch (Exception ex)
                {
                    _logger?.LogWarning(ex, "Security/DB Audit: Error updating AuthUserId during auto-linking for '{Email}'. Returning candidate user.", cleanEmail);
                    return candidateUser;
                }
            }
            else
            {
                // 4. Secure Auto-provisioning: honor verified claims, Clerk public_metadata, or exact seed admin emails
                var isSuperAdmin = currentUserService.IsSuperAdminClaim || clerkMetaSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(cleanEmail);
                var isAdmin = isSuperAdmin || currentUserService.IsAdminClaim || AdministrativeIdentityPolicy.IsAdministrativeEmail(cleanEmail);

                string initialFirst = isSuperAdmin ? "Super" : (isAdmin ? "Regional" : "User");
                string initialLast = isSuperAdmin ? "Administrator" : (isAdmin ? "Admin" : "Account");
                if (!User.IsPlaceholderDisplayName(clerkFullName))
                {
                    var nameParts = clerkFullName!.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    if (nameParts.Length >= 2)
                    {
                        initialFirst = nameParts[0];
                        initialLast = string.Join(" ", nameParts.Skip(1));
                    }
                    else if (nameParts.Length == 1)
                    {
                        initialFirst = nameParts[0];
                        initialLast = string.Empty;
                    }
                }

                var newUser = new User
                {
                    Id = Guid.NewGuid(),
                    AuthUserId = authUserId,
                    Email = cleanEmail,
                    FirstName = initialFirst,
                    LastName = initialLast,
                    IsSuperAdmin = isSuperAdmin,
                    CreatedAt = DateTime.UtcNow
                };

                try
                {
                    await _context.Users.AddAsync(newUser, cancellationToken);

                    // Honor Clerk public_metadata tenant_id + role when present, otherwise assign default admin membership if admin
                    if (clerkMetaTenantId.HasValue && clerkMetaTenantId.Value != Guid.Empty)
                    {
                        var metaTenantExists = await _context.Tenants.AnyAsync(t => t.Id == clerkMetaTenantId.Value && !t.IsDeleted, cancellationToken);
                        if (metaTenantExists)
                        {
                            Role? matchedRole = null;
                            if (!string.IsNullOrWhiteSpace(clerkMetaRoleKey))
                            {
                                var rk = clerkMetaRoleKey.ToLowerInvariant();
                                matchedRole = await _context.Roles
                                    .FirstOrDefaultAsync(r => r.Key.ToLower() == rk && (r.TenantId == null || r.TenantId == clerkMetaTenantId.Value), cancellationToken);
                            }
                            if (matchedRole == null && isSuperAdmin)
                            {
                                matchedRole = await _context.Roles.FirstOrDefaultAsync(r => r.Id == SeedConstants.Roles.SuperAdminRoleId, cancellationToken);
                            }

                            if (matchedRole != null)
                            {
                                await _context.TenantMembers.AddAsync(new TenantMember
                                {
                                    Id = Guid.NewGuid(),
                                    TenantId = clerkMetaTenantId.Value,
                                    UserId = newUser.Id,
                                    RoleId = matchedRole.Id,
                                    CreatedAt = DateTime.UtcNow
                                }, cancellationToken);
                            }
                        }
                    }
                    else if (isAdmin || isSuperAdmin)
                    {
                        var defaultTenantId = SeedConstants.DefaultTenantId;
                        var targetRoleId = isSuperAdmin
                            ? SeedConstants.Roles.SuperAdminRoleId
                            : SeedConstants.Roles.AdminRoleId;

                        var tenantExists = await _context.Tenants.AnyAsync(t => t.Id == defaultTenantId, cancellationToken);
                        var roleExists = await _context.Roles.AnyAsync(r => r.Id == targetRoleId, cancellationToken);
                        if (tenantExists && roleExists)
                        {
                            var newMembership = new TenantMember
                            {
                                Id = Guid.NewGuid(),
                                TenantId = defaultTenantId,
                                UserId = newUser.Id,
                                RoleId = targetRoleId,
                                CreatedAt = DateTime.UtcNow
                            };
                            await _context.TenantMembers.AddAsync(newMembership, cancellationToken);
                        }
                    }

                    await _context.SaveChangesAsync(cancellationToken);
                    _logger?.LogInformation("Auto-provisioned new verified user '{Email}' ({AuthUserId}) with SuperAdmin={IsSuperAdmin}.", cleanEmail, authUserId, isSuperAdmin);
                    return newUser;
                }
                catch (Exception ex)
                {
                    _logger?.LogWarning(ex, "Database concurrency/exception while auto-provisioning '{Email}'. Attempting retrieval...", cleanEmail);
                    var freshUser = await GetByEmailAsync(cleanEmail, cancellationToken);
                    if (freshUser != null && !freshUser.IsDeleted)
                    {
                        return freshUser;
                    }
                }
            }
        }
        else if (!string.IsNullOrWhiteSpace(effectiveEmail) && !isEmailVerified)
        {
            _logger?.LogWarning("Security Audit: Skipping auto-linking from IP '{IpAddress}' [Tenant: {TenantScope}] for AuthUserId '{AuthUserId}' because email '{Email}' is unverified.",
                ipAddress, tenantScope, authUserId, effectiveEmail);
        }

        return null;
    }

    public void Delete(User user)
    {
        _context.Users.Remove(user);
    }
}
