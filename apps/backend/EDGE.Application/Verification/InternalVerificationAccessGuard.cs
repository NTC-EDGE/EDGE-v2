using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Verification;

/// <summary>
/// Central authorization guard ensuring only authorized internal NTC officers
/// (Evaluators, Chief of EOD, Regional Directors, Legal, and Admins) can query
/// the nationwide cross-region license/permit verification registry.
/// Client/applicant accounts are rejected.
/// </summary>
public static class InternalVerificationAccessGuard
{
    public static readonly string[] RequiredPermissions =
    {
        Permissions.EvaluateApplication,
        Permissions.ReadApplication,
        Permissions.ViewAllApplications,
        Permissions.ApproveApplication,
        Permissions.IssueApplication,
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
