using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SupportTickets.DTOs;

namespace EDGE.Application.SupportTickets.Queries.GetMySupportTickets;

public record GetMySupportTicketsQuery() : IRequest<List<SupportTicketDto>>;

public class GetMySupportTicketsQueryHandler : IRequestHandler<GetMySupportTicketsQuery, List<SupportTicketDto>>
{
    private readonly ISupportTicketRepository _ticketRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;

    public GetMySupportTicketsQueryHandler(
        ISupportTicketRepository ticketRepository,
        IUserRepository userRepository,
        ICurrentUserService currentUserService)
    {
        _ticketRepository = ticketRepository;
        _userRepository = userRepository;
        _currentUserService = currentUserService;
    }

    public async Task<List<SupportTicketDto>> Handle(GetMySupportTicketsQuery request, CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (currentUser == null)
        {
            return new List<SupportTicketDto>();
        }

        var tickets = await _ticketRepository.GetByUserIdAsync(currentUser.Id, cancellationToken);
        return tickets.Select(t => SupportTicketDto.FromEntity(t)).ToList();
    }
}
