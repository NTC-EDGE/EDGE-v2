using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

/// <summary>
/// Authoritative guard for per-region System Admin (SuperAdmin) operational data visibility.
/// Regional offices can restrict external central System Admins from viewing their regional
/// transactions, client records, applications, receipts, reports, feedback, and audit logs.
/// Active members of the regional office and external applicants/clients are never blocked by this guard.
/// </summary>
public interface ITenantDataVisibilityService
{
    /// <summary>
    /// Returns false only when the caller is an external System Admin (SuperAdmin who is not an
    /// active member of <paramref name="tenantId"/>) AND the tenant has restricted System Admin data visibility.
    /// </summary>
    Task<bool> CanCurrentUserViewTenantOperationalDataAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns true only when the caller is an active regional member of <paramref name="tenantId"/>
    /// (preventing an external System Admin from overriding a region's privacy setting).
    /// </summary>
    Task<bool> CanCurrentUserModifySystemAdminVisibilityAsync(
        Guid tenantId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns the set of tenant IDs whose operational data is hidden from the current user
    /// (empty for non-SuperAdmins; for SuperAdmins, all tenants with AllowSystemAdminDataVisibility = false
    /// excluding any tenants where the SuperAdmin has a direct active TenantMember record).
    /// </summary>
    Task<HashSet<Guid>> GetRestrictedTenantIdsForCurrentUserAsync(
        CancellationToken cancellationToken = default);
}
