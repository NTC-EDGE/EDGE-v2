using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.Applications.Commands.AddApplicantToApplication;
using EDGE.Application.Applications.Commands.AdminUpdateApplication;
using EDGE.Application.Applications.Commands.AdminUpdateApplicantProfile;
using EDGE.Application.Applications.Commands.AdminUpdateFormValues;
using EDGE.Application.Applications.Commands.BatchDeleteDraftApplications;
using EDGE.Application.Applications.Commands.DeleteDraftApplication;
using EDGE.Application.Applications.Commands.FinalizeApplicationSubmission;
using EDGE.Application.Applications.Commands.PreviewCsvImport;
using EDGE.Application.Applications.Commands.RemoveApplicantFromApplication;
using EDGE.Application.Applications.Commands.ConvertAssessmentToRealApplication;
using EDGE.Application.Applications.Commands.CreateModificationDraft;
using EDGE.Application.Applications.Commands.RenewApplication;
using EDGE.Application.Applications.Commands.LegacyImport;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Queries.GetLegacyImportBatches;
using EDGE.Application.Applications.Queries.GetLegacyImportTemplateSchema;
using EDGE.Application.Applications.Commands.ReprocessAssessment;
using EDGE.Application.Applications.Commands.SubmitApplication;
using EDGE.Application.Applications.Commands.UpdateApplication;
using EDGE.Application.Applications.Commands.UpdateApplicationApplicant;
using EDGE.Application.Applications.Commands.UpdateApplicationStatus;
using EDGE.Application.Applications.Commands.DeleteApplicantRequirement;
using EDGE.Application.Applications.Commands.UploadApplicantRequirement;
using EDGE.Application.Applications.Queries.GetApplicationActivities;
using EDGE.Application.Applications.Queries.GetAllApplications;
using EDGE.Application.Applications.Queries.GetMyApplications;
using EDGE.Application.Applications.Queries.GetApplicationById;
using EDGE.Application.Applications.Queries.GetApplicationsByApplicant;
using EDGE.Application.Applications.Queries.GetDraftApplications;
using EDGE.Application.Applications.Queries.GetApplicantServiceFormSubmission;
using EDGE.Application.Applications.Queries.GetApplicantRequirements;
using EDGE.Application.Applications.Commands.CreateSoa;
using EDGE.Application.Applications.Commands.ApproveSoa;
using EDGE.Application.Applications.Commands.ReturnSoa;
using EDGE.Application.Applications.Commands.VerifyPayment;
using EDGE.Application.Applications.Commands.ReturnOp;
using EDGE.Application.Applications.Commands.TogglePinApplication;
using EDGE.Application.Applications.Commands.ToggleArchiveApplication;
using EDGE.Application.Applications.Commands.CreateFormSubmission;
using EDGE.Application.Applications.Commands.UpdateFormSubmissionValues;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Applications.Commands.SaveIssuanceDraft;
using EDGE.Application.Applications.Commands.TransitionIssuanceApproval;
using EDGE.Application.Applications.Commands.SubmitPayment;
using EDGE.Application.Applications.Queries.GenerateNextDocumentNumber;
using EDGE.Application.Storage.Queries.GetFileDownload;
using EDGE.Infrastructure.Printing.Models;
using Microsoft.Extensions.DependencyInjection;

using EDGE.Domain.Enums;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Services;
using Microsoft.AspNetCore.Mvc;

using EDGE.Application.Common.Models;
using EDGE.Application.Services.Queries.GetServiceCsvTemplate;

namespace EDGE.Api.Endpoints;

public static class ApplicationEndpoints
{
    public static IEndpointRouteBuilder MapApplicationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/applications").WithTags("Application");

