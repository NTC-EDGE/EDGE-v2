using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SupportTickets.DTOs;

namespace EDGE.Application.SupportTickets.Commands.UpdateSupportTicketStatus;

public class UpdateSupportTicketStatusCommandHandler : IRequestHandler<UpdateSupportTicketStatusCommand, SupportTicketDto?>
{
    private readonly ISupportTicketRepository _ticketRepository;
    private readonly IUserRepository _userRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;

    public UpdateSupportTicketStatusCommandHandler(
        ISupportTicketRepository ticketRepository,
        IUserRepository userRepository,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork)
    {
        _ticketRepository = ticketRepository;
        _userRepository = userRepository;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
    }

    public async Task<SupportTicketDto?> Handle(UpdateSupportTicketStatusCommand request, CancellationToken cancellationToken)
    {
        var ticket = await _ticketRepository.GetByIdAsync(request.Id, cancellationToken);
        if (ticket == null)
        {
            return null;
        }

        var canonicalStatus = UpdateSupportTicketStatusCommandValidator.AllowedStatuses
            .FirstOrDefault(s => string.Equals(s, request.Status.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? "Open";

        ticket.Status = canonicalStatus;
        if (request.ResolutionNotes != null)
        {
            var trimmed = request.ResolutionNotes.Trim();
            ticket.ResolutionNotes = trimmed.Length > 0 ? trimmed : null;
        }

        if (canonicalStatus is "Resolved" or "Closed")
        {
            var resolver = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
            ticket.ResolvedByUserId = resolver?.Id;
            ticket.ResolvedAt ??= DateTime.UtcNow;
        }
        else
        {
            ticket.ResolvedAt = null;
            ticket.ResolvedByUserId = null;
        }

        _ticketRepository.Update(ticket);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return SupportTicketDto.FromEntity(ticket);
    }
}
