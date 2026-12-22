using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using EDGE.Api.Endpoints.NotificationTemplates;
using EDGE.Api.Endpoints.Announcements;
using EDGE.Api.Endpoints.AuditLogs;
using EDGE.Api.Endpoints.SystemErrorLogs;
using EDGE.Api.Endpoints.SystemConfigs;
using EDGE.Api.Endpoints.Verification;

namespace EDGE.Api.Endpoints;

public static class EndpointConfiguration
{
    public static void MapApiEndpoints(this IEndpointRouteBuilder app, bool includeDemoPrintingEndpoints = false)
    {
        // Keep webhooks at '/webhooks/clerk' as configured in the Clerk developer portal
        app.MapWebhookEndpoints();

        // Only mount mock demo PDF rendering endpoints in Development to prevent unauthenticated compute abuse in Production
        if (includeDemoPrintingEndpoints)
        {
            app.MapFormPrintingEndpoints();
        }

        // Standardize all CRUD endpoints under the '/api/v2' route group prefix
        var apiV2Group = app.MapGroup("/api/v2");

        apiV2Group.MapHumanVerificationEndpoints();
        apiV2Group.MapTenantEndpoints();
        apiV2Group.MapTenantMemberEndpoints();
        apiV2Group.MapApplicationEndpoints();
        apiV2Group.MapSoaEndpoints();
        apiV2Group.MapSoaNoteEndpoints();
        apiV2Group.MapOpEndpoints();
        apiV2Group.MapUserEndpoints();
        apiV2Group.MapRoleEndpoints();
        apiV2Group.MapPermissionEndpoints();
        apiV2Group.MapRolePermissionEndpoints();
        apiV2Group.MapScheduleEndpoints();
        apiV2Group.MapServiceEndpoints();
        apiV2Group.MapServiceCategoryEndpoints();
        apiV2Group.MapFieldOfficeEndpoints();
        apiV2Group.MapApplicantEndpoints();
        apiV2Group.MapServiceNoteEndpoints();
        apiV2Group.MapStorageEndpoints();
        apiV2Group.MapRegionEndpoints();
        apiV2Group.MapProvinceEndpoints();
        apiV2Group.MapMunicipalityEndpoints();
        apiV2Group.MapBarangayEndpoints();
        apiV2Group.MapFeeEndpoints();
        apiV2Group.MapUacsAccountEndpoints();
        apiV2Group.MapFeeCalculationEndpoints();
        apiV2Group.MapComputationRuleEndpoints();
        apiV2Group.MapElementEndpoints();
        apiV2Group.MapServiceVariantFeeEndpoints();
        apiV2Group.MapServiceVariantElementFeeEndpoints();
        apiV2Group.MapServiceFeeEndpoints();
        apiV2Group.MapServiceVariantElementEndpoints();
        apiV2Group.MapRequirementEndpoints();
        apiV2Group.MapServiceVariantRequirementEndpoints();
        apiV2Group.MapServiceVariantEndpoints();
        apiV2Group.MapFormEndpoints();
        apiV2Group.MapFeedbackEndpoints();
        apiV2Group.MapSupportTicketEndpoints();
        apiV2Group.MapSystemAnnouncementEndpoints();
        apiV2Group.MapAuditLogEndpoints();
        apiV2Group.MapSystemConfigEndpoints();
        apiV2Group.MapDocumentVerificationEndpoints();
        apiV2Group.MapNotificationTemplateEndpoints();
        apiV2Group.MapSystemErrorLogEndpoints();
        apiV2Group.MapDocumentTypeEndpoints();
        apiV2Group.MapServiceInformationEndpoints();
        apiV2Group.MapReportEndpoints();
        apiV2Group.MapReceiptEndpoints();
        apiV2Group.MapTemplateEndpoints();
        apiV2Group.MapChatEndpoints();
        apiV2Group.MapMeetingEndpoints();
        apiV2Group.MapNotificationEndpoints();
    }
}
