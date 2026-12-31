using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SupportTickets.DTOs;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.SupportTickets.Commands.SubmitSupportTicket;

public class SubmitSupportTicketCommandHandler : IRequestHandler<SubmitSupportTicketCommand, SupportTicketDto>
{
    private readonly ISupportTicketRepository _ticketRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public SubmitSupportTicketCommandHandler(
        ISupportTicketRepository ticketRepository,
        IUserRepository userRepository,
        ITenantRepository tenantRepository,
        ICurrentUserService currentUserService,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _ticketRepository = ticketRepository;
        _userRepository = userRepository;
        _tenantRepository = tenantRepository;
        _currentUserService = currentUserService;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<SupportTicketDto> Handle(SubmitSupportTicketCommand request, CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (currentUser == null)
        {
            throw new UnauthorizedAccessException("Authenticated user profile could not be resolved.");
        }

        var resolvedTenantId = request.TenantId ?? _tenantContextService.TenantId;
        Tenant? targetTenant = null;
        if (resolvedTenantId.HasValue && resolvedTenantId.Value != Guid.Empty)
        {
            targetTenant = await _tenantRepository.GetByIdAsync(resolvedTenantId.Value, cancellationToken);
        }

        var canonicalCategory = SubmitSupportTicketCommandValidator.AllowedCategories
            .FirstOrDefault(c => string.Equals(c, request.Category.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? "General Troubleshooting";

        var canonicalPriority = SubmitSupportTicketCommandValidator.AllowedPriorities
            .FirstOrDefault(p => string.Equals(p, request.Priority.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? "Medium";

        var fullName = string.Join(" ", new[] { currentUser.FirstName, currentUser.LastName }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
        if (string.IsNullOrWhiteSpace(fullName))
        {
            fullName = currentUser.Email;
        }

        var now = DateTime.UtcNow;
        var ticketSuffix = Guid.NewGuid().ToString("N")[..6].ToUpperInvariant();
        var ticketNumber = $"TKT-{now:yyyy}-{ticketSuffix}";

        var ticket = new SupportTicket
        {
            TicketNumber = ticketNumber,
            UserId = currentUser.Id,
            TenantId = targetTenant?.Id ?? (resolvedTenantId.HasValue && resolvedTenantId.Value != Guid.Empty ? resolvedTenantId : null),
            ReporterName = fullName,
            ReporterEmail = currentUser.Email,
            ReporterRole = string.IsNullOrWhiteSpace(request.ReporterRole) ? null : request.ReporterRole.Trim(),
            Category = canonicalCategory,
            Priority = canonicalPriority,
            AffectedModule = string.IsNullOrWhiteSpace(request.AffectedModule) ? null : request.AffectedModule.Trim(),
            Subject = request.Subject.Trim(),
            Description = request.Description.Trim(),
            Status = "Open",
        };

        await _ticketRepository.AddAsync(ticket, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_notificationDispatcher != null)
        {
            await _notificationDispatcher.DispatchToSuperAdminsAsync(
                tenantId: ticket.TenantId,
                type: EDGE.Domain.Enums.NotificationType.SupportTicketUpdate,
                title: $"New Support Ticket ({ticket.TicketNumber})",
                body: $"{ticket.ReporterName} ({ticket.Priority}): {ticket.Subject}",
                actionUrl: "/support-users",
                referenceId: ticket.Id.ToString(),
                soundEvent: NotificationSoundEvents.General,
                excludeUserId: currentUser.Id,
                cancellationToken: cancellationToken);
        }

        return SupportTicketDto.FromEntity(ticket, targetTenant);
    }
}
