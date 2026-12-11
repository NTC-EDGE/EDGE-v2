using System;
using MediatR;
using EDGE.Application.SupportTickets.DTOs;

namespace EDGE.Application.SupportTickets.Commands.UpdateSupportTicketStatus;

public record UpdateSupportTicketStatusCommand(
    Guid Id,
    string Status,
    string? ResolutionNotes = null
) : IRequest<SupportTicketDto?>;
