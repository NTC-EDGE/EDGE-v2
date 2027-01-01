using System;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.Forms.Commands.CreateForm;
using EDGE.Application.Forms.Commands.UpdateForm;
using EDGE.Application.Forms.Commands.DeleteForm;
using EDGE.Application.Forms.Commands.DuplicateForm;
using EDGE.Application.Forms.Commands.ActivateForm;
using EDGE.Application.Forms.Commands.ImportForms;
using EDGE.Application.Forms.Queries.ExportForms;
using EDGE.Application.Forms.Queries.GetForms;
using EDGE.Application.Forms.Queries.GetFormSummaries;
using EDGE.Application.Forms.Queries.GetFormFilterOptions;
using EDGE.Application.Forms.Queries.GetFormWorkspace;
using EDGE.Application.Forms.Queries.GetFormById;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Api.Endpoints;

public static class FormEndpoints
{
    public static RouteGroupBuilder MapFormEndpoints(this RouteGroupBuilder group)
    {
        var forms = group.MapGroup("forms")
            .RequireAuthorization()
            .WithTags("Forms");

        forms.MapPost("/", CreateForm)
            .WithName("CreateForm")
            .WithSummary("Create a form template")
            .WithDescription("Creates a new dynamic form template schema for a service.");

        forms.MapGet("/", GetForms)
            .WithName("GetForms")
            .WithSummary("Get all forms")
            .WithDescription("Retrieves paginated dynamic form templates with optional search and service filtering.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<FormDto>>(StatusCodes.Status200OK);

        forms.MapGet("/summaries", GetFormSummaries)
            .WithName("GetFormSummaries")
            .WithSummary("Get lightweight form summaries for Admin Form Builder list")
            .WithDescription("Retrieves paginated form summaries without heavy section/field JSON payloads.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<FormSummaryDto>>(StatusCodes.Status200OK);

        forms.MapGet("/filter-options", GetFormFilterOptions)
            .WithName("GetFormFilterOptions")
            .WithSummary("Get lightweight service categories and services for Form Builder filters")
            .WithDescription("Retrieves lightweight category and service options on demand without service contract payloads.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<FormFilterOptionsDto>>(StatusCodes.Status200OK);

        forms.MapGet("/field-keys", GetActiveFieldKeys)
            .WithName("GetActiveFieldKeys")
            .WithSummary("Get all active field keys for Form Builder uniqueness checks")
            .WithDescription("Retrieves active FieldId + FieldKey pairs across all forms so the Form Builder can prevent cross-form key conflicts before saving.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<List<FormFieldKeyEntryDto>>>(StatusCodes.Status200OK);

        forms.MapGet("/export", ExportForms)
            .WithName("ExportForms")
            .WithSummary("Export forms as a portable JSON package")
            .WithDescription("Exports form templates (all, by service, by form, or by service variant) using portable fieldKey and snake_case section keys for cross-environment promotion.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<FormExportPackageDto>>(StatusCodes.Status200OK);

        forms.MapPost("/import/preview", PreviewImportForms)
            .WithName("PreviewImportForms")
            .WithSummary("Preview / dry-run importing a form package")
            .WithDescription("Validates an exported form package and resolves destination services, variants, and field keys without modifying the database.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<FormImportPreviewResultDto>>(StatusCodes.Status200OK);

        forms.MapPost("/import", ImportForms)
            .WithName("ImportForms")
            .WithSummary("Import a form package into this environment")
            .WithDescription("Imports forms from a portable JSON package as safe Draft versions or updates active forms in place.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<FormImportCommitResultDto>>(StatusCodes.Status200OK);

        forms.MapGet("/{id:guid}/workspace", GetFormWorkspace)
            .WithName("GetFormWorkspace")
            .WithSummary("Get complete Form Builder workspace payload by ID")
            .WithDescription("Retrieves the full form schema, version summaries, linked services, and scoped service variants in one dedicated request.")
            .Produces<EDGE.Application.Common.Models.ApiResponse<FormWorkspaceDto>>(StatusCodes.Status200OK);

        forms.MapGet("/{id:guid}", GetFormById)
            .WithName("GetFormById")
            .WithSummary("Get a form template by ID")
            .WithDescription("Retrieves a dynamic form template schema by its identifier.");

        forms.MapPut("/{id:guid}", UpdateForm)
            .WithName("UpdateForm")
            .WithSummary("Update a form template")
            .WithDescription("Updates an existing dynamic form template schema.");

        forms.MapDelete("/{id:guid}", DeleteForm)
            .WithName("DeleteForm")
            .WithSummary("Delete a form template")
            .WithDescription("Deletes a dynamic form template.");

        forms.MapPost("/{id:guid}/duplicate", DuplicateForm)
            .WithName("DuplicateForm")
            .WithSummary("Duplicate a form template")
            .WithDescription("Duplicates an existing dynamic form template into a new schema.");

        forms.MapPost("/{id:guid}/activate", ActivateForm)
            .WithName("ActivateForm")
            .WithSummary("Set a form template as active")
            .WithDescription("Activates a specific form template version for its service and deactivates any other active versions.");

        return group;
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> CreateForm(
        CreateFormCommand command,
        IValidator<CreateFormCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Created($"/api/v2/forms/{result.FormId}", result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<FormDto>.Fail(ex.Message));
        }
    }

    [Authorize]
    public static async Task<IResult> GetForms(
        IMediator mediator,
        int pageNumber = 1,
        int pageSize = 50,
        string? searchTerm = null,
        Guid? serviceId = null,
        Guid? serviceVariantId = null,
        string? formKey = null,
        Guid? serviceCategoryId = null,
        bool? isActive = null)
    {
        var result = await mediator.Send(new GetFormsQuery(pageNumber, pageSize, searchTerm, serviceId, serviceVariantId, formKey, serviceCategoryId, isActive));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetFormSummaries(
        IMediator mediator,
        int pageNumber = 1,
        int pageSize = 50,
        string? searchTerm = null,
        Guid? serviceId = null,
        string? formKey = null,
        Guid? serviceCategoryId = null,
        bool? isActive = null)
    {
        var result = await mediator.Send(new GetFormSummariesQuery(pageNumber, pageSize, searchTerm, serviceId, formKey, serviceCategoryId, isActive));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetFormFilterOptions(IMediator mediator)
    {
        var result = await mediator.Send(new GetFormFilterOptionsQuery());
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetActiveFieldKeys(
        EDGE.Application.Common.Interfaces.IFormRepository formRepository,
        CancellationToken cancellationToken)
    {
        var keys = await formRepository.GetAllActiveFieldKeysAsync(cancellationToken);
        return Results.Ok(EDGE.Application.Common.Models.ApiResponse<List<FormFieldKeyEntryDto>>.Success(keys));
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> ExportForms(
        IMediator mediator,
        string scope = "form",
        Guid? formId = null,
        Guid? serviceId = null,
        Guid? serviceVariantId = null,
        bool includeCustomizedVariants = true)
    {
        var result = await mediator.Send(new ExportFormsQuery(
            scope,
            formId,
            serviceId,
            serviceVariantId,
            includeCustomizedVariants));
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> PreviewImportForms(
        PreviewImportFormsCommand command,
        IValidator<PreviewImportFormsCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> ImportForms(
        ImportFormsCommand command,
        IValidator<ImportFormsCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<FormImportCommitResultDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetFormWorkspace(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new GetFormWorkspaceQuery(id));
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [Authorize]
    public static async Task<IResult> GetFormById(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new GetFormByIdQuery(id));
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UpdateForm(
        Guid id,
        UpdateFormCommand command,
        IValidator<UpdateFormCommand> validator,
        IMediator mediator)
    {
        if (id != command.Id)
        {
            return Results.BadRequest(new { message = "Path ID does not match request body ID." });
        }

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            if (result.IsNotFound)
            {
                return Results.NotFound(result);
            }

            return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<FormDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> DeleteForm(
        Guid id,
        IValidator<DeleteFormCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteFormCommand(id);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            if (result.IsNotFound)
            {
                return Results.NotFound(result);
            }

            return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<FormDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> DuplicateForm(
        Guid id,
        DuplicateFormCommand? command,
        IValidator<DuplicateFormCommand> validator,
        IMediator mediator)
    {
        var cmd = command ?? new DuplicateFormCommand(id);
        if (cmd.Id != id)
        {
            cmd = cmd with { Id = id };
        }

        var validationResult = await validator.ValidateAsync(cmd);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(cmd);
        if (result.IsNotFound)
        {
            return Results.NotFound(result);
        }

        return result.Succeeded ? Results.Created($"/api/v2/forms/{result.Data?.FormId}", result) : Results.BadRequest(result);
    }

    public record ActivateFormRequest(bool PropagateToAllVariants = false);

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> ActivateForm(
        Guid id,
        HttpRequest httpRequest,
        IValidator<ActivateFormCommand> validator,
        IMediator mediator)
    {
        bool propagateToAllVariants = false;
        if (httpRequest.HasJsonContentType() && (httpRequest.ContentLength is null or > 0))
        {
            try
            {
                var body = await httpRequest.ReadFromJsonAsync<ActivateFormRequest>();
                if (body != null)
                {
                    propagateToAllVariants = body.PropagateToAllVariants;
                }
            }
            catch
            {
                // Empty or non-JSON body defaults to propagateToAllVariants = false
            }
        }

        var command = new ActivateFormCommand(id, propagateToAllVariants);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            if (result.IsNotFound)
            {
                return Results.NotFound(result);
            }

            return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<FormDto>.Fail(ex.Message));
        }
    }
}
