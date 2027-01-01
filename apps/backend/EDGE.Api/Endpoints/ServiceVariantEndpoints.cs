using MediatR;
using FluentValidation;
using EDGE.Application.ServiceVariants.Commands.CreateServiceVariant;
using EDGE.Application.ServiceVariants.Commands.UpdateServiceVariant;
using EDGE.Application.ServiceVariants.Commands.DeleteServiceVariant;
using EDGE.Application.ServiceVariants.Commands.SetServiceVariantFormula;
using EDGE.Application.ServiceVariants.Queries.GetServiceVariantById;
using EDGE.Application.ServiceVariants.Queries.GetServiceVariantFormula;
using EDGE.Application.ServiceVariants.DTOs;
using EDGE.Application.Services.Queries.GetServiceVariants;
using EDGE.Application.Services.Dtos;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Queries.GetFormByVariantId;
using EDGE.Application.Forms.Commands.SaveVariantForm;
using EDGE.Application.Forms.Commands.RevertVariantForm;
using EDGE.Application.Forms.Commands.ActivateVariantForm;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;

namespace EDGE.Api.Endpoints;

public record CreateServiceVariantRequest(Guid ServiceId, string Type, string? Description);
public record UpdateServiceVariantRequest(Guid ServiceId, string Type, string? Description);
public record SetServiceVariantFormulaRequest(string FormulaExpression, string? Description, bool ApplyLateRenewalSurcharge);
public record SaveVariantFormRequest(
    List<FormSectionDto>? Sections,
    string? Name = null,
    string? Version = null,
    bool? IsActive = true,
    Guid? FormId = null,
    bool CreateNewVersion = false,
    bool PropagateToAllVariants = false
);
public record ActivateVariantFormRequest(bool IsActive);

public static class ServiceVariantEndpoints
{
    public static RouteGroupBuilder MapServiceVariantEndpoints(this RouteGroupBuilder group)
    {
        var variants = group.MapGroup("service-variants")
            .WithTags("Service Variants");

        variants.MapGet("/", GetServiceVariants)
            .WithName("GetAllServiceVariants")
            .WithSummary("Get all service variants")
            .WithDescription("Retrieves a list of service variants, optionally filtered by ServiceId.")
            .Produces<PaginatedApiResponse<ServiceVariantDto>>(StatusCodes.Status200OK);

        variants.MapGet("/{id:guid}", GetServiceVariantById)
            .WithName("GetServiceVariantById")
            .WithSummary("Get service variant by ID")
            .WithDescription("Retrieves details of a specific service variant by its ID.")
            .Produces<ApiResponse<ServiceVariantDto>>(StatusCodes.Status200OK)
            .Produces<ApiResponse<ServiceVariantDto>>(StatusCodes.Status404NotFound);

        variants.MapGet("/{id:guid}/formula", GetServiceVariantFormula)
            .WithName("GetServiceVariantFormula")
            .WithSummary("Get statutory formula for service variant")
            .WithDescription("Retrieves the statutory formula and surcharge settings for a specific service variant.")
            .Produces<ApiResponse<ServiceVariantFormulaDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        variants.MapPut("/{id:guid}/formula", SetServiceVariantFormula)
            .WithName("SetServiceVariantFormula")
            .WithSummary("Set statutory formula for service variant")
            .WithDescription("Atomically creates or updates the statutory calculation formula for a service variant.")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces<ApiResponse<bool>>(StatusCodes.Status404NotFound);

        variants.MapPost("/", CreateServiceVariant)
            .WithName("CreateServiceVariant")
            .WithSummary("Create a new service variant")
            .WithDescription("Creates a new service variant record.")
            .Produces<ApiResponse<Guid>>(StatusCodes.Status201Created)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        variants.MapPut("/{id:guid}", UpdateServiceVariant)
            .WithName("UpdateServiceVariant")
            .WithSummary("Update an existing service variant")
            .WithDescription("Updates an existing service variant record.")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces<ApiResponse<bool>>(StatusCodes.Status404NotFound);

        variants.MapDelete("/{id:guid}", DeleteServiceVariant)
            .WithName("DeleteServiceVariant")
            .WithSummary("Delete a service variant")
            .WithDescription("Deletes a service variant record.")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK)
            .Produces<ApiResponse<bool>>(StatusCodes.Status404NotFound);

        // Dedicated Service Variant Form Endpoints
        variants.MapGet("/{id:guid}/form", GetVariantForm)
            .WithName("GetVariantForm")
            .WithSummary("Get form schema for service variant")
            .WithDescription("Retrieves the customized form schema for a service variant or falls back to the base form template.")
            .Produces<ApiResponse<FormDto>>(StatusCodes.Status200OK)
            .Produces<ApiResponse<FormDto>>(StatusCodes.Status404NotFound);

