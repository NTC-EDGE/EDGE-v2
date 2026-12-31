using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.ComputationRules;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;

namespace EDGE.Api.Endpoints;

public record UpsertComputationRuleRequest(
    Guid? FormId,
    string RuleName,
    string? Description,
    int Priority,
    string RuleMode,
    string ConditionsJson,
    string FormulaExpression,
    string FeeRatesJson,
    bool ApplyLateRenewalSurcharge,
    bool ApplySpectrumUserFee,
    bool IsActive
);

public record SimulateVariantComputationRequest(
    string? Element = null,
    string? StationClassCode = null,
    decimal? PowerWatts = null,
    string? PowerTier = null,
    string? OperationMode = null,
    string? TransmissionMode = null,
    string? AmateurClass = null,
    string? ModificationScope = null,
    int? ValidityYears = null,
    int? NoOfUnits = null,
    int? NoOfChannels = null,
    int? NoOfCopies = null,
    decimal? BandwidthKHz = null,
    string? SpectrumAreaTier = null,
    string? FrequencyBand = null,
    decimal? OverrideAnnualSufRate = null,
    DateTime? ExpirationDate = null,
    bool IncludeAmateurRocCoCollection = false,
    Dictionary<string, string>? FieldValuesById = null,
    Dictionary<string, string>? FieldValuesByKey = null,
    string? ApplicantType = null,
    bool IncludeModification = false,
    bool IncludeDuplicate = false
);

public static class ComputationRuleEndpoints
{
    public static RouteGroupBuilder MapComputationRuleEndpoints(this RouteGroupBuilder group)
    {
        var rules = group.MapGroup("fees").WithTags("Fee Computation Rules");

        rules.MapGet("/variants/{serviceVariantId:guid}/computation-rules", GetVariantComputationRules)
            .WithName("GetVariantComputationRules")
            .WithSummary("Get conditional computation rules and connected form fields for a service variant")
            .Produces<ApiResponse<VariantComputationRulesResponseDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        rules.MapPost("/variants/{serviceVariantId:guid}/computation-rules", CreateComputationRule)
            .WithName("CreateComputationRule")
            .WithSummary("Create a conditional computation rule for a service variant")
            .Produces<ApiResponse<ServiceVariantComputationRuleDto>>(StatusCodes.Status201Created)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        rules.MapPut("/computation-rules/{id:guid}", UpdateComputationRule)
            .WithName("UpdateComputationRule")
            .WithSummary("Update an existing conditional computation rule")
            .Produces<ApiResponse<ServiceVariantComputationRuleDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        rules.MapDelete("/computation-rules/{id:guid}", DeleteComputationRule)
            .WithName("DeleteComputationRule")
            .WithSummary("Soft-delete a conditional computation rule")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound);

        rules.MapPost("/variants/{serviceVariantId:guid}/computation-rules/sync", SyncVariantComputationRules)
            .WithName("SyncVariantComputationRules")
            .WithSummary("Reconcile computation rules with the active Form Builder template for a service variant")
            .Produces<ApiResponse<FormRuleSyncStatusDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        rules.MapPost("/variants/{serviceVariantId:guid}/simulate", SimulateVariantComputation)
            .WithName("SimulateVariantComputation")
            .WithSummary("Dry-run simulate conditional fee computation for a service variant")
            .Produces<ApiResponse<FeeCalculationResultDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        rules.MapGet("/computation-rules/form-links", GetFormFieldFeeRuleLinks)
            .WithName("GetFormFieldFeeRuleLinks")
            .WithSummary("List fee computation rules referencing fields or signals of a Form Builder form")
            .Produces<ApiResponse<List<FormFieldFeeRuleLinkDto>>>(StatusCodes.Status200OK);

