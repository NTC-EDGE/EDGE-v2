using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Api.Endpoints;

internal static class BillingAccessGuard
{
    public static bool IsCallerAuthenticated(HttpContext httpContext)
    {
        if (httpContext.User?.Identity?.IsAuthenticated == true)
        {
            return true;
        }

        var currentUserService = httpContext.RequestServices?.GetService<ICurrentUserService>();
        return !string.IsNullOrWhiteSpace(currentUserService?.UserId);
    }

    public static async Task<bool> IsApplicationOwnerAsync(
        HttpContext httpContext,
        EDGE.Domain.Entities.Application? app,
        CancellationToken cancellationToken)
    {
        if (app == null)
        {
            return false;
        }

        var currentUserService = httpContext.RequestServices?.GetService<ICurrentUserService>();
        var authUserId = currentUserService?.UserId;
        if (string.IsNullOrWhiteSpace(authUserId))
        {
            return false;
        }

        if (Guid.TryParse(authUserId, out var parsedGuid) && app.UserId == parsedGuid)
        {
            return true;
        }

        if (app.User != null &&
            !string.IsNullOrWhiteSpace(app.User.AuthUserId) &&
            string.Equals(app.User.AuthUserId, authUserId, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var userRepository = httpContext.RequestServices?.GetService<IUserRepository>();
        if (userRepository != null && currentUserService != null)
        {
            var currentUser = await userRepository.ResolveCurrentUserAsync(currentUserService, cancellationToken);
            if (currentUser != null)
            {
                if (app.UserId == currentUser.Id)
                {
                    return true;
                }

                if (app.User != null &&
                    !string.IsNullOrWhiteSpace(currentUser.Email) &&
                    string.Equals(currentUser.Email, app.User.Email, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
        }

        return false;
    }

    public static async Task<IResult?> CheckPrintAccessAsync(
        HttpContext httpContext,
        EDGE.Domain.Entities.Application? app,
        StatementOfAccount? soa,
        OrderOfPayment? op,
        bool isOrderOfPayment,
        CancellationToken cancellationToken)
    {
        if (!IsCallerAuthenticated(httpContext))
        {
            return Results.Unauthorized();
        }

        if (app != null && app.TenantId != Guid.Empty)
        {
            var visibilityService = httpContext.RequestServices?.GetService<ITenantDataVisibilityService>();
            if (visibilityService != null &&
                !await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(app.TenantId, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_DATA_PRIVACY_RESTRICTED",
                        message = "This regional office has restricted System Admin access to its billing and transaction documents."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        var tenantContextService = httpContext.RequestServices?.GetService<ITenantContextService>();
        var isInternalStaff = false;

        if (tenantContextService != null)
        {
            isInternalStaff = await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken)
                || (app != null
                    && app.TenantId != Guid.Empty
                    && await tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken));
        }

        if (!isInternalStaff && (app == null || app.TenantId == Guid.Empty))
        {
            var userAuthService = httpContext.RequestServices?.GetService<IUserAuthorizationService>();
            if (userAuthService != null)
            {
                isInternalStaff = await userAuthService.HasAnyPermissionAsync(new[]
                {
                    Permissions.ReadApplication,
                    Permissions.ViewAllApplications,
                    Permissions.CreateBilling,
                    Permissions.ApproveSoa,
                    Permissions.CollectPayment,
                    Permissions.ReceiptsRead
                }, cancellationToken);
            }
        }

        if (isInternalStaff)
        {
            return null;
        }

        var isOwner = await IsApplicationOwnerAsync(httpContext, app, cancellationToken);
        if (!isOwner)
        {
            return Results.Forbid();
        }

        if (BillingDocumentAccessHelper.CanClientAccessBillingDocument(app, soa, op, isOrderOfPayment))
        {
            return null;
        }

        return Results.Json(
            new
            {
                code = BillingDocumentAccessHelper.AccountantApprovalRequiredCode,
                message = BillingDocumentAccessHelper.AccountantApprovalRequiredMessage
            },
            statusCode: StatusCodes.Status403Forbidden);
    }

    public static async Task<IResult?> CheckReceiptPrintAccessAsync(
        HttpContext httpContext,
        EDGE.Domain.Entities.Application? app,
        OfficialReceipt? receipt,
        CancellationToken cancellationToken)
    {
        if (!IsCallerAuthenticated(httpContext))
        {
            return Results.Unauthorized();
        }

        var tenantId = receipt != null && receipt.TenantId != Guid.Empty
            ? receipt.TenantId
            : (app?.TenantId ?? Guid.Empty);

        if (tenantId != Guid.Empty)
        {
            var visibilityService = httpContext.RequestServices?.GetService<ITenantDataVisibilityService>();
            if (visibilityService != null &&
                !await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(tenantId, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_DATA_PRIVACY_RESTRICTED",
                        message = "This regional office has restricted System Admin access to its billing and receipt documents."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        var tenantContextService = httpContext.RequestServices?.GetService<ITenantContextService>();
        var isInternalStaff = false;

        if (tenantContextService != null)
        {
            isInternalStaff = await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken)
                || (tenantId != Guid.Empty
                    && await tenantContextService.IsUserActiveMemberAsync(tenantId, cancellationToken));
        }

        if (!isInternalStaff && tenantId == Guid.Empty)
        {
            var userAuthService = httpContext.RequestServices?.GetService<IUserAuthorizationService>();
            if (userAuthService != null)
            {
                isInternalStaff = await userAuthService.HasAnyPermissionAsync(new[]
                {
                    Permissions.ReceiptsRead,
                    Permissions.CollectPayment,
                    Permissions.ReadApplication,
                    Permissions.ViewAllApplications
                }, cancellationToken);
            }
        }

        if (isInternalStaff)
        {
            return null;
        }

        if (await IsApplicationOwnerAsync(httpContext, app, cancellationToken))
        {
            return null;
        }

        return Results.Forbid();
    }
}
