using System;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.UacsAccounts.Commands.CreateUacsAccount;
using EDGE.Application.UacsAccounts.Commands.DeleteUacsAccount;
using EDGE.Application.UacsAccounts.Commands.RemapUacsAccount;
using EDGE.Application.UacsAccounts.Commands.SetUacsAccountStatus;
using EDGE.Application.UacsAccounts.Commands.UpdateUacsAccount;
using EDGE.Application.UacsAccounts.Queries.GetUacsAccountById;
using EDGE.Application.UacsAccounts.Queries.GetUacsAccounts;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;

namespace EDGE.Api.Endpoints;

public sealed record UpdateUacsAccountRequest(
    string Code,
    string Title,
    string? Description = null,
    string? LegalBasis = null,
    string? FundClusterLabel = null,
    string? AccountCategory = null,
    string? NgcdsBucket = null,
    string? DailyReportColumn = null,
    string? SoaDisplayCode = null,
    string? LegacyAliasCodes = null,
    Guid? MappedToUacsAccountId = null,
    int? DisplayOrder = null,
    bool? IsTax = null,
    bool? IsActive = null);

public sealed record RemapUacsAccountRequest(
    Guid? TargetAccountId,
    bool MigrateLinkedFees = false,
    bool DeactivateSource = false);

public sealed record SetUacsAccountStatusRequest(bool IsActive);

public static class UacsAccountEndpoints
{
    public static RouteGroupBuilder MapUacsAccountEndpoints(this RouteGroupBuilder group)
    {
        var uacs = group.MapGroup("uacs-accounts")
            .WithTags("UACS Accounts");

        uacs.MapGet("/", GetUacsAccounts)
            .WithName("GetUacsAccounts")
            .WithSummary("Get all UACS accounts")
            .WithDescription("Retrieves paginated Unified Accounts Code Structure (UACS) accounts with optional active, tax, and search filters.");

        uacs.MapGet("/{id:guid}", GetUacsAccountById)
            .WithName("GetUacsAccountById")
            .WithSummary("Get UACS account by ID")
            .WithDescription("Retrieves a single UACS account and its remapping metadata by unique identifier.");

        uacs.MapPost("/", CreateUacsAccount)
            .WithName("CreateUacsAccount")
            .WithSummary("Create a new UACS account")
            .WithDescription("Creates a new UACS account entry for SOA, Official Receipt, NGCDS, and Treasury report classification.");

        uacs.MapPut("/{id:guid}", UpdateUacsAccount)
            .WithName("UpdateUacsAccount")
            .WithSummary("Update an existing UACS account")
            .WithDescription("Updates metadata, aliases, NGCDS bucket, daily report column, or remapping target of a UACS account.");

        uacs.MapPost("/{id:guid}/remap", RemapUacsAccount)
            .WithName("RemapUacsAccount")
            .WithSummary("Remap a UACS account to another UACS account")
            .WithDescription("Supersedes/remaps a UACS account onto another target UACS account with optional bulk Master Fee migration and source deactivation.");

        uacs.MapPatch("/{id:guid}/status", SetUacsAccountStatus)
            .WithName("SetUacsAccountStatus")
            .WithSummary("Set UACS account active status")
            .WithDescription("Activates or deactivates a UACS account.");

        uacs.MapDelete("/{id:guid}", DeleteUacsAccount)
            .WithName("DeleteUacsAccount")
            .WithSummary("Delete a UACS account")
            .WithDescription("Deletes an unreferenced UACS account. Blocked if Master Fees or superseded UACS accounts reference it.");

        return group;
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetUacsAccounts(
        bool? activeOnly,
        bool? includeTax,
        string? searchTerm,
        int? pageNumber,
        int? pageSize,
        IValidator<GetUacsAccountsQuery> validator,
        IMediator mediator)
    {
        var query = new GetUacsAccountsQuery(activeOnly, includeTax, searchTerm, pageNumber, pageSize);
        var validationResult = await validator.ValidateAsync(query);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadApplication)]
    public static async Task<IResult> GetUacsAccountById(
        Guid id,
        IValidator<GetUacsAccountByIdQuery> validator,
        IMediator mediator)
    {
        var query = new GetUacsAccountByIdQuery(id);
        var validationResult = await validator.ValidateAsync(query);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query);
        return result is not null ? Results.Ok(result) : Results.NotFound();
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> CreateUacsAccount(
        CreateUacsAccountCommand command,
        IValidator<CreateUacsAccountCommand> validator,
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
            return Results.Created($"/api/v2/uacs-accounts/{result.Id}", result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UpdateUacsAccount(
        Guid id,
        UpdateUacsAccountRequest request,
        IValidator<UpdateUacsAccountCommand> validator,
        IMediator mediator)
    {
        var command = new UpdateUacsAccountCommand(
            Id: id,
            Code: request.Code,
            Title: request.Title,
            Description: request.Description,
            LegalBasis: request.LegalBasis,
            FundClusterLabel: request.FundClusterLabel,
            AccountCategory: request.AccountCategory,
            NgcdsBucket: request.NgcdsBucket,
            DailyReportColumn: request.DailyReportColumn,
            SoaDisplayCode: request.SoaDisplayCode,
            LegacyAliasCodes: request.LegacyAliasCodes,
            MappedToUacsAccountId: request.MappedToUacsAccountId,
            DisplayOrder: request.DisplayOrder,
            IsTax: request.IsTax,
            IsActive: request.IsActive);

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result is not null ? Results.Ok(result) : Results.NotFound();
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> RemapUacsAccount(
        Guid id,
        RemapUacsAccountRequest request,
        IValidator<RemapUacsAccountCommand> validator,
        IMediator mediator)
    {
        var command = new RemapUacsAccountCommand(
            SourceAccountId: id,
            TargetAccountId: request.TargetAccountId,
            MigrateLinkedFees: request.MigrateLinkedFees,
            DeactivateSource: request.DeactivateSource);

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result is not null ? Results.Ok(result) : Results.NotFound();
        }
        catch (InvalidOperationException ex)
        {
            return Results.BadRequest(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> SetUacsAccountStatus(
        Guid id,
        SetUacsAccountStatusRequest request,
        IValidator<SetUacsAccountStatusCommand> validator,
        IMediator mediator)
    {
        var command = new SetUacsAccountStatusCommand(id, request.IsActive);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result is not null ? Results.Ok(result) : Results.NotFound();
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> DeleteUacsAccount(
        Guid id,
        IValidator<DeleteUacsAccountCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteUacsAccountCommand(id);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var success = await mediator.Send(command);
            return success ? Results.NoContent() : Results.NotFound();
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }
}
