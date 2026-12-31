using System;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.Common.Models;
using EDGE.Application.Notifications;
using EDGE.Domain.Enums;

namespace EDGE.Api.Endpoints;

public static class NotificationEndpoints
{
    public static RouteGroupBuilder MapNotificationEndpoints(this RouteGroupBuilder group)
    {
        var notifications = group.MapGroup("notifications")
            .WithTags("Notifications")
            .RequireAuthorization();

        notifications.MapGet("/", GetMyNotifications)
            .WithName("GetMyNotifications")
            .WithSummary("Get paginated notifications for the authenticated user")
            .Produces<PaginatedApiResponse<UserNotificationDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        notifications.MapGet("/unread-count", GetUnreadNotificationCount)
            .WithName("GetUnreadNotificationCount")
            .WithSummary("Get unread notification count for the authenticated user")
            .Produces<ApiResponse<int>>(StatusCodes.Status200OK);

        notifications.MapPatch("/{id:guid}/read", MarkNotificationRead)
            .WithName("MarkNotificationRead")
            .WithSummary("Mark a notification belonging to the authenticated user as read")
            .Produces<ApiResponse<bool>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound);

        notifications.MapPatch("/read-all", MarkAllNotificationsRead)
            .WithName("MarkAllNotificationsRead")
            .WithSummary("Mark all unread notifications for the authenticated user as read")
            .Produces<ApiResponse<int>>(StatusCodes.Status200OK);

        return group;
    }

    public static async Task<IResult> GetMyNotifications(
        [FromQuery] Guid? tenantId,
        [FromQuery] bool? isRead,
        [FromQuery] NotificationType? type,
        [FromQuery] int? pageNumber,
        [FromQuery] int? pageSize,
        IValidator<GetMyNotificationsQuery> validator,
        IMediator mediator)
    {
        var query = new GetMyNotificationsQuery(tenantId, isRead, type, pageNumber, pageSize);
        var validation = await validator.ValidateAsync(query);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(query);
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException)
        {
            return Results.Unauthorized();
        }
    }

    public static async Task<IResult> GetUnreadNotificationCount(
        [FromQuery] Guid? tenantId,
        IMediator mediator)
    {
        try
        {
            var result = await mediator.Send(new GetUnreadNotificationCountQuery(tenantId));
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException)
        {
            return Results.Unauthorized();
        }
    }

    public static async Task<IResult> MarkNotificationRead(
        Guid id,
        IValidator<MarkNotificationReadCommand> validator,
        IMediator mediator)
    {
        var command = new MarkNotificationReadCommand(id);
        var validation = await validator.ValidateAsync(command);
        if (!validation.IsValid)
        {
            return Results.ValidationProblem(validation.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result.Succeeded ? Results.Ok(result) : Results.NotFound(result);
        }
        catch (UnauthorizedAccessException)
        {
            return Results.Unauthorized();
        }
    }

    public static async Task<IResult> MarkAllNotificationsRead(
        [FromQuery] Guid? tenantId,
        IMediator mediator)
    {
        try
        {
            var result = await mediator.Send(new MarkAllNotificationsReadCommand(tenantId));
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException)
        {
            return Results.Unauthorized();
        }
    }
}
