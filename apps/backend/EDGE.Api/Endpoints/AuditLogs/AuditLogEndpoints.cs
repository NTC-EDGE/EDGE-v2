using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.AuditLogs.Queries.GetAuditLogs;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Api.Endpoints.AuditLogs.DTOs;

namespace EDGE.Api.Endpoints.AuditLogs;

public static class AuditLogEndpoints
{
    public static RouteGroupBuilder MapAuditLogEndpoints(this RouteGroupBuilder group)
    {
        var logs = group.MapGroup("audit-logs")
            .WithTags("Audit Logs");

        logs.MapGet("/", GetAuditLogs)
            .RequireAuthorization()
            .WithName("GetAuditLogs")
            .WithSummary("Get system and application workflow audit logs")
            .WithDescription("Retrieves paginated audit logs. System Administrators may view global or tenant-scoped logs; Regional Supervisors and Auditors may view logs strictly scoped to their tenant.")
            .Produces<PagedAuditLogsResponse>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        return group;
    }

    public static async Task<IResult> GetAuditLogs(
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        [FromQuery] string? searchTerm,
        [FromQuery] Guid? tenantId,
        [FromQuery] string? type,
        [FromQuery] string? action,
        IMediator mediator,
        IUserAuthorizationService userAuthService,
        ICurrentUserService currentUserService,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService visibilityService,
        IUserRepository userRepository,
        CancellationToken cancellationToken)
    {
        var isSystemAdmin = await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);

        var hasTenantAuditPermission = isSystemAdmin || await userAuthService.HasAnyPermissionAsync(
            new[]
            {
                Permissions.ViewAuditLogs,
                Permissions.ViewAllApplications,
                Permissions.ApproveApplication,
                Permissions.UpdateTenants,
                Permissions.SupportDiagnostics
            },
            cancellationToken);

        if (!hasTenantAuditPermission)
        {
            var staffContext = await userRepository.GetStaffUserContextAsync(currentUserService.UserId, string.Empty, cancellationToken);
            var roleLower = (staffContext.StaffRole ?? string.Empty).ToLowerInvariant();
            hasTenantAuditPermission =
                roleLower.Contains("supervisor") ||
                roleLower.Contains("auditor") ||
                roleLower.Contains("director") ||
                roleLower.Contains("chief") ||
                roleLower.Contains("legal") ||
                roleLower.Contains("admin");
        }

        if (!hasTenantAuditPermission)
        {
            return Results.Forbid();
        }

        Guid? effectiveTenantId;
        bool strictTenantIsolation;
        IReadOnlyCollection<Guid>? excludedTenantIds = null;

        if (isSystemAdmin)
        {
            effectiveTenantId = tenantId.HasValue && tenantId.Value != Guid.Empty
                ? tenantId
                : null;
            strictTenantIsolation = false;

            if (effectiveTenantId.HasValue)
            {
                if (!await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(effectiveTenantId.Value, cancellationToken))
                {
                    return Results.Json(
                        new
                        {
                            code = "TENANT_DATA_PRIVACY_RESTRICTED",
                            message = "This regional office has restricted System Admin access to its operational audit logs."
                        },
                        statusCode: StatusCodes.Status403Forbidden);
                }
            }
            else
            {
                var restrictedTenantIds = await visibilityService.GetRestrictedTenantIdsForCurrentUserAsync(cancellationToken);
                if (restrictedTenantIds.Count > 0)
                {
                    excludedTenantIds = restrictedTenantIds;
                }
            }
        }
        else
        {
            effectiveTenantId = tenantContextService.TenantId ?? currentUserService.TenantId;
            if (!effectiveTenantId.HasValue || effectiveTenantId.Value == Guid.Empty)
            {
                var staffUser = await userRepository.ResolveCurrentUserAsync(currentUserService, cancellationToken);
                var membershipTenantId = staffUser?.TenantMemberships?
                    .FirstOrDefault(m => !m.IsDeleted && !m.IsVacant && m.TenantId != Guid.Empty)?.TenantId;
                if (membershipTenantId.HasValue && membershipTenantId.Value != Guid.Empty)
                {
                    effectiveTenantId = membershipTenantId;
                }
            }
            strictTenantIsolation = true;
        }

        var normalizedPage = Math.Max(1, pageNumber ?? 1);
        var normalizedSize = Math.Clamp(pageSize ?? 20, 1, 200);

        var (items, totalCount) = await mediator.Send(
            new GetAuditLogsQuery(
                PageNumber: normalizedPage,
                PageSize: normalizedSize,
                SearchTerm: searchTerm,
                TenantId: effectiveTenantId,
                Type: type,
                Action: action,
                StrictTenantIsolation: strictTenantIsolation,
                ExcludedTenantIds: excludedTenantIds),
            cancellationToken);

        return Results.Ok(new PagedAuditLogsResponse
        {
            Succeeded = true,
            Data = items,
            TotalCount = totalCount,
            PageNumber = normalizedPage,
            PageSize = normalizedSize
        });
    }
}