        group.MapPost("/csv-preview", PreviewCsvImport)
            .DisableAntiforgery()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.FileUpload)
            .WithName("PreviewCsvImport")
            .WithSummary("Preview CSV bulk application import")
            .WithDescription("Validates and previews application details imported from a CSV file before finalized submission.");

        group.MapGet("/legacy-import/template-schema", GetLegacyImportTemplateSchemaEndpoint)
            .RequireAuthorization()
            .WithName("GetLegacyImportTemplateSchema")
            .WithSummary("Retrieve Form Builder-driven Excel template schema for a service")
            .WithDescription("Returns the exact Form Builder scalar fields and multi-sheet tabular/equipment columns for a selected NTC service and transaction variant.");

        group.MapPost("/legacy-import/validate", ValidateLegacyImportEndpoint)
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.FileUpload)
            .WithName("ValidateLegacyImport")
            .WithSummary("Validate legacy regional transactions before import")
            .WithDescription("Performs dry-run validation, service matching, client account detection, and duplicate checking on parsed legacy Excel/CSV rows.");

        group.MapPost("/legacy-import/commit", CommitLegacyImportEndpoint)
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.StrictMutation)
            .WithName("CommitLegacyImport")
            .WithSummary("Commit validated legacy regional transactions into NTC-EDGE")
            .WithDescription("Imports validated historical transactions from MS Access or external regional systems as completed NTC-EDGE records.");

        group.MapGet("/legacy-import/batches", GetLegacyImportBatchesEndpoint)
            .RequireAuthorization()
            .WithName("GetLegacyImportBatches")
            .WithSummary("Retrieve paginated legacy import batch history")
            .WithDescription("Returns paginated audit history of past legacy transaction batches uploaded for the regional office.");

        group.MapPost("/", SubmitApplication)
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.StrictMutation)
            .WithName("SubmitApplication")
            .WithSummary("Create draft bulk application")
            .WithDescription("Initiates a draft bulk application under the selected service catalog, establishing the application shell.");

        group.MapGet("/", GetAllApplications)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetAllApplications")
            .WithSummary("Retrieve all applications")
            .WithDescription("Retrieves all applications for the current user, optionally filtered by status.");

        group.MapGet("/activities", GetApplicationActivities)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetApplicationActivities")
            .WithSummary("Retrieve lightweight application activities feed")
            .WithDescription("Retrieves paged application cards for the activities feed without heavy global metrics.");

        group.MapGet("/me", GetMyApplications)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetMyApplications")
            .WithSummary("Retrieve user applications and statistics")
            .WithDescription("Retrieves all applications and status statistics for the authenticated user.");

        group.MapGet("/me/drafts", GetDraftApplications)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetMyDraftApplications")
            .WithSummary("Retrieve user draft applications summary or category specific drafts")
            .WithDescription("Fetches draft applications summary or category-specific drafts owned by the authenticated caller.");

        group.MapGet("/me/drafts/{categoryParam}", (
            string categoryParam,
            [FromQuery] int? page,
            [FromQuery] int? pageNumber,
            [FromQuery] int? pageSize,
            [FromQuery] string? search,
            IMediator mediator) =>
            GetDraftApplications(categoryParam, page, pageNumber, pageSize, search, mediator))
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetMyDraftApplicationsByParam")
            .WithSummary("Retrieve user draft applications by category parameter");

        group.MapGet("/drafts", GetDraftApplications)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetDraftApplications")
            .WithSummary("Retrieve draft applications")
            .WithDescription("Fetches all draft/unsubmitted applications owned by the authenticated caller.");

        group.MapGet("/drafts/{categoryParam}", (
            string categoryParam,
            [FromQuery] int? page,
            [FromQuery] int? pageNumber,
            [FromQuery] int? pageSize,
            [FromQuery] string? search,
            IMediator mediator) =>
            GetDraftApplications(categoryParam, page, pageNumber, pageSize, search, mediator))
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("GetDraftApplicationsByParam")
            .WithSummary("Retrieve draft applications by category parameter");

        group.MapGet("/{id:guid}", GetApplicationById)
            .WithName("GetApplicationById")
            .WithSummary("Retrieve application by ID")
            .WithDescription("Retrieves detailed profile, status history, and applicant records for a specific application.");

        group.MapGet("/{id:guid}/applicants/{applicantId:guid}/form-submission", GetApplicantServiceFormSubmissionEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ReadApplication))
            .WithName("GetApplicantServiceFormSubmission")
            .WithSummary("Retrieve form submission for an applicant and specific application service applied")
            .WithDescription("Fetches the form layout schema populated with field values submitted by a specific applicant for a specific application service.");

        group.MapPost("/{id:guid}/form-submissions", CreateFormSubmissionEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .WithName("CreateFormSubmission")
            .WithSummary("Client form submission")
            .WithDescription("Creates a new form submission with applicant field values.");

        group.MapPut("/{id:guid}/form-submissions/{submissionId:guid}", UpdateFormSubmissionValuesEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("UpdateFormSubmissionValues")
            .WithSummary("Client update for submitted form values")
            .WithDescription("Updates submitted field values on an existing form submission.");

        group.MapPut("/{id:guid}", UpdateApplicationDraft)
            .WithName("UpdateApplicationDraft")
            .WithSummary("Update application draft details")
            .WithDescription("Modifies core properties or metadata of a draft bulk application.");

        group.MapPost("/{id:guid}/convert-to-real", ConvertAssessmentToRealEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .WithName("ConvertAssessmentToRealApplication")
            .WithSummary("Convert pre-assessment application to real application")
            .WithDescription("Converts an assessed application into an official application advancing to payment.");

        group.MapPost("/{id:guid}/reprocess-assessment", ReprocessAssessmentEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .WithName("ReprocessAssessment")
            .WithSummary("Request re-assessment for an assessment-only application")
            .WithDescription("Requests re-evaluation and recalculation of SOA for an assessment-only application.");

        group.MapPost("/{id:guid}/modification-draft", CreateModificationDraftEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .WithName("CreateModificationDraft")
            .WithSummary("Create a new modification draft application from a completed application")
            .WithDescription("Clones a completed single or bulk application (or selected completed applicants) into a brand-new Modification draft application.");

        group.MapPatch("/{id:guid}/status", UpdateApplicationStatus)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("UpdateApplicationStatus")
            .WithSummary("Update application status")
            .WithDescription("Updates status of the application (e.g. UnderEvaluation, Approved) and logs history.");

        group.MapPatch("/{id:guid}/admin-update", AdminUpdateApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("AdminUpdateApplication")
            .WithSummary("Agency administrative correction update")
            .WithDescription("Updates application fields during review and records CorrectionAuditTrail entries.");

        group.MapPatch("/{id:guid}/applicants/{applicantId:guid}/admin-update", AdminUpdateApplicantProfileEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("AdminUpdateApplicantProfile")
            .WithSummary("Agency administrative update for applicant profile")
            .WithDescription("Updates applicant profile details during review and records CorrectionAuditTrail entries.");

        group.MapPatch("/{id:guid}/applicants/{applicantId:guid}/form-values/admin-update", AdminUpdateFormValuesEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("AdminUpdateFormValues")
            .WithSummary("Agency administrative update for form field values")
            .WithDescription("Updates form field values during review and records CorrectionAuditTrail entries.");

        group.MapPatch("/{id:guid}/evaluate", EvaluateApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.EvaluateApplication))
            .WithName("EvaluateApplication")
            .WithSummary("Evaluate application")
            .WithDescription("Transitions application status to Evaluating and logs status history.");

        group.MapPatch("/{id:guid}/pin", TogglePinApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("TogglePinApplication")
            .WithSummary("Toggle pin status")
            .WithDescription("Pins or unpins an application for top-of-feed display.");

        group.MapPatch("/{id:guid}/archive", ToggleArchiveApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.UpdateApplication))
            .WithName("ToggleArchiveApplication")
            .WithSummary("Toggle archive status")
            .WithDescription("Archives or unarchives an application.");

        group.MapPatch("/{id:guid}/approve-accountant", ApproveAccountantEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ApproveSoa))
            .WithName("ApproveAccountant")
            .WithSummary("Accountant approves application and SOA")
            .WithDescription("Approves Statement of Account, generates Order of Payment, and advances application to PendingPayment.");

        group.MapPost("/{id:guid}/issue", IssueApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.IssueApplication))
            .WithName("IssueApplication")
            .WithSummary("Issue document and license")
            .WithDescription("Issues statutory license, certificate, or permit, assigns form/license control numbers, and marks application completed.");

        group.MapPut("/{id:guid}/issuance-draft", SaveIssuanceDraftEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ReadApplication))
            .WithName("SaveIssuanceDraft")
            .WithSummary("Save issuance draft details")
            .WithDescription("Saves or updates accountable form and license/permit numbers while keeping the application in ForIssuance, optionally endorsing to Chief of EOD.");

        group.MapPut("/{id:guid}/service-notes", UpdateApplicationServiceNotesEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ReadApplication))
            .WithName("UpdateApplicationServiceNotes")
            .WithSummary("Update printable service notes for an application")
            .WithDescription("Updates or amends the printable Service Notes snapshot for an application before approval/release, or via governed post-approval amendment with a mandatory reason.");

        group.MapPost("/{id:guid}/issuance/transition", TransitionIssuanceApprovalEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ReadApplication))
            .WithName("TransitionIssuanceApproval")
            .WithSummary("Transition post-payment issuance approval stage")
            .WithDescription("Advances or returns post-payment issuance approval between Evaluator, Chief of EOD, and Regional Director while keeping the application in ForIssuance.");

        group.MapGet("/{id:guid}/next-document-numbers", GetNextDocumentNumbersEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.IssueApplication))
            .WithName("GetNextDocumentNumbers")
            .WithSummary("Generate recommended document and license numbers")
            .WithDescription("Generates next sequential form and license numbers based on regional office prefix and service type.");

        group.MapGet("/{id:guid}/issued-document/print", PrintIssuedDocumentEndpoint)
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("PrintIssuedDocument")
            .WithSummary("Print Issued Document and License")
            .WithDescription("Generates and downloads official printable PDF statutory license, certificate, or permit document for the application.");

        group.MapGet("/{id:guid}/issuance/print", PrintIssuedDocumentEndpoint)
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("PrintIssuance")
            .WithSummary("Print Issuance Document")
            .WithDescription("Alias for PrintIssuedDocument.");

        group.MapGet("/{id:guid}/form/print", PrintApplicationFormEndpoint)
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("PrintApplicationForm")
            .WithSummary("Print Application Form")
            .WithDescription("Generates and downloads official printable PDF statutory application form (NTC 1-01 through NTC 1-25) for the application.");

        group.MapGet("/{id:guid}/form/download", (
            Guid id,
            [FromQuery] Guid? applicantId,
            [FromQuery] string? formCode,
            IApplicationFullRepository repository,
            IFormPrintingService printingService,
            HttpContext httpContext,
            ICurrentUserService currentUserService,
            IUserAuthorizationService userAuthorizationService,
            ITenantContextService tenantContextService,
            IUserRepository userRepository,
            IOfficialReceiptRepository? receiptRepository = null,
            CancellationToken cancellationToken = default) =>
            PrintApplicationFormEndpoint(
                id,
                applicantId,
                repository,
                printingService,
                httpContext,
                currentUserService,
                userAuthorizationService,
                tenantContextService,
                userRepository,
                receiptRepository,
                download: true,
                formCode: formCode,
                cancellationToken: cancellationToken))
            .RequireAuthorization()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("DownloadApplicationForm")
            .WithSummary("Download Application Form")
            .WithDescription("Alias for PrintApplicationForm with download=true.");

        group.MapDelete("/me/drafts/{id:guid}", DeleteDraftApplication)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("DeleteMyDraftApplication")
            .WithSummary("Delete user draft application")
            .WithDescription("Permanently removes a user's draft application and its associated entries.");

        group.MapPost("/me/drafts/batch-delete", BatchDeleteDraftApplications)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ViewOwnApplications))
            .WithName("BatchDeleteMyDraftApplications")
            .WithSummary("Batch delete user draft applications")
            .WithDescription("Permanently removes multiple user draft applications and their associated entries.");

        group.MapDelete("/{id:guid}", DeleteDraftApplication)
            .WithName("DeleteDraftApplication")
            .WithSummary("Delete draft application")
            .WithDescription("Permanently removes a draft application and its associated applicant entries.");

        group.MapPost("/{id:guid}/submit", FinalizeApplicationSubmission)
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.StrictMutation)
            .WithName("FinalizeApplicationSubmission")
            .WithSummary("Finalize and submit application")
            .WithDescription("Transitions a draft application to submitted state, locking files and triggering workflows.");

        group.MapPost("/{id:guid}/renew", RenewApplicationEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.StrictMutation)
            .WithName("RenewApplication")
            .WithSummary("Submit renewal application from an expiring or expired license")
            .WithDescription("Creates and submits a new linked renewal application from an eligible issued license or permit, updating the source application to show renewal in progress.");

        group.MapPost("/{id:guid}/submit-payment", SubmitPaymentEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SubmitApplication))
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.StrictMutation)
            .WithName("SubmitPayment")
            .WithSummary("Client payment submission")
            .WithDescription("Submits client payment reference and details, advancing Order of Payment to Processing for Cashier collection verification.");

        group.MapPost("/{id:guid}/applicants/{applicantId:guid}/requirements", UploadApplicantRequirement)
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.FileUpload)
            .WithName("UploadApplicantRequirement")
            .WithSummary("Upload applicant requirement attachment")
            .WithDescription("Uploads or appends a file attachment satisfying a document requirement for a single applicant.");

        group.MapDelete("/{id:guid}/applicants/{applicantId:guid}/requirements/{submittedRequirementId:guid}", DeleteApplicantRequirementEndpoint)
            .RequireAuthorization()
            .WithName("DeleteApplicantRequirement")
            .WithSummary("Delete a specific applicant requirement attachment")
            .WithDescription("Removes a single submitted file attachment from an applicant's document requirement.");

        group.MapGet("/{id:guid}/applicants/{applicantId:guid}/requirements", GetApplicantRequirementsEndpoint)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.ReadApplication))
            .WithName("GetApplicantRequirements")
            .WithSummary("Retrieve applicant service variant requirements and submitted documents")
            .WithDescription("Fetches the required and optional requirements for a specific applicant service variant context alongside submitted file metadata.");

        group.MapPatch("/{id:guid}/applicants/{applicantId:guid}", UpdateApplicationApplicant)
            .WithName("UpdateApplicationApplicant")
            .WithSummary("Update application applicant details")
            .WithDescription("Updates personal details and form values for a single applicant within an application.");

        group.MapDelete("/{id:guid}/applicants/{applicantId:guid}", RemoveApplicationApplicant)
            .WithName("RemoveApplicationApplicant")
            .WithSummary("Remove applicant from application")
            .WithDescription("Removes a single applicant from an existing draft bulk application.");

        group.MapPost("/{id:guid}/applicants", AddApplicationApplicant)
            .WithName("AddApplicationApplicant")
            .WithSummary("Add new applicant to application")
            .WithDescription("Adds a new applicant to an existing draft bulk application.");

        app.MapGet("/applicants/{applicantId:guid}/applications", GetApplicationsByApplicant)
            .WithName("GetApplicationsByApplicant")
            .WithTags("Application")
            .WithSummary("Get applications by applicant ID")
            .WithDescription("Retrieves all parent bulk applications associated with a specific applicant ID.");

        // V2 tenant-specific mappings

        app.MapPost("/tenants/{id:guid}/applications", SubmitTenantApplication)
            .WithName("SubmitTenantApplication")
            .WithTags("Application")
            .WithSummary("Submit tenant-scoped application")
            .WithDescription("Creates and validates a single application submission linked to a specific tenant.");

        app.MapPatch("/tenants/{id:guid}/applications/{appId:guid}/status", UpdateTenantApplicationStatus)
            .WithName("UpdateTenantApplicationStatus")
            .WithTags("Application")
            .WithSummary("Update tenant application status")
            .WithDescription("Updates application status and logs status history for a tenant-scoped application.");

        app.MapPatch("/tenants/{id:guid}/applications/{appId:guid}", UploadTenantApplicationRequirement)
            .WithName("UploadTenantApplicationRequirement")
            .WithTags("Application")
            .WithSummary("Upload tenant application requirement")
            .WithDescription("Updates or uploads a requirement file for a tenant-scoped application.");

        app.MapGet("/services/{id:guid}/csv-template", GetServiceCsvTemplate)
            .WithTags("Services")
            .WithName("GetServiceCsvTemplate")
            .WithSummary("Get service CSV import template")
            .WithDescription("Downloads the CSV file template format matching the required input schema for the specified service.");

        return app;
    }

    [HasPermission(Permissions.ImportCsvApplications)]
    public static async Task<IResult> PreviewCsvImport(IFormFile file, Guid? serviceId, IMediator mediator)
    {
        if (file == null || file.Length == 0)
        {
            return Results.BadRequest(ApiResponse<object>.Fail("No CSV file uploaded."));
        }

        using var stream = file.OpenReadStream();
        var result = await mediator.Send(new PreviewCsvImportCommand(stream, serviceId));
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> SubmitApplication(SubmitApplicationCommand command, IMediator mediator)
    {
        var result = await mediator.Send(command);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403"))
            {
                return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
            }
            return Results.BadRequest(result);
        }

        return Results.Created($"/api/v2/applications/{result.Data}", result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> GetAllApplications(
        [FromQuery] ApplicationStatus? status,
        [FromQuery] string? queueTab,
        [FromQuery] string? scope,
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        [FromQuery] string? searchTerm,
        [FromQuery] string? mode,
        [FromQuery] Guid? tenantId,
        [FromQuery] string? role,
        [FromQuery] string? assignedTo,
        [FromQuery] string? fieldOffice,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetAllApplicationsQuery(
            Status: status,
            QueueTab: queueTab,
            Scope: scope,
            PageNumber: pageNumber,
            PageSize: pageSize,
            SearchTerm: searchTerm,
            Mode: mode,
            TenantId: tenantId,
            FieldOffice: fieldOffice,
            AssignedTo: assignedTo,
            Role: role));
        if (!result.Succeeded && result.Message != null && result.Message.StartsWith("401"))
        {
            return Results.Unauthorized();
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> GetApplicationActivities(
        [FromQuery] ApplicationStatus? status,
        [FromQuery] string? queueTab,
        [FromQuery] string? scope,
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        [FromQuery] string? searchTerm,
        [FromQuery] string? mode,
        [FromQuery] Guid? tenantId,
        [FromQuery] string? role,
        [FromQuery] string? assignedTo,
        [FromQuery] string? fieldOffice,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetApplicationActivitiesQuery(
            Status: status,
            QueueTab: queueTab,
            Scope: scope,
            PageNumber: pageNumber,
            PageSize: pageSize,
            SearchTerm: searchTerm,
            Mode: mode,
            TenantId: tenantId,
            FieldOffice: fieldOffice,
            AssignedTo: assignedTo,
            Role: role));
        if (!result.Succeeded && result.Message != null && result.Message.StartsWith("401"))
        {
            return Results.Unauthorized();
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> GetMyApplications(
        [FromQuery] ApplicationStatus? status,
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        [FromQuery] string? searchTerm,
        [FromQuery] string? mode,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetMyApplicationsQuery(status, pageNumber, pageSize, searchTerm, mode));
        if (!result.Succeeded && result.Message != null && result.Message.StartsWith("401"))
        {
            return Results.Unauthorized();
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> GetDraftApplications(
        [FromQuery] string? categoryId,
        [FromQuery] int? page,
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        [FromQuery] string? search,
        IMediator mediator)
    {
        var effectivePageNumber = pageNumber ?? page ?? 1;
        var effectivePageSize = pageSize ?? 10;

        var result = await mediator.Send(new GetDraftApplicationsQuery(
            CategoryParam: categoryId,
            PageNumber: effectivePageNumber,
            PageSize: effectivePageSize,
            SearchTerm: search
        ));

        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetApplicationById(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new GetApplicationByIdQuery(id));
        if (result.Succeeded)
        {
            return Results.Ok(result);
        }
        if (!string.IsNullOrWhiteSpace(result.Message) &&
            result.Message.Contains("403 Forbidden", StringComparison.OrdinalIgnoreCase))
        {
            return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
        }
        return Results.NotFound(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetApplicantServiceFormSubmissionEndpoint(
        Guid id,
        Guid applicantId,
        [FromQuery] Guid? variantId,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetApplicantServiceFormSubmissionQuery(id, applicantId, variantId));
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> UpdateApplicationDraft(Guid id, UpdateApplicationCommand command, IMediator mediator)
    {
        var result = await mediator.Send(command with { Id = id });
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> UpdateApplicationStatus(Guid id, UpdateApplicationStatusCommand command, IValidator<UpdateApplicationStatusCommand> validator, IMediator mediator)
    {
        var fullCommand = command with { Id = id };
        var validationResult = await validator.ValidateAsync(fullCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(fullCommand);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> DeleteDraftApplication(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new DeleteDraftApplicationCommand(id));
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403"))
            {
                return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> BatchDeleteDraftApplications(
        BatchDeleteDraftApplicationsRequest request,
        IValidator<BatchDeleteDraftApplicationsCommand> validator,
        IMediator mediator)
    {
        var command = new BatchDeleteDraftApplicationsCommand(request.Ids);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> FinalizeApplicationSubmission(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new FinalizeApplicationSubmissionCommand(id));
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> UploadApplicantRequirement(
        Guid id,
        Guid applicantId,
        UploadApplicantRequirementCommand command,
        IValidator<UploadApplicantRequirementCommand> validator,
        IMediator mediator)
    {
        var fullCommand = command with { ApplicationId = id, ApplicantId = applicantId };
        var validationResult = await validator.ValidateAsync(fullCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(fullCommand);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    public static async Task<IResult> DeleteApplicantRequirementEndpoint(
        Guid id,
        Guid applicantId,
        Guid submittedRequirementId,
        IValidator<DeleteApplicantRequirementCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteApplicantRequirementCommand(id, applicantId, submittedRequirementId);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetApplicantRequirementsEndpoint(Guid id, Guid applicantId, IMediator mediator)
    {
        var result = await mediator.Send(new GetApplicantRequirementsQuery(id, applicantId));
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> UpdateApplicationApplicant(Guid id, Guid applicantId, UpdateApplicationApplicantCommand command, IMediator mediator)
    {
        var result = await mediator.Send(command with { ApplicationId = id, ApplicantId = applicantId });
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> RemoveApplicationApplicant(Guid id, Guid applicantId, IMediator mediator)
    {
        var result = await mediator.Send(new RemoveApplicantFromApplicationCommand { ApplicationId = id, ApplicantId = applicantId });
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> AddApplicationApplicant(Guid id, AddApplicantToApplicationCommand command, IMediator mediator)
    {
        var result = await mediator.Send(command with { ApplicationId = id });
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> SubmitTenantApplication(Guid id, SubmitApplicationCommand command, IMediator mediator)
    {
        var updatedCommand = command with { TenantId = id };
        var result = await mediator.Send(updatedCommand);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> UpdateTenantApplicationStatus(Guid id, Guid appId, UpdateApplicationStatusCommand command, IValidator<UpdateApplicationStatusCommand> validator, IMediator mediator)
    {
        var fullCommand = command with { TenantId = id, Id = appId };
        var validationResult = await validator.ValidateAsync(fullCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(fullCommand);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> UploadTenantApplicationRequirement(
        Guid id,
        Guid appId,
        UploadApplicantRequirementCommand command,
        IValidator<UploadApplicantRequirementCommand> validator,
        IMediator mediator)
    {
        // TenantId is resolved securely from auth context inside the handler (ITenantContextService).
        // ApplicationId is injected from the route param {appId}.
        var updatedCommand = command with { ApplicationId = appId };
        var validationResult = await validator.ValidateAsync(updatedCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(updatedCommand);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.ImportCsvApplications)]
    public static async Task<IResult> GetServiceCsvTemplate(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new GetServiceCsvTemplateQuery(id));
        if (!result.Succeeded || result.Data == null)
        {
            return Results.BadRequest(result);
        }
        byte[] bytes = Encoding.UTF8.GetBytes(result.Data.CsvContent);
        return Results.File(bytes, "text/csv", result.Data.FileName);
    }

    [HasPermission(Permissions.ViewOwnApplications)]
    public static async Task<IResult> GetApplicationsByApplicant(Guid applicantId, IMediator mediator)
    {
        var result = await mediator.Send(new GetApplicationsByApplicantQuery(applicantId));
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> TogglePinApplicationEndpoint(
        Guid id,
        [FromBody] TogglePinRequest? request,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new TogglePinApplicationCommand(id, request?.IsPinned);
        var result = await mediator.Send(command, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> ToggleArchiveApplicationEndpoint(
        Guid id,
        [FromBody] ToggleArchiveRequest? request,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ToggleArchiveApplicationCommand(id, request?.IsArchived);
        var result = await mediator.Send(command, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.EvaluateApplication)]
    public static async Task<IResult> EvaluateApplicationEndpoint(
        Guid id,
        [FromBody] EvaluateApplicationRequest? request,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new UpdateApplicationStatusCommand
        {
            Id = id,
            Status = ApplicationStatus.Evaluating.ToString(),
            Action = "Evaluation Started",
            Remarks = request?.Remarks ?? "Started evaluation process."
        };
        var result = await mediator.Send(command, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> AdminUpdateApplicationEndpoint(
        Guid id,
        [FromBody] AdminUpdateApplicationCommand command,
        IValidator<AdminUpdateApplicationCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var effectiveCommand = command with { Id = id };
        var validationResult = await validator.ValidateAsync(effectiveCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(effectiveCommand, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> AdminUpdateApplicantProfileEndpoint(
        Guid id,
        Guid applicantId,
        [FromBody] AdminUpdateApplicantProfileCommand command,
        IValidator<AdminUpdateApplicantProfileCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var effectiveCommand = command with { ApplicationId = id, ApplicantId = applicantId };
        var validationResult = await validator.ValidateAsync(effectiveCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(effectiveCommand, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> AdminUpdateFormValuesEndpoint(
        Guid id,
        Guid applicantId,
        [FromBody] AdminUpdateFormValuesCommand command,
        IValidator<AdminUpdateFormValuesCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var effectiveCommand = command with { ApplicationId = id, ApplicantId = applicantId };
        var validationResult = await validator.ValidateAsync(effectiveCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(effectiveCommand, cancellationToken);
        if (!result.Succeeded) return Results.BadRequest(result);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> CreateFormSubmissionEndpoint(
        Guid id,
        [FromBody] CreateFormSubmissionCommand command,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(command with { ApplicationId = id }, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateApplication)]
    public static async Task<IResult> UpdateFormSubmissionValuesEndpoint(
        Guid id,
        Guid submissionId,
        [FromBody] UpdateFormSubmissionValuesCommand command,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(command with { ApplicationId = id, SubmissionId = submissionId }, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.IssueApplication)]
    public static async Task<IResult> IssueApplicationEndpoint(
        Guid id,
        [FromBody] IssueApplicationCommand command,
        IValidator<IssueApplicationCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var finalCommand = command with { ApplicationId = id };
        var validationResult = await validator.ValidateAsync(finalCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(finalCommand, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    public static async Task<IResult> SaveIssuanceDraftEndpoint(
        Guid id,
        [FromBody] SaveIssuanceDraftCommand command,
        IValidator<SaveIssuanceDraftCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var finalCommand = command with { ApplicationId = id };
        var validationResult = await validator.ValidateAsync(finalCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(finalCommand, cancellationToken);
        if (!result.Succeeded && result.Message != null && result.Message.StartsWith("403"))
        {
            return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
        }
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    public static async Task<IResult> UpdateApplicationServiceNotesEndpoint(
        Guid id,
        [FromBody] UpdateApplicationServiceNotesRequest request,
        IValidator<EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes.UpdateApplicationServiceNotesCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes.UpdateApplicationServiceNotesCommand(
            ApplicationId: id,
            ServiceNotes: request?.ServiceNotes ?? string.Empty,
            ServiceNoteId: request?.ServiceNoteId,
            IssuedDocumentDetailId: request?.IssuedDocumentDetailId,
            IsAmendment: request?.IsAmendment ?? false,
            AmendmentReason: request?.AmendmentReason,
            StaffName: request?.StaffName,
            StaffRole: request?.StaffRole);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return Results.Ok(result);
    }

    public static async Task<IResult> TransitionIssuanceApprovalEndpoint(
        Guid id,
        [FromBody] TransitionIssuanceApprovalCommand command,
        IValidator<TransitionIssuanceApprovalCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var finalCommand = command with { ApplicationId = id };
        var validationResult = await validator.ValidateAsync(finalCommand, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(finalCommand, cancellationToken);
        if (!result.Succeeded && result.Message != null && result.Message.StartsWith("403"))
        {
            return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
        }
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.IssueApplication)]
    public static async Task<IResult> GetNextDocumentNumbersEndpoint(
        Guid id,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var query = new GenerateNextDocumentNumberQuery { ApplicationId = id };
        var result = await mediator.Send(query, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> SubmitPaymentEndpoint(
        Guid id,
        [FromBody] SubmitPaymentRequest request,
        IValidator<SubmitPaymentCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new SubmitPaymentCommand(
            id,
            request.OrderOfPaymentId,
            request.PaymentMethod,
            request.ReferenceNumber,
            request.PayorName,
            request.AmountPaid,
            request.Remarks,
            request.ProofOfPaymentFileId,
            request.CheckNumber,
            request.CheckBank,
            request.CheckDate);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.ApproveSoa)]
    public static async Task<IResult> ApproveAccountantEndpoint(
        Guid id,
        [FromBody] EDGE.Api.Endpoints.Soas.DTOs.ApproveSoaRequest? request,
        FluentValidation.IValidator<ApproveSoaCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ApproveSoaCommand(
            ApplicationId: id,
            Remarks: request?.Remarks,
            OpNumber: request?.OpNumber);
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> ConvertAssessmentToRealEndpoint(
        Guid id,
        [FromBody] ConvertAssessmentRequest? request,
        FluentValidation.IValidator<ConvertAssessmentToRealApplicationCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ConvertAssessmentToRealApplicationCommand
        {
            ApplicationId = id,
            Remarks = request?.Remarks
        };

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SubmitApplication)]
    public static async Task<IResult> ReprocessAssessmentEndpoint(
        Guid id,
        [FromBody] ReprocessAssessmentRequest? request,
        FluentValidation.IValidator<ReprocessAssessmentCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ReprocessAssessmentCommand
        {
            ApplicationId = id,
            Remarks = request?.Remarks
        };

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    public static async Task<IResult> PrintIssuedDocumentEndpoint(
        Guid id,
        [FromQuery] string? formNumber,
        [FromQuery] string? licenseNumber,
        [FromQuery] string? issueDate,
        [FromQuery] string? expiryDate,
        [FromQuery] string? documentType,
        [FromQuery] string? applicantId,
        IApplicationFullRepository repository,
        IFormPrintingService printingService,
        IFeedbackRepository feedbackRepository,
        IRegionalConfigurationService regionalConfigurationService,
        ITenantContextService tenantContextService,
        ITenantDataVisibilityService tenantDataVisibilityService,
        HttpContext httpContext,
        [FromQuery] bool? download = null,
        [FromQuery] string? stationClass = null,
        [FromQuery] string? frequencyBand = null,
        [FromQuery] string? callSign = null,
        [FromQuery] string? remarks = null,
        [FromQuery] string? serviceNotes = null,
        CancellationToken cancellationToken = default)
    {
        Guid? parsedApplicantId = null;
        if (!string.IsNullOrWhiteSpace(applicantId) &&
            Guid.TryParse(applicantId.Trim(), out var parsedGuid) &&
            parsedGuid != Guid.Empty)
        {
            parsedApplicantId = parsedGuid;
        }

        var app = await repository.GetByIdWithDetailsAsync(id, true, cancellationToken);
        if (app == null)
        {
            return Results.NotFound(new { message = $"Application with ID '{id}' was not found." });
        }

        if (app.TenantId != Guid.Empty &&
            !await tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(app.TenantId, cancellationToken))
        {
            return Results.Json(
                new
                {
                    code = "TENANT_DATA_PRIVACY_RESTRICTED",
                    message = "This regional office has restricted System Admin access to its operational and issued documents."
                },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (!BillingAccessGuard.IsCallerAuthenticated(httpContext))
        {
            return Results.Unauthorized();
        }

        var isInternalStaff = await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken)
            || (app.TenantId != Guid.Empty
                && await tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken));

        if (!isInternalStaff && app.TenantId == Guid.Empty)
        {
            var userAuthService = httpContext.RequestServices?.GetService<IUserAuthorizationService>();
            if (userAuthService != null)
            {
                isInternalStaff = await userAuthService.HasAnyPermissionAsync(new[]
                {
                    Permissions.IssueApplication,
                    Permissions.EvaluateApplication,
                    Permissions.ReadApplication,
                    Permissions.ViewAllApplications
                }, cancellationToken);
            }
        }

        if (!isInternalStaff)
        {
            var isOwner = await BillingAccessGuard.IsApplicationOwnerAsync(httpContext, app, cancellationToken);
            if (!isOwner)
            {
                return Results.Forbid();
            }
        }

        var orderedAppApplicants = (app.ApplicationApplicants ?? Enumerable.Empty<ApplicationApplicant>())
            .OrderBy(aa => aa.SequenceOrder)
            .ToList();

        var existingIssuedDocs = (app.IssuedDocumentDetails ?? Enumerable.Empty<IssuedDocumentDetail>()).ToList();
        var primaryIssuedDoc = await repository.GetIssuedDocumentByApplicationIdAsync(id, cancellationToken);
        if (primaryIssuedDoc != null && existingIssuedDocs.All(d => d.Id != primaryIssuedDoc.Id))
        {
            existingIssuedDocs.Add(primaryIssuedDoc);
        }

        bool requireFeedbackBeforeRelease = false;
        bool hasSubmittedFeedback = false;

        if (!isInternalStaff && app.TenantId != Guid.Empty)
        {
            var regionalConfig = await regionalConfigurationService.GetConfigurationAsync(app.TenantId, cancellationToken);
            requireFeedbackBeforeRelease = regionalConfig.RequireFeedbackBeforeRelease;

            if (requireFeedbackBeforeRelease)
            {
                var submittedFeedback =
                    await feedbackRepository.GetByApplicationIdAsync(app.Id, "PreRelease", cancellationToken)
                    ?? await feedbackRepository.GetByApplicationIdAsync(app.Id, null, cancellationToken);
                hasSubmittedFeedback = submittedFeedback != null;
            }
        }

        var hasReleasedIssuedDocs = existingIssuedDocs.Any(d => d.ApprovalStage == IssuanceApprovalStage.Released);
        var gateResult = EDGE.Application.Applications.Helpers.IssuedDocumentReleaseGateHelper.EvaluateAccess(
            app.Status,
            isInternalStaff ? existingIssuedDocs.Count > 0 : hasReleasedIssuedDocs,
            isInternalStaff,
            requireFeedbackBeforeRelease,
            hasSubmittedFeedback);

        if (gateResult.Decision == EDGE.Application.Applications.Helpers.IssuedDocumentReleaseDecision.DocumentNotYetIssuedForClient)
        {
            return Results.Json(
                new
                {
                    code = gateResult.ErrorCode,
                    message = gateResult.ErrorMessage
                },
                statusCode: StatusCodes.Status409Conflict);
        }

        if (gateResult.Decision == EDGE.Application.Applications.Helpers.IssuedDocumentReleaseDecision.FeedbackRequired)
        {
            return Results.Json(
                new
                {
                    code = gateResult.ErrorCode,
                    message = gateResult.ErrorMessage
                },
                statusCode: StatusCodes.Status428PreconditionRequired);
        }

        if (gateResult.Decision == EDGE.Application.Applications.Helpers.IssuedDocumentReleaseDecision.NotFoundUnissued)
        {
            return Results.NotFound(new { message = $"No issued document found for Application '{id}'. The application has not been issued yet." });
        }

        var paidOp = (app.OrdersOfPayment ?? Enumerable.Empty<OrderOfPayment>()).FirstOrDefault(o => o.Status == OpStatus.Paid);
        var defaultService = orderedAppApplicants.FirstOrDefault()?.Applicant?.Service;
        var defaultDocType = EDGE.Application.Applications.Helpers.IssuedDocumentTypeHelper.Normalize(
            null,
            defaultService?.Name,
            defaultService?.ServiceCategory?.Name ?? defaultService?.Group);

        IssuedDocumentDetail BuildDocForApplicant(ApplicationApplicant? aa, int idx, int totalCount)
        {
            var targetAppId = aa?.ApplicantId;
            var matchedDoc = (targetAppId.HasValue
                ? existingIssuedDocs.FirstOrDefault(d => d.ApplicantId == targetAppId.Value)
                : null) ?? (idx < existingIssuedDocs.Count ? existingIssuedDocs[idx] : existingIssuedDocs.FirstOrDefault());

            var baseForm = !string.IsNullOrWhiteSpace(formNumber)
                ? formNumber.Trim()
                : (matchedDoc?.FormNumber ?? app.ApplicationNumber ?? app.ReferenceNumber ?? id.ToString());
            var baseLic = !string.IsNullOrWhiteSpace(licenseNumber)
                ? licenseNumber.Trim()
                : (matchedDoc?.LicenseNumber ?? app.ApplicationNumber ?? app.ReferenceNumber);

            var resolvedForm = totalCount > 1 && !string.IsNullOrWhiteSpace(formNumber)
                ? $"{baseForm}-{idx + 1:D2}"
                : baseForm;
            var resolvedLic = totalCount > 1 && !string.IsNullOrWhiteSpace(licenseNumber) && !string.IsNullOrWhiteSpace(baseLic)
                ? $"{baseLic}-{idx + 1:D2}"
                : baseLic;

            var matchedSoa = targetAppId.HasValue
                ? app.StatementsOfAccount?.FirstOrDefault(s => !s.IsDeleted && s.ApplicantId == targetAppId.Value)
                : null;
            var matchedApplicantOp = matchedSoa != null
                ? app.OrdersOfPayment?.FirstOrDefault(o => o.StatementOfAccountId == matchedSoa.Id && o.Status == OpStatus.Paid)
                : null;

            var applicantService = aa?.Applicant?.Service ?? defaultService;
            var applicantVariant = aa?.Applicant?.ServiceVariant;
            var issuanceProfile = EDGE.Application.Applications.Helpers.IssuedDocumentTypeHelper.ResolveProfile(
                applicantService?.Code,
                applicantService?.Name,
                applicantService?.ServiceCategory?.Name ?? applicantService?.Group,
                applicantVariant?.Description ?? applicantVariant?.Type.ToString());

            var normalizedDocType = applicantService != null
                ? issuanceProfile.CanonicalDocumentType
                : EDGE.Application.Applications.Helpers.IssuedDocumentTypeHelper.Normalize(
                    !string.IsNullOrWhiteSpace(documentType) ? documentType : matchedDoc?.DocumentType,
                    applicantService?.Name,
                    applicantService?.ServiceCategory?.Name ?? applicantService?.Group);

            var doc = new IssuedDocumentDetail
            {
                Id = matchedDoc?.Id ?? Guid.NewGuid(),
                ApplicationId = app.Id,
                ApplicantId = targetAppId,
                Applicant = aa?.Applicant,
                DocumentType = normalizedDocType,
                FormNumber = resolvedForm,
                LicenseNumber = issuanceProfile.RequiresSecondaryNumber ? resolvedLic : null,
                CallSign = issuanceProfile.SupportsCallSign
                    ? (!string.IsNullOrWhiteSpace(callSign) ? callSign.Trim().ToUpperInvariant() : matchedDoc?.CallSign)
                    : null,
                StationClass = issuanceProfile.SupportsStationClass
                    ? (!string.IsNullOrWhiteSpace(stationClass) ? stationClass.Trim() : matchedDoc?.StationClass)
                    : null,
                FrequencyBand = issuanceProfile.SupportsFrequencyBand
                    ? (!string.IsNullOrWhiteSpace(frequencyBand) ? frequencyBand.Trim() : matchedDoc?.FrequencyBand)
                    : null,
                IssueDate = matchedDoc?.IssueDate ?? DateTime.UtcNow,
                ExpiryDate = issuanceProfile.RequiresExpiryDate
                    ? (matchedDoc?.ExpiryDate ?? DateTime.UtcNow.AddYears(issuanceProfile.DefaultValidityYears ?? 3))
                    : null,
                OfficialReceiptNumber = matchedApplicantOp?.OfficialReceiptNumber ?? matchedDoc?.OfficialReceiptNumber ?? paidOp?.OfficialReceiptNumber ?? "OR-RECORDED",
                IssuedByStaffName = matchedDoc?.IssuedByStaffName ?? "Authorized Licensing Officer",
                OriginalEvaluatorName = matchedDoc?.OriginalEvaluatorName,
                QrVerificationCode = matchedDoc?.QrVerificationCode ?? $"NTC-VERIFY-{(matchedDoc?.Id ?? targetAppId ?? app.Id).ToString("N")[..12].ToUpperInvariant()}",
                ServiceNoteId = matchedDoc?.ServiceNoteId ?? app.ServiceNoteId,
                ServiceNotes = !string.IsNullOrWhiteSpace(serviceNotes) ? serviceNotes.Trim() : (matchedDoc?.ServiceNotes ?? app.ServiceNotes),
                Remarks = !string.IsNullOrWhiteSpace(remarks) ? remarks.Trim() : matchedDoc?.Remarks
            };

            if (!string.IsNullOrWhiteSpace(issueDate) && DateTime.TryParse(issueDate, out var parsedIssue))
            {
                doc.IssueDate = parsedIssue;
            }
            if (issuanceProfile.RequiresExpiryDate && !string.IsNullOrWhiteSpace(expiryDate) && DateTime.TryParse(expiryDate, out var parsedExpiry))
            {
                doc.ExpiryDate = parsedExpiry;
            }

            return doc;
        }

        // Resolve Regional Signatories (Regional Director, Chief EOD, Collecting Officer & e-signatures)
        EDGE.Application.Applications.Dtos.RegionalSignatoriesDto? regionalSignatories = null;
        try
        {
            regionalSignatories = await repository.GetRegionalSignatoriesAsync(app.TenantId, app.RegionId, cancellationToken);
        }
        catch
        {
            // Keep printing issued document even if optional regional signatory lookup fails
        }

        ReportSignatoriesDto? configuredSignatories = null;
        try
        {
            var regionalConfigService = httpContext?.RequestServices?.GetService<IRegionalConfigurationService>();
            if (regionalConfigService != null && app.TenantId != Guid.Empty)
            {
                var regionalConfig = await regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
                configuredSignatories = regionalConfig?.ReportSignatories;
            }
        }
        catch
        {
            // Keep printing issued document even if optional regional configuration lookup fails
        }

        async Task PopulateApplicantPhotoBytesAsync(IssuedDocumentModel model)
        {
            if (model.ApplicantPhotoBytes != null && model.ApplicantPhotoBytes.Length > 0) return;
            if (!model.ApplicantPhotoStoredFileId.HasValue || model.ApplicantPhotoStoredFileId.Value == Guid.Empty) return;

            var mediator = httpContext?.RequestServices?.GetService<IMediator>();
            if (mediator == null) return;

            try
            {
                var fileRes = await mediator.Send(
                    new GetFileDownloadQuery(model.ApplicantPhotoStoredFileId.Value, Guid.Empty),
                    cancellationToken);

                if (fileRes.Succeeded && fileRes.Data?.FileStream != null)
                {
                    using var stream = fileRes.Data.FileStream;
                    using var ms = new MemoryStream();
                    await stream.CopyToAsync(ms, cancellationToken);
                    var bytes = ms.ToArray();
                    if (bytes.Length > 0)
                    {
                        model.ApplicantPhotoBytes = bytes;
                    }
                }
            }
            catch
            {
                // Graceful fallback if stored file cannot be retrieved
            }
        }

        string? resolvedDefaultServiceNotes = null;
        try
        {
            var serviceNoteRepository = httpContext?.RequestServices?.GetService<IServiceNoteRepository>();
            var primaryAppService = orderedAppApplicants
                .Select(aa => aa.Applicant?.Service)
                .FirstOrDefault(s => s != null);
            var primaryAppVariant = orderedAppApplicants
                .Select(aa => aa.Applicant?.ServiceVariant)
                .FirstOrDefault(v => v != null);
            if (serviceNoteRepository != null && primaryAppService != null)
            {
                var candidates = await serviceNoteRepository.GetByServiceAsync(
                    primaryAppService.Id,
                    primaryAppVariant?.Id,
                    app.TenantId,
                    cancellationToken);
                var defaultSn = EDGE.Application.ServiceNotes.ServiceNoteDefaultResolver.ResolveDefault(
                    candidates,
                    primaryAppService.Id,
                    primaryAppVariant?.Id,
                    app.TenantId);
                resolvedDefaultServiceNotes = defaultSn?.Notes;
            }
        }
        catch
        {
            // Keep printing issued document even if optional default service note lookup fails
        }

        if (parsedApplicantId.HasValue)
        {
            var matchedIdx = orderedAppApplicants.FindIndex(aa => aa.ApplicantId == parsedApplicantId.Value);
            var matchedAa = matchedIdx >= 0 ? orderedAppApplicants[matchedIdx] : orderedAppApplicants.FirstOrDefault();
            var singleDoc = BuildDocForApplicant(matchedAa, matchedIdx >= 0 ? matchedIdx : 0, 1);
            var singleModel = IssuedDocumentPrintMapper.MapToPrintModel(singleDoc, app, regionalSignatories, configuredSignatories, resolvedDefaultServiceNotes);
            await PopulateApplicantPhotoBytesAsync(singleModel);
            var singlePdfBytes = printingService.PrintIssuedDocument(singleModel);
            var singleSafeDocName = SanitizePdfFileName($"{singleModel.DocumentType}_{singleModel.LicenseNumber ?? singleModel.FormNumber ?? id.ToString()}.pdf");

            if (download == true)
            {
                return Results.File(singlePdfBytes, "application/pdf", singleSafeDocName);
            }

            httpContext.Response.Headers.ContentDisposition = $"inline; filename=\"{singleSafeDocName}\"";
            return Results.File(singlePdfBytes, "application/pdf", enableRangeProcessing: true);
        }

        if (orderedAppApplicants.Count > 1)
        {
            var models = orderedAppApplicants
                .Select((aa, idx) => IssuedDocumentPrintMapper.MapToPrintModel(BuildDocForApplicant(aa, idx, orderedAppApplicants.Count), app, regionalSignatories, configuredSignatories, resolvedDefaultServiceNotes))
                .ToList();
            foreach (var m in models)
            {
                await PopulateApplicantPhotoBytesAsync(m);
            }
            var bulkPdfBytes = printingService.PrintIssuedDocuments(models);
            var firstModel = models[0];
            var bulkSafeDocName = SanitizePdfFileName($"{firstModel.DocumentType}_{firstModel.LicenseNumber ?? firstModel.FormNumber ?? id.ToString()}_Bulk.pdf");

            if (download == true)
            {
                return Results.File(bulkPdfBytes, "application/pdf", bulkSafeDocName);
            }

            httpContext.Response.Headers.ContentDisposition = $"inline; filename=\"{bulkSafeDocName}\"";
            return Results.File(bulkPdfBytes, "application/pdf", enableRangeProcessing: true);
        }

        var issuedDoc = BuildDocForApplicant(orderedAppApplicants.FirstOrDefault(), 0, 1);
        var printModel = IssuedDocumentPrintMapper.MapToPrintModel(issuedDoc, app, regionalSignatories, configuredSignatories, resolvedDefaultServiceNotes);
        await PopulateApplicantPhotoBytesAsync(printModel);
        var pdfBytes = printingService.PrintIssuedDocument(printModel);
        var safeDocName = SanitizePdfFileName($"{printModel.DocumentType}_{printModel.LicenseNumber ?? printModel.FormNumber ?? id.ToString()}.pdf");

        if (download == true)
        {
            return Results.File(pdfBytes, "application/pdf", safeDocName);
        }

        httpContext.Response.Headers.ContentDisposition = $"inline; filename=\"{safeDocName}\"";
        return Results.File(pdfBytes, "application/pdf", enableRangeProcessing: true);
    }

    public static async Task<IResult> PrintApplicationFormEndpoint(
        Guid id,
        [FromQuery] Guid? applicantId,
        IApplicationFullRepository repository,
        IFormPrintingService printingService,
        HttpContext httpContext,
        ICurrentUserService currentUserService,
        IUserAuthorizationService userAuthorizationService,
        ITenantContextService tenantContextService,
        IUserRepository userRepository,
        IOfficialReceiptRepository? receiptRepository = null,
        [FromQuery] bool? download = null,
        [FromQuery] string? formCode = null,
        CancellationToken cancellationToken = default)
    {
        var authUserId = currentUserService.UserId;
        if (string.IsNullOrWhiteSpace(authUserId))
        {
            return Results.Unauthorized();
        }

        var app = await repository.GetByIdWithDetailsAsync(id, true, cancellationToken);
        if (app == null)
        {
            return Results.NotFound(new { message = $"Application with ID '{id}' was not found." });
        }

        if (app.TenantId != Guid.Empty)
        {
            var visibilityService = httpContext.RequestServices.GetService<ITenantDataVisibilityService>();
            if (visibilityService != null &&
                !await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(app.TenantId, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_DATA_PRIVACY_RESTRICTED",
                        message = "This regional office has restricted System Admin access to its operational application forms."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        var currentUser = await userRepository.ResolveCurrentUserAsync(currentUserService, cancellationToken);
        var isSuperAdmin = currentUser?.IsSuperAdmin == true ||
                           currentUserService.IsSuperAdminClaim ||
                           await tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);

        var isOwner = (currentUser != null && app.UserId == currentUser.Id) ||
                      (Guid.TryParse(authUserId, out var parsedGuid) && app.UserId == parsedGuid) ||
                      (app.User != null && !string.IsNullOrEmpty(app.User.AuthUserId) && string.Equals(app.User.AuthUserId, authUserId, StringComparison.OrdinalIgnoreCase)) ||
                      (currentUser != null && app.User != null && !string.IsNullOrEmpty(currentUser.Email) && string.Equals(currentUser.Email, app.User.Email, StringComparison.OrdinalIgnoreCase));

        var hasStaffPermission = await userAuthorizationService.HasAnyPermissionAsync(new[]
        {
            Permissions.ReadApplication,
            Permissions.ViewAllApplications,
            Permissions.EvaluateApplication,
            Permissions.IssueApplication
        }, cancellationToken);

        if (!isSuperAdmin && !isOwner)
        {
            if (!hasStaffPermission)
            {
                return Results.Forbid();
            }

            // If accessing as staff, validate tenant isolation
            if (app.TenantId != Guid.Empty)
            {
                var isTenantMember = await tenantContextService.IsUserActiveMemberAsync(app.TenantId, cancellationToken);
                if (!isTenantMember)
                {
                    return Results.Problem(
                        title: "Cross-Tenant Access Denied",
                        detail: $"Access denied: You are not authorized to view applications belonging to tenant '{app.TenantId}'.",
                        statusCode: StatusCodes.Status403Forbidden);
                }
            }
        }

        var matchingReceipts = new List<EDGE.Domain.Entities.OfficialReceipt>();
        if (receiptRepository != null)
        {
            try
            {
                var seenReceiptIds = new HashSet<Guid>();

                // Fast indexed per-application query (covers direct ApplicationId AND linked OrderOfPayment.ApplicationId)
                var appReceipts = await receiptRepository.GetByApplicationIdAsync(app.Id, cancellationToken);
                if (appReceipts != null)
                {
                    foreach (var r in appReceipts)
                    {
                        if (r != null && seenReceiptIds.Add(r.Id))
                        {
                            matchingReceipts.Add(r);
                        }
                    }
                }

                // Fallback per-OP lookup (supports mocked repositories or legacy rows)
                if (matchingReceipts.Count == 0)
                {
                    var activeOpIds = (app.OrdersOfPayment ?? Enumerable.Empty<EDGE.Domain.Entities.OrderOfPayment>())
                        .Where(o => !o.IsDeleted && o.Id != Guid.Empty)
                        .Select(o => o.Id)
                        .Distinct()
                        .ToList();

                    foreach (var opId in activeOpIds)
                    {
                        var opReceipts = await receiptRepository.GetByOrderOfPaymentIdAsync(opId, cancellationToken);
                        if (opReceipts != null)
                        {
                            foreach (var r in opReceipts)
                            {
                                if (r != null && seenReceiptIds.Add(r.Id))
                                {
                                    matchingReceipts.Add(r);
                                }
                            }
                        }
                    }
                }
            }
            catch
            {
                // Keep printing the official application form even if optional OR enrichment fails
            }
        }

        // Resolve regional & configured officer signatories, cashier/proctor e-signatures, and submitted 1x1 photo
        EDGE.Application.Applications.Dtos.RegionalSignatoriesDto? regionalSignatories = null;
        try
        {
            regionalSignatories = await repository.GetRegionalSignatoriesAsync(app.TenantId, app.RegionId, cancellationToken);
        }
        catch
        {
            // Keep printing even if optional regional signatory lookup fails
        }

        ReportSignatoriesDto? configuredSignatories = null;
        try
        {
            var configService = httpContext.RequestServices?.GetService<IRegionalConfigurationService>();
            if (configService != null && app.TenantId != Guid.Empty)
            {
                var regionalConfig = await configService.GetConfigurationAsync(app.TenantId, cancellationToken);
                configuredSignatories = regionalConfig?.ReportSignatories;
            }
        }
        catch
        {
            // Keep printing even if optional tenant signatory config lookup fails
        }

        var mediator = httpContext.RequestServices?.GetService<IMediator>();
        ApplicationFormPrintContext printContext;
        try
        {
            printContext = await ApplicationFormMediaResolver.BuildPrintContextAsync(
                app,
                applicantId,
                matchingReceipts,
                regionalSignatories,
                configuredSignatories,
                userRepository,
                mediator,
                cancellationToken);
        }
        catch
        {
            printContext = new ApplicationFormPrintContext
            {
                OfficialReceipts = matchingReceipts,
                RegionalSignatories = regionalSignatories,
                ConfiguredSignatories = configuredSignatories
            };
        }

        var (pdfBytes, rawFileName, resolvedFormCode) = ApplicationFormPrintMapper.PrintApplicationForm(app, printingService, applicantId, printContext, formCode);
        var safeFileName = SanitizePdfFileName(rawFileName);

        httpContext.Response.Headers["X-Edge-Form-Code"] = resolvedFormCode;

        if (download == true)
        {
            return Results.File(pdfBytes, "application/pdf", safeFileName);
        }

        httpContext.Response.Headers.ContentDisposition = EDGE.Application.Common.Helpers.HttpFileNameHelper.BuildInlineContentDisposition(rawFileName, "Document.pdf");
        return Results.File(pdfBytes, "application/pdf", enableRangeProcessing: true);
    }

    private static async Task<IResult> CreateModificationDraftEndpoint(
        Guid id,
        CreateModificationDraftRequest? request,
        IMediator mediator,
        IValidator<CreateModificationDraftCommand> validator,
        CancellationToken cancellationToken)
    {
        var command = new CreateModificationDraftCommand(id, request?.ApplicantIds);
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command, cancellationToken);
            if (!result.Succeeded)
            {
                return Results.BadRequest(result);
            }
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
    }

    private sealed record RenewApplicationRequest(string? Remarks = null);

    private static async Task<IResult> RenewApplicationEndpoint(
        Guid id,
        RenewApplicationRequest? request,
        IMediator mediator,
        IValidator<RenewApplicationCommand> validator,
        CancellationToken cancellationToken)
    {
        var command = new RenewApplicationCommand(id, request?.Remarks);
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command, cancellationToken);
            if (!result.Succeeded)
            {
                return Results.BadRequest(result);
            }
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
    }

    private static async Task<IResult> GetLegacyImportTemplateSchemaEndpoint(
        [FromQuery] Guid serviceId,
        [FromQuery] Guid? serviceVariantId,
        [FromQuery] Guid? tenantId,
        IUserAuthorizationService authService,
        ICurrentUserService currentUserService,
        IValidator<GetLegacyImportTemplateSchemaQuery> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var canAccess = await LegacyImportAccessGuard.CanAccessAsync(currentUserService, authService, cancellationToken);
        if (!canAccess)
        {
            return Results.Forbid();
        }

        var resolvedTenantId = currentUserService.IsSuperAdminClaim && tenantId.HasValue && tenantId.Value != Guid.Empty
            ? tenantId.Value
            : (currentUserService.TenantId ?? Guid.Empty);

        var query = new GetLegacyImportTemplateSchemaQuery(resolvedTenantId, serviceId, serviceVariantId);
        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    private static async Task<IResult> ValidateLegacyImportEndpoint(
        ValidateLegacyImportRequest? request,
        IUserAuthorizationService authService,
        ICurrentUserService currentUserService,
        IValidator<ValidateLegacyImportCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var canAccess = await LegacyImportAccessGuard.CanAccessAsync(currentUserService, authService, cancellationToken);
        if (!canAccess)
        {
            return Results.Forbid();
        }

        var canOverrideTenant = currentUserService.IsSuperAdminClaim;
        var resolvedTenantId = canOverrideTenant && request?.TargetTenantId is Guid reqTenant && reqTenant != Guid.Empty
            ? reqTenant
            : (currentUserService.TenantId ?? Guid.Empty);

        var command = new ValidateLegacyImportCommand(
            TargetTenantId: resolvedTenantId,
            ServiceId: request?.ServiceId ?? Guid.Empty,
            ServiceVariantId: request?.ServiceVariantId,
            SourceSystem: request?.SourceSystem,
            Rows: request?.Rows ?? new List<LegacyImportRowInputDto>(),
            OrphanChildRows: request?.OrphanChildRows);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> CommitLegacyImportEndpoint(
        CommitLegacyImportRequest? request,
        IUserAuthorizationService authService,
        ICurrentUserService currentUserService,
        IValidator<CommitLegacyImportCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var canAccess = await LegacyImportAccessGuard.CanAccessAsync(currentUserService, authService, cancellationToken);
        if (!canAccess)
        {
            return Results.Forbid();
        }

        var canOverrideTenant = currentUserService.IsSuperAdminClaim;
        var resolvedTenantId = canOverrideTenant && request?.TargetTenantId is Guid reqTenant && reqTenant != Guid.Empty
            ? reqTenant
            : (currentUserService.TenantId ?? Guid.Empty);

        Guid? actorUserId = Guid.TryParse(currentUserService.UserId, out var parsedUid) ? parsedUid : null;
        var actorName = !string.IsNullOrWhiteSpace(currentUserService.FullName)
            ? currentUserService.FullName!
            : (!string.IsNullOrWhiteSpace(currentUserService.Email) ? currentUserService.Email! : "Regional Officer");

        var command = new CommitLegacyImportCommand(
            TargetTenantId: resolvedTenantId,
            ServiceId: request?.ServiceId ?? Guid.Empty,
            ServiceVariantId: request?.ServiceVariantId,
            SourceSystem: request?.SourceSystem ?? "Legacy External System",
            BatchCode: request?.BatchCode,
            SkipDuplicates: request?.SkipDuplicates ?? true,
            ImportedByName: actorName,
            ImportedByUserId: actorUserId,
            IpAddress: currentUserService.IpAddress,
            Rows: request?.Rows ?? new List<LegacyImportRowInputDto>());

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return Results.Ok(result);
    }

    private static async Task<IResult> GetLegacyImportBatchesEndpoint(
        [FromQuery] Guid? tenantId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        IUserAuthorizationService authService,
        ICurrentUserService currentUserService,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var canAccess = await LegacyImportAccessGuard.CanAccessAsync(currentUserService, authService, cancellationToken);
        if (!canAccess)
        {
            return Results.Forbid();
        }

        var resolvedTenantId = currentUserService.IsSuperAdminClaim && tenantId.HasValue && tenantId.Value != Guid.Empty
            ? tenantId.Value
            : (currentUserService.TenantId ?? Guid.Empty);

        if (resolvedTenantId == Guid.Empty)
        {
            return Results.BadRequest(ApiResponse<LegacyImportBatchesPageDto>.Fail("Active regional tenant is required."));
        }

        var result = await mediator.Send(
            new GetLegacyImportBatchesQuery(resolvedTenantId, page ?? 1, pageSize ?? 10),
            cancellationToken);
        return Results.Ok(result);
    }

    private static string SanitizePdfFileName(string rawName) =>
        EDGE.Application.Common.Helpers.HttpFileNameHelper.SanitizeAsciiPdfFileName(rawName, "Document.pdf");
}

public record ValidateLegacyImportRequest(
    Guid? TargetTenantId,
    Guid ServiceId,
    Guid? ServiceVariantId,
    string? SourceSystem,
    List<LegacyImportRowInputDto>? Rows,
    List<LegacyImportOrphanChildRowDto>? OrphanChildRows = null
);

public record CommitLegacyImportRequest(
    Guid? TargetTenantId,
    Guid ServiceId,
    Guid? ServiceVariantId,
    string? SourceSystem,
    string? BatchCode,
    bool? SkipDuplicates,
    List<LegacyImportRowInputDto>? Rows
);

public record CreateModificationDraftRequest(List<Guid>? ApplicantIds);

public record TogglePinRequest(bool? IsPinned);
public record ToggleArchiveRequest(bool? IsArchived);
public record EvaluateApplicationRequest(string? Remarks);
public record ConvertAssessmentRequest(string? Remarks);
public record ReprocessAssessmentRequest(string? Remarks);
public record SubmitPaymentRequest(
    Guid? OrderOfPaymentId,
    PaymentMethod PaymentMethod,
    string? ReferenceNumber,
    string? PayorName,
    decimal? AmountPaid,
    string? Remarks,
    Guid? ProofOfPaymentFileId,
    string? CheckNumber = null,
    string? CheckBank = null,
    DateTime? CheckDate = null
);
public record BatchDeleteDraftApplicationsRequest(List<Guid> Ids);
public record UpdateApplicationServiceNotesRequest(
    string ServiceNotes,
    Guid? ServiceNoteId = null,
    Guid? IssuedDocumentDetailId = null,
    bool IsAmendment = false,
    string? AmendmentReason = null,
    string? StaffName = null,
    string? StaffRole = null
);

