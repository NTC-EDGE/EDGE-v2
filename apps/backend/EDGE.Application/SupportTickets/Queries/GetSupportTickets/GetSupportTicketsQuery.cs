using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SupportTickets.DTOs;

namespace EDGE.Application.SupportTickets.Queries.GetSupportTickets;

public record GetSupportTicketsQuery(
    Guid? TenantId = null,
    string? Status = null,
    string? Priority = null,
    string? Search = null
) : IRequest<List<SupportTicketDto>>;

public class GetSupportTicketsQueryHandler : IRequestHandler<GetSupportTicketsQuery, List<SupportTicketDto>>
{
    private readonly ISupportTicketRepository _ticketRepository;

    public GetSupportTicketsQueryHandler(ISupportTicketRepository ticketRepository)
    {
        _ticketRepository = ticketRepository;
    }

    public async Task<List<SupportTicketDto>> Handle(GetSupportTicketsQuery request, CancellationToken cancellationToken)
    {
        var tickets = await _ticketRepository.GetAllAsync(
            request.TenantId,
            request.Status,
            request.Priority,
            request.Search,
            cancellationToken);

        return tickets.Select(t => SupportTicketDto.FromEntity(t)).ToList();
    }
}