        rules.MapGet("/computation-rules/variants", GetComputationRuleVariantGroups)
            .WithName("GetComputationRuleVariantGroups")
            .WithSummary("List service variants with active conditional computation rules (paginated)")
            .Produces<PaginatedApiResponse<ComputationRuleVariantGroupDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        return group;
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetVariantComputationRules(
        Guid serviceVariantId,
        int? pageNumber,
        int? pageSize,
        IValidator<GetVariantComputationRulesQuery> validator,
        IMediator mediator)
    {
        var query = new GetVariantComputationRulesQuery(serviceVariantId, pageNumber, pageSize);
        var validation = await validator.ValidateAsync(query);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(query);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> CreateComputationRule(
        Guid serviceVariantId,
        UpsertComputationRuleRequest request,
        IValidator<CreateComputationRuleCommand> validator,
        IMediator mediator)
    {
        var command = new CreateComputationRuleCommand(
            ServiceVariantId: serviceVariantId,
            FormId: request.FormId,
            RuleName: request.RuleName,
            Description: request.Description,
            Priority: request.Priority,
            RuleMode: request.RuleMode,
            ConditionsJson: request.ConditionsJson,
            FormulaExpression: request.FormulaExpression,
            FeeRatesJson: request.FeeRatesJson,
            ApplyLateRenewalSurcharge: request.ApplyLateRenewalSurcharge,
            ApplySpectrumUserFee: request.ApplySpectrumUserFee,
            IsActive: request.IsActive
        );

        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded
            ? Results.Created($"/api/v2/fees/computation-rules/{result.Data!.Id}", result)
            : Results.BadRequest(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UpdateComputationRule(
        Guid id,
        UpsertComputationRuleRequest request,
        IValidator<UpdateComputationRuleCommand> validator,
        IMediator mediator)
    {
        var command = new UpdateComputationRuleCommand(
            Id: id,
            FormId: request.FormId,
            RuleName: request.RuleName,
            Description: request.Description,
            Priority: request.Priority,
            RuleMode: request.RuleMode,
            ConditionsJson: request.ConditionsJson,
            FormulaExpression: request.FormulaExpression,
            FeeRatesJson: request.FeeRatesJson,
            ApplyLateRenewalSurcharge: request.ApplyLateRenewalSurcharge,
            ApplySpectrumUserFee: request.ApplySpectrumUserFee,
            IsActive: request.IsActive
        );

        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> DeleteComputationRule(
        Guid id,
        IValidator<DeleteComputationRuleCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteComputationRuleCommand(id);
        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var ok = await mediator.Send(command);
        return ok ? Results.NoContent() : Results.NotFound();
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> SyncVariantComputationRules(
        Guid serviceVariantId,
        IValidator<SyncVariantComputationRulesCommand> validator,
        IMediator mediator)
    {
        var command = new SyncVariantComputationRulesCommand(serviceVariantId);
        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> SimulateVariantComputation(
        Guid serviceVariantId,
        SimulateVariantComputationRequest request,
        IValidator<SimulateVariantComputationCommand> validator,
        IMediator mediator)
    {
        var command = new SimulateVariantComputationCommand(
            ServiceVariantId: serviceVariantId,
            Element: request.Element,
            StationClassCode: request.StationClassCode,
            PowerWatts: request.PowerWatts,
            PowerTier: request.PowerTier,
            OperationMode: request.OperationMode,
            TransmissionMode: request.TransmissionMode,
            AmateurClass: request.AmateurClass,
            ModificationScope: request.ModificationScope,
            ValidityYears: request.ValidityYears,
            NoOfUnits: request.NoOfUnits,
            NoOfChannels: request.NoOfChannels,
            NoOfCopies: request.NoOfCopies,
            BandwidthKHz: request.BandwidthKHz,
            SpectrumAreaTier: request.SpectrumAreaTier,
            FrequencyBand: request.FrequencyBand,
            OverrideAnnualSufRate: request.OverrideAnnualSufRate,
            ExpirationDate: request.ExpirationDate,
            IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
            FieldValuesById: request.FieldValuesById,
            FieldValuesByKey: request.FieldValuesByKey,
            ApplicantType: request.ApplicantType,
            IncludeModification: request.IncludeModification,
            IncludeDuplicate: request.IncludeDuplicate
        );

        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetFormFieldFeeRuleLinks(
        Guid? serviceId,
        Guid? formId,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetFormFieldFeeRuleLinksQuery(serviceId, formId));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetComputationRuleVariantGroups(
        Guid? serviceId,
        string? applicationType,
        int? pageNumber,
        int? pageSize,
        string? searchTerm,
        IValidator<GetComputationRuleVariantGroupsQuery> validator,
        IMediator mediator)
    {
        var query = new GetComputationRuleVariantGroupsQuery(
            ServiceId: serviceId,
            ApplicationType: applicationType,
            PageNumber: pageNumber,
            PageSize: pageSize,
            SearchTerm: searchTerm);
        var validation = await validator.ValidateAsync(query);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        var result = await mediator.Send(query);
        return Results.Ok(result);
    }
}
