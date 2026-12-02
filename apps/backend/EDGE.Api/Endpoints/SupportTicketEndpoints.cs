using System;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.SupportTickets.Commands.SubmitSupportTicket;
using EDGE.Application.SupportTickets.Commands.UpdateSupportTicketStatus;
using EDGE.Application.SupportTickets.Queries.GetMySupportTickets;
using EDGE.Application.SupportTickets.Queries.GetSupportTickets;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;

namespace EDGE.Api.Endpoints;

public static class SupportTicketEndpoints
{
    public static RouteGroupBuilder MapSupportTicketEndpoints(this RouteGroupBuilder group)
    {
        var tickets = group.MapGroup("support-tickets")
            .WithTags("SupportTickets");

        tickets.MapPost("/", SubmitSupportTicket)
            .RequireAuthorization()
            .WithName("SubmitSupportTicket")
            .WithSummary("Submit a technical support ticket to NTC Central IT")
            .WithDescription("Submits a support ticket for the authenticated staff member and returns the assigned ticket reference number.");

        tickets.MapGet("/me", GetMySupportTickets)
            .RequireAuthorization()
            .WithName("GetMySupportTickets")
            .WithSummary("Get current user's submitted support tickets")
            .WithDescription("Retrieves all technical support tickets submitted by the currently authenticated user.");

        tickets.MapGet("/", GetSupportTickets)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SupportDiagnostics))
            .WithName("GetSupportTickets")
            .WithSummary("List all technical support tickets")
            .WithDescription("Retrieves all submitted technical support tickets with optional tenant, status, priority, and keyword filters.");

        tickets.MapPatch("/{id:guid}/status", UpdateSupportTicketStatus)
            .RequireAuthorization(new HasPermissionAttribute(Permissions.SupportDiagnostics))
            .WithName("UpdateSupportTicketStatus")
            .WithSummary("Update support ticket status and resolution notes")
            .WithDescription("Allows Tech Support and Super Admins to update a support ticket status and record resolution notes.");

        return group;
    }

    public static async Task<IResult> SubmitSupportTicket(
        [FromBody] SubmitSupportTicketCommand command,
        IValidator<SubmitSupportTicketCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command, cancellationToken);
            return Results.Created($"/api/v2/support-tickets/{result.Id}", new { succeeded = true, data = result });
        }
        catch (UnauthorizedAccessException ex)
        {
            return Results.Json(new { succeeded = false, message = ex.Message }, statusCode: StatusCodes.Status401Unauthorized);
        }
    }

    public static async Task<IResult> GetMySupportTickets(
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(new GetMySupportTicketsQuery(), cancellationToken);
        return Results.Ok(new { succeeded = true, data = result });
    }

    public static async Task<IResult> GetSupportTickets(
        [FromQuery] Guid? tenantId,
        [FromQuery] string? status,
        [FromQuery] string? priority,
        [FromQuery] string? search,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var result = await mediator.Send(
            new GetSupportTicketsQuery(tenantId, status, priority, search),
            cancellationToken);
        return Results.Ok(new { succeeded = true, data = result });
    }

    public static async Task<IResult> UpdateSupportTicketStatus(
        Guid id,
        [FromBody] UpdateSupportTicketStatusBody body,
        IValidator<UpdateSupportTicketStatusCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new UpdateSupportTicketStatusCommand(id, body.Status, body.ResolutionNotes);
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        if (result == null)
        {
            return Results.NotFound(new { succeeded = false, message = "Support ticket not found." });
        }

        return Results.Ok(new { succeeded = true, data = result });
    }
}

public record UpdateSupportTicketStatusBody(string Status, string? ResolutionNotes = null);
