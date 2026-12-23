using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Applications.Commands.LegacyImport;

/// <summary>
/// Authorization guard ensuring only authorized regional admins / officers
/// can validate, commit, or view Legacy Transaction Excel Imports.
/// Client accounts are rejected.
/// </summary>
public static class LegacyImportAccessGuard
{
    public static readonly string[] RequiredPermissions =
    {
        Permissions.ImportCsvApplications,
        Permissions.IssueApplication,
        Permissions.UpdateTenants,
        Permissions.ApproveApplication,
        Permissions.SystemAdmin
    };

    public static async Task<bool> CanAccessAsync(
        ICurrentUserService currentUserService,
        IUserAuthorizationService authService,
        CancellationToken cancellationToken = default)
    {
        if (currentUserService.IsSuperAdminClaim || currentUserService.IsAdminClaim)
        {
            return true;
        }

        return await authService.HasAnyPermissionAsync(RequiredPermissions, cancellationToken);
    }
}
