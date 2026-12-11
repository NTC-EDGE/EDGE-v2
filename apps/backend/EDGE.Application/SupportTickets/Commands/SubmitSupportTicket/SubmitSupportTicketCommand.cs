using System;
using MediatR;
using EDGE.Application.SupportTickets.DTOs;

namespace EDGE.Application.SupportTickets.Commands.SubmitSupportTicket;

public record SubmitSupportTicketCommand(
    string Category,
    string Priority,
    string Subject,
    string Description,
    string? AffectedModule = null,
    string? ReporterRole = null,
    Guid? TenantId = null
) : IRequest<SupportTicketDto>;
