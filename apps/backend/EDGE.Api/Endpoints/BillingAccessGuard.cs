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
    public static async Task<IResult?> CheckPrintAccessAsync(
        HttpContext httpContext,
        EDGE.Domain.Entities.Application? app,
        StatementOfAccount? soa,
        OrderOfPayment? op,
        bool isOrderOfPayment,
        CancellationToken cancellationToken)
    {
        if (app != null && app.TenantId != Guid.Empty)
        {
            var visibilityService = httpContext.RequestServices.GetService<ITenantDataVisibilityService>();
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

        var tenantContextService = httpContext.RequestServices.GetService<ITenantContextService>();
        var isInternalStaff = false;

        if (tenantContextService != null)
        {
            isInternalStaff = await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken)
                || (app != null
                    && app.TenantId != Guid.Empty
                    && await tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken));
        }

        if (isInternalStaff)
        {
            return null;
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
}
