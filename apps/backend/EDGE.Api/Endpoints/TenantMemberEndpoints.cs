using System;
using System.Collections.Generic;
using FluentValidation;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.TenantMembers.Commands;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Application.TenantMembers.DTOs;
using EDGE.Api.Filters;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace EDGE.Api.Endpoints;

public static class TenantMemberEndpoints
{
    public static RouteGroupBuilder MapTenantMemberEndpoints(this RouteGroupBuilder group)
    {
        var members = group.MapGroup("tenants/{tenantId:guid}/members")
            .WithTags("Tenant Members")
            .RequireTenantMembership();

        members.MapPost("/", AssignUserToTenant)
            .WithName("AssignUserToTenant")
            .WithTags("Tenant Members")
            .WithSummary("Assign user to tenant")
            .WithDescription("Assigns a user to a tenant organization and registers member details including role, division, position, level, and field office.")
            .Produces<TenantMemberDto>(StatusCodes.Status201Created)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        members.MapGet("/", GetTenantMembers)
            .WithName("GetTenantMembers")
            .WithTags("Tenant Members")
            .WithSummary("Retrieve tenant members")
            .WithDescription("Retrieves all assigned members under a specific tenant organization.")
            .Produces<List<TenantMemberDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        members.MapGet("/{memberId:guid}", GetMemberDetails)
            .WithName("GetMemberDetails")
            .WithTags("Tenant Members")
            .WithSummary("Get tenant member details")
            .WithDescription("Retrieves specific membership and profile details for a tenant member.")
            .Produces<TenantMemberDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        members.MapPut("/{memberId:guid}", UpdateMemberDetails)
            .WithName("UpdateMemberDetails")
            .WithTags("Tenant Members")
            .WithSummary("Update tenant member details")
            .WithDescription("Updates extended profile information, role, field office, division, or position for a tenant member.")
            .Produces<TenantMemberDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        members.MapDelete("/{memberId:guid}", RemoveUserFromTenant)
            .WithName("RemoveUserFromTenant")
            .WithTags("Tenant Members")
            .WithSummary("Remove user from tenant")
            .WithDescription("Removes a member's assignment from a tenant organization.")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        members.MapPost("/{memberId:guid}/vacate", VacateMemberPosition)
            .WithName("VacateMemberPosition")
            .WithTags("Tenant Members")
            .WithSummary("Vacate an occupied tenant employee position")
            .WithDescription("Marks an occupied tenant position (such as Regional Director) as vacant due to promotion, reassignment, transfer, or relief, immediately revoking active permissions for that seat and optionally reassigning the occupant within the tenant.")
            .Produces<VacatePositionResultDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        members.MapPost("/{memberId:guid}/fill", FillVacantPosition)
            .WithName("FillVacantPosition")
            .WithTags("Tenant Members")
            .WithSummary("Fill a vacant tenant position")
            .WithDescription("Assigns a user into an existing vacant position slot, optionally vacating their previous seat in the same tenant if promoting or reassigning internally.")
            .Produces<FillVacantPositionResultDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        members.MapPatch("/{memberId:guid}/field-office", ReassignMemberFieldOffice)
            .WithName("ReassignMemberFieldOffice")
            .WithTags("Tenant Members")
            .WithSummary("Reassign tenant employee to another field office")
            .WithDescription("Moves an active employee from their current field office to another active field office within the same regional tenant.")
            .Produces<ReassignFieldOfficeResultDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        return group;
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> AssignUserToTenant(
        Guid tenantId,
        AssignUserToTenantCommand command,
        IValidator<AssignUserToTenantCommand> validator,
        IMediator mediator)
    {
        if (tenantId != command.TenantId)
        {
            return Results.BadRequest(new { message = "The route TenantID does not match the request body TenantID." });
        }

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Created($"/api/v2/tenants/{tenantId}/members/{result.Id}", result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantMembers(
        Guid tenantId,
        IMediator mediator,
        bool includeVacant = false,
        bool staffOnly = false)
    {
        try
        {
            var result = await mediator.Send(new GetMembersByTenantQuery(tenantId, includeVacant, staffOnly));
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetMemberDetails(Guid tenantId, Guid memberId, IMediator mediator)
    {
        try
        {
            var result = await mediator.Send(new GetMemberDetailsQuery(memberId, tenantId));
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> UpdateMemberDetails(
        Guid tenantId,
        Guid memberId,
        UpdateMemberDetailsCommand command,
        IValidator<UpdateMemberDetailsCommand> validator,
        IMediator mediator)
    {
        if (tenantId != command.TenantId || memberId != command.MemberId)
        {
            return Results.BadRequest(new { message = "Route parameters do not match request body parameters." });
        }

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> RemoveUserFromTenant(Guid tenantId, Guid memberId, IMediator mediator)
    {
        try
        {
            await mediator.Send(new RemoveUserFromTenantCommand(memberId, tenantId));
            return Results.NoContent();
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> VacateMemberPosition(
        Guid tenantId,
        Guid memberId,
        VacateTenantMemberPositionCommand command,
        IValidator<VacateTenantMemberPositionCommand> validator,
        IMediator mediator)
    {
        var effectiveCommand = command with { TenantId = tenantId, MemberId = memberId };
        var validationResult = await validator.ValidateAsync(effectiveCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(effectiveCommand);
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> FillVacantPosition(
        Guid tenantId,
        Guid memberId,
        FillVacantPositionCommand command,
        IValidator<FillVacantPositionCommand> validator,
        IMediator mediator)
    {
        var effectiveCommand = command with { TenantId = tenantId, MemberId = memberId };
        var validationResult = await validator.ValidateAsync(effectiveCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(effectiveCommand);
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.ManageTenantMembers)]
    public static async Task<IResult> ReassignMemberFieldOffice(
        Guid tenantId,
        Guid memberId,
        ReassignMemberFieldOfficeCommand command,
        IValidator<ReassignMemberFieldOfficeCommand> validator,
        IMediator mediator)
    {
        var effectiveCommand = command with { TenantId = tenantId, MemberId = memberId };
        var validationResult = await validator.ValidateAsync(effectiveCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(effectiveCommand);
            return Results.Ok(result);
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }
}
