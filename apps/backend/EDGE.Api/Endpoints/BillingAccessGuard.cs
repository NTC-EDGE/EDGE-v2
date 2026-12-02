using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using EDGE.Application.Applications.Helpers;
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