        variants.MapPost("/{id:guid}/form", SaveVariantForm)
            .WithName("CreateVariantForm")
            .WithSummary("Save customized form for service variant")
            .WithDescription("Creates or replaces the customized form schema for this specific service variant.")
            .Produces<ApiResponse<FormDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        variants.MapPut("/{id:guid}/form", SaveVariantForm)
            .WithName("UpdateVariantForm")
            .WithSummary("Update customized form for service variant")
            .WithDescription("Updates the customized form schema for this specific service variant.")
            .Produces<ApiResponse<FormDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        variants.MapPost("/{id:guid}/form/activate", ActivateVariantForm)
            .WithName("ActivateVariantForm")
            .WithSummary("Activate or deactivate customized form for service variant")
            .WithDescription("Toggles the activation status of the variant-specific form.")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        variants.MapDelete("/{id:guid}/form", RevertVariantForm)
            .WithName("RevertVariantForm")
            .WithSummary("Revert service variant form to base template")
            .WithDescription("Deletes the customized form for this variant so it inherits the base form template.")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK);

        return group;
    }

    [HasPermission(Permissions.ReadServices)]
    public static async Task<IResult> GetServiceVariantById(
        Guid id,
        IValidator<GetServiceVariantByIdQuery> validator,
        IMediator mediator)
    {
        var query = new GetServiceVariantByIdQuery(id);
        var validationResult = await validator.ValidateAsync(query);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> CreateServiceVariant(
        CreateServiceVariantRequest request,
        IValidator<CreateServiceVariantCommand> validator,
        IMediator mediator)
    {
        var command = new CreateServiceVariantCommand
        {
            ServiceId = request.ServiceId,
            Type = request.Type,
            Description = request.Description
        };

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded 
            ? Results.Created($"/api/v2/service-variants/{result.Data}", result) 
            : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UpdateServiceVariant(
        Guid id,
        UpdateServiceVariantRequest request,
        IValidator<UpdateServiceVariantCommand> validator,
        IMediator mediator)
    {
        var command = new UpdateServiceVariantCommand
        {
            Id = id,
            ServiceId = request.ServiceId,
            Type = request.Type,
            Description = request.Description
        };

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> DeleteServiceVariant(
        Guid id,
        IValidator<DeleteServiceVariantCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteServiceVariantCommand(id);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.ReadServices)]
    public static async Task<IResult> GetServiceVariantFormula(
        Guid id,
        IValidator<GetServiceVariantFormulaQuery> validator,
        IMediator mediator)
    {
        var query = new GetServiceVariantFormulaQuery(id);
        var validationResult = await validator.ValidateAsync(query);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> SetServiceVariantFormula(
        Guid id,
        SetServiceVariantFormulaRequest request,
        IValidator<SetServiceVariantFormulaCommand> validator,
        IMediator mediator)
    {
        var command = new SetServiceVariantFormulaCommand(
            id,
            request.FormulaExpression,
            request.Description,
            request.ApplyLateRenewalSurcharge
        );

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
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<EDGE.Application.Forms.Dtos.FormDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.ReadServices)]
    public static async Task<IResult> GetServiceVariants(
        Guid? serviceId,
        Guid? categoryId,
        int? pageNumber,
        int? pageSize,
        string? searchTerm,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetServiceVariantsQuery(serviceId, pageNumber, pageSize, searchTerm, categoryId));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadServices)]
    public static async Task<IResult> GetVariantForm(
        Guid id,
        Guid? formId,
        IValidator<GetFormByVariantIdQuery> validator,
        IMediator mediator)
    {
        var query = new GetFormByVariantIdQuery(id, formId);
        var validationResult = await validator.ValidateAsync(query);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> SaveVariantForm(
        Guid id,
        SaveVariantFormRequest request,
        IValidator<SaveVariantFormCommand> validator,
        IMediator mediator)
    {
        var command = new SaveVariantFormCommand(
            id,
            request.Sections,
            request.Name,
            request.Version,
            request.IsActive,
            request.FormId,
            request.CreateNewVersion,
            request.PropagateToAllVariants
        );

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
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<EDGE.Application.Forms.Dtos.FormDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> ActivateVariantForm(
        Guid id,
        ActivateVariantFormRequest request,
        IValidator<ActivateVariantFormCommand> validator,
        IMediator mediator)
    {
        var command = new ActivateVariantFormCommand(id, request.IsActive);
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
            return Results.BadRequest(EDGE.Application.Common.Models.ApiResponse<EDGE.Application.Forms.Dtos.FormDto>.Fail(ex.Message));
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> RevertVariantForm(
        Guid id,
        IValidator<RevertVariantFormCommand> validator,
        IMediator mediator)
    {
        var command = new RevertVariantFormCommand(id);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }
}
