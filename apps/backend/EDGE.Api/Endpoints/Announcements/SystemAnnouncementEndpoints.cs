using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Authorization;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.Announcements.Commands.CreateAnnouncement;
using EDGE.Application.Announcements.Commands.UpdateAnnouncement;
using EDGE.Application.Announcements.Commands.TogglePublishAnnouncement;
using EDGE.Application.Announcements.Commands.DeleteAnnouncement;
using EDGE.Application.Announcements.Queries.GetAnnouncements;
using EDGE.Application.Announcements.Queries.GetManagedAnnouncements;
using EDGE.Application.Announcements.Queries.GetAnnouncementFeed;
using EDGE.Application.Announcements.DTOs;
using EDGE.Api.Endpoints.Announcements.DTOs;

namespace EDGE.Api.Endpoints.Announcements;

public static class SystemAnnouncementEndpoints
{
    public static RouteGroupBuilder MapSystemAnnouncementEndpoints(this RouteGroupBuilder group)
    {
        var announcements = group.MapGroup("announcements")
            .WithTags("System Announcements");

        announcements.MapPost("/", CreateAnnouncement)
            .WithName("CreateAnnouncement")
            .WithSummary("Create system or regional announcement")
            .WithDescription("Creates a new system-wide or regional operational announcement or reminder.")
            .Produces<SystemAnnouncementDto>(StatusCodes.Status201Created)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        announcements.MapGet("/", GetAnnouncements)
            .WithName("GetAnnouncements")
            .WithSummary("Get announcements")
            .WithDescription("Retrieves paginated announcements filtered by caller scope.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<SystemAnnouncementDto>>(StatusCodes.Status200OK);

        announcements.MapGet("/manage", GetManagedAnnouncements)
            .WithName("GetManagedAnnouncements")
            .WithSummary("Get manageable announcements")
            .WithDescription("Retrieves paginated announcements for System Admin or Regional Admin management.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<SystemAnnouncementDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        announcements.MapGet("/feed", GetAnnouncementFeed)
            .WithName("GetAnnouncementFeed")
            .WithSummary("Get active announcement feed")
            .WithDescription("Retrieves active, in-schedule announcements filtered for public, client (including transacted regions), or staff (active region) portals.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<SystemAnnouncementDto>>(StatusCodes.Status200OK);

        announcements.MapPut("/{id:guid}", UpdateAnnouncement)
            .WithName("UpdateAnnouncement")
            .WithSummary("Update system or regional announcement")
            .WithDescription("Updates an existing announcement.")
            .Produces<SystemAnnouncementDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        announcements.MapPatch("/{id:guid}/publish", TogglePublishAnnouncement)
            .WithName("TogglePublishAnnouncement")
            .WithSummary("Publish or unpublish announcement")
            .WithDescription("Toggles the active publishing state of an announcement.")
            .Produces<SystemAnnouncementDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        announcements.MapDelete("/{id:guid}", DeleteAnnouncement)
            .WithName("DeleteAnnouncement")
            .WithSummary("Delete announcement")
            .WithDescription("Removes an announcement.")
            .Produces(StatusCodes.Status204NoContent)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        return group;
    }

    [HasPermission(Permissions.ManageAnnouncements)]
    public static async Task<IResult> CreateAnnouncement(
        CreateAnnouncementCommand command,
        IValidator<CreateAnnouncementCommand> validator,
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
            return Results.Created($"/api/v2/announcements/{result.Id}", result);
        }
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { message = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (ArgumentException ex)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["tenantId"] = new[] { ex.Message }
            });
        }
    }

    [AllowAnonymous]
    public static async Task<IResult> GetAnnouncements(
        IMediator mediator,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery] string? searchTerm = null,
        [FromQuery] string? type = null,
        [FromQuery] bool? isActive = null,
        [FromQuery] string? targetAudience = null)
    {
        var result = await mediator.Send(new GetAnnouncementsQuery(pageNumber, pageSize, searchTerm, type, isActive, targetAudience));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ManageAnnouncements)]
    public static async Task<IResult> GetManagedAnnouncements(
        IMediator mediator,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 50,
        [FromQuery] string? searchTerm = null,
        [FromQuery] string? type = null,
        [FromQuery] bool? isActive = null,
        [FromQuery] string? targetAudience = null,
        [FromQuery] string? scope = null,
        [FromQuery] Guid? tenantId = null,
        [FromQuery] bool includeSystemWide = true)
    {
        var result = await mediator.Send(new GetManagedAnnouncementsQuery(
            pageNumber,
            pageSize,
            searchTerm,
            type,
            isActive,
            targetAudience,
            scope,
            tenantId,
            includeSystemWide));
        return Results.Ok(result);
    }

    [AllowAnonymous]
    public static async Task<IResult> GetAnnouncementFeed(
        IMediator mediator,
        [FromQuery] string portal = "public",
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 50,
        [FromQuery] string? type = null)
    {
        var result = await mediator.Send(new GetAnnouncementFeedQuery(portal, pageNumber, pageSize, type));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ManageAnnouncements)]
    public static async Task<IResult> UpdateAnnouncement(
        Guid id,
        UpdateAnnouncementRequest request,
        IValidator<UpdateAnnouncementCommand> validator,
        IMediator mediator)
    {
        var command = new UpdateAnnouncementCommand(
            id,
            request.Title,
            request.Message,
            request.Type,
            request.IsActive,
            request.StartDate,
            request.EndDate,
            request.TargetAudience,
            request.Scope,
            request.TenantId
        );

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
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { message = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (ArgumentException ex)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["tenantId"] = new[] { ex.Message }
            });
        }
    }

    [HasPermission(Permissions.ManageAnnouncements)]
    public static async Task<IResult> TogglePublishAnnouncement(
        Guid id,
        TogglePublishAnnouncementRequest request,
        IValidator<TogglePublishAnnouncementCommand> validator,
        IMediator mediator)
    {
        var command = new TogglePublishAnnouncementCommand(id, request.IsActive);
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
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { message = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
    }

    [HasPermission(Permissions.ManageAnnouncements)]
    public static async Task<IResult> DeleteAnnouncement(
        Guid id,
        IMediator mediator)
    {
        try
        {
            await mediator.Send(new DeleteAnnouncementCommand(id));
            return Results.NoContent();
        }
        catch (KeyNotFoundException ex)
        {
            return Results.NotFound(new { message = ex.Message });
        }
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { message = ex.Message }, statusCode: StatusCodes.Status403Forbidden);
        }
    }
}
