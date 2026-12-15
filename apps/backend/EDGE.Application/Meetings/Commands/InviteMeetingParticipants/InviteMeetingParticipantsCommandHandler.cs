using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Meetings.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Meetings.Commands.InviteMeetingParticipants;

public class InviteMeetingParticipantsCommandHandler : IRequestHandler<InviteMeetingParticipantsCommand, MeetingDto>
{
    private readonly IMeetingRepository _meetingRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserNotificationRepository _userNotificationRepository;
    private readonly IMeetingNotificationService _meetingNotificationService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IInAppNotificationDispatcher? _notificationDispatcher;

    public InviteMeetingParticipantsCommandHandler(
        IMeetingRepository meetingRepository,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ITenantRepository tenantRepository,
        ICurrentUserService currentUserService,
        IUserNotificationRepository userNotificationRepository,
        IMeetingNotificationService meetingNotificationService,
        IUnitOfWork unitOfWork,
        IInAppNotificationDispatcher? notificationDispatcher = null)
    {
        _meetingRepository = meetingRepository;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantRepository = tenantRepository;
        _currentUserService = currentUserService;
        _userNotificationRepository = userNotificationRepository;
        _meetingNotificationService = meetingNotificationService;
        _unitOfWork = unitOfWork;
        _notificationDispatcher = notificationDispatcher;
    }

    public async Task<MeetingDto> Handle(InviteMeetingParticipantsCommand request, CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var callerMemberships = await _tenantMemberRepository.GetMembersByUserAsync(currentUser.Id, cancellationToken);
        if (!TenantParticipantPolicyHelper.IsEligibleInternalOfficer(currentUser, callerMemberships))
        {
            throw new UnauthorizedAccessException(TenantParticipantPolicyHelper.OfficerAccessRequiredMessage);
        }

        var hostName = $"{currentUser.FirstName} {currentUser.LastName}".Trim();

        var meeting = await _meetingRepository.GetByCodeAsync(request.MeetingCode, cancellationToken)
            ?? throw new KeyNotFoundException($"Meeting with code '{request.MeetingCode}' was not found.");

        var isHost = meeting.HostUserId == currentUser.Id;
        var callerParticipant = meeting.Participants.FirstOrDefault(p => p.UserId == currentUser.Id && !p.IsDeleted);
        var isAdmin = callerParticipant != null && (callerParticipant.Role == ParticipantRole.Owner || callerParticipant.Role == ParticipantRole.Admin);
        var isParticipant = callerParticipant != null;

        if (!isHost && !isAdmin && !isParticipant && !currentUser.IsSuperAdmin)
        {
            throw new UnauthorizedAccessException("Only authorized meeting members or hosts can invite new participants.");
        }

        var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
        Guid? fallbackTenantId = allTenants.FirstOrDefault(t => t.IsActive)?.Id
            ?? allTenants.FirstOrDefault()?.Id;

        if (!meeting.TenantId.HasValue || meeting.TenantId.Value == Guid.Empty)
        {
            meeting.TenantId = fallbackTenantId;
        }

        var allParticipants = await _meetingRepository.GetAllParticipantsAsync(meeting.Id, cancellationToken);
        var activeUserIds = allParticipants.Where(p => !p.IsDeleted).Select(p => p.UserId).ToHashSet();
        var newlyInvitedUserIds = new List<(Guid UserId, Guid? TenantId)>();

        foreach (var userId in request.UserIds.Where(id => id != Guid.Empty && !activeUserIds.Contains(id)))
        {
            var pUser = await _userRepository.GetByIdAsync(userId, cancellationToken);
            if (pUser == null || pUser.IsDeleted)
            {
                throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
            }

            var pMemberships = await _tenantMemberRepository.GetMembersByUserAsync(userId, cancellationToken);
            var eligibleMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(pMemberships, meeting.TenantId)
                ?? TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(pUser.TenantMemberships, meeting.TenantId);

            if (eligibleMembership == null)
            {
                throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
            }

            if (meeting.Scope == ConversationScope.IntraRegional &&
                meeting.TenantId.HasValue &&
                meeting.TenantId.Value != Guid.Empty &&
                eligibleMembership.TenantId != meeting.TenantId.Value)
            {
                throw new InvalidOperationException(
                    "Regional-only meetings can only invite officers from the same regional office.");
            }

            var participantTenantId = eligibleMembership.TenantId;

            var existingParticipant = allParticipants.FirstOrDefault(p => p.UserId == userId);
            if (existingParticipant != null)
            {
                existingParticipant.IsDeleted = false;
                existingParticipant.IsDeletedBy = string.Empty;
                existingParticipant.TenantId = participantTenantId;
                existingParticipant.Role = ParticipantRole.Member;
                existingParticipant.JoinedAt = null;
                existingParticipant.LeftAt = null;
            }
            else
            {
                meeting.Participants.Add(new MeetingParticipant
                {
                    MeetingId = meeting.Id,
                    UserId = userId,
                    TenantId = participantTenantId,
                    Role = ParticipantRole.Member,
                    IsDeleted = false,
                    IsDeletedBy = string.Empty
                });
            }

            newlyInvitedUserIds.Add((userId, participantTenantId));
        }

        var notifications = new System.Collections.Generic.List<UserNotification>();
        if (newlyInvitedUserIds.Any())
        {
            var formattedTime = meeting.ScheduledStartTime.ToString("MMM dd, yyyy 'at' hh:mm tt");

            notifications = newlyInvitedUserIds.Select(item => new UserNotification
            {
                UserId = item.UserId,
                TenantId = item.TenantId ?? meeting.TenantId ?? fallbackTenantId,
                Type = NotificationType.MeetingInvite,
                Title = $"Meeting Invitation: {meeting.Title}",
                Body = $"You have been invited by {hostName} to join '{meeting.Title}' scheduled on {formattedTime}. Meeting Code: {meeting.MeetingCode}.",
                ActionUrl = $"/meet?code={meeting.MeetingCode}",
                ReferenceId = meeting.MeetingCode,
                IsRead = false
            }).ToList();

            await _userNotificationRepository.CreateNotificationsAsync(notifications, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_notificationDispatcher != null && notifications.Any())
        {
            foreach (var n in notifications)
            {
                await _notificationDispatcher.PushExistingNotificationAsync(
                    n.UserId,
                    new RealtimeNotificationPayload(
                        Id: n.Id,
                        Type: n.Type,
                        TypeName: n.Type.ToString(),
                        Title: n.Title,
                        Body: n.Body,
                        ActionUrl: n.ActionUrl,
                        ReferenceId: n.ReferenceId,
                        TenantId: n.TenantId,
                        TargetRole: null,
                        SoundEvent: NotificationSoundEvents.General,
                        IsRead: false,
                        CreatedAt: n.CreatedAt
                    ),
                    cancellationToken);
            }
        }

        var updated = await _meetingRepository.GetByIdAsync(meeting.Id, cancellationToken)
            ?? throw new InvalidOperationException($"Failed to retrieve meeting with ID {meeting.Id} after inviting participants.");

        var dto = new MeetingDto
        {
            Id = updated.Id,
            Title = updated.Title,
            Description = updated.Description,
            MeetingCode = updated.MeetingCode,
            Scope = updated.Scope,
            TenantId = updated.TenantId,
            TenantName = updated.Tenant?.Name,
            HostUserId = updated.HostUserId,
            HostUserName = updated.HostUser != null
                ? $"{updated.HostUser.FirstName} {updated.HostUser.LastName}".Trim()
                : hostName,
            LinkedConversationId = updated.LinkedConversationId,
            ScheduledStartTime = updated.ScheduledStartTime,
            ScheduledEndTime = updated.ScheduledEndTime,
            ActualStartTime = updated.ActualStartTime,
            ActualEndTime = updated.ActualEndTime,
            Status = updated.Status,
            Participants = updated.Participants.Select(p => new MeetingParticipantDto
            {
                UserId = p.UserId,
                FullName = p.User != null ? $"{p.User.FirstName} {p.User.LastName}".Trim() : string.Empty,
                Email = p.User?.Email ?? string.Empty,
                AvatarUrl = p.User?.ProfilePicture,
                Role = p.Role,
                IsHandRaised = p.IsHandRaised,
                HandRaiseQueuePosition = p.HandRaiseQueuePosition,
                IsMutedByHost = p.IsMutedByHost,
                IsSpotlighted = p.IsSpotlighted
            }).ToList()
        };

        var shouldRing = request.RingNewParticipants || updated.Status == MeetingStatus.Live;
        var newlyAddedIds = newlyInvitedUserIds.Select(x => x.UserId).Distinct().ToList();
        if (shouldRing && newlyAddedIds.Any())
        {
            await _meetingNotificationService.NotifyIncomingCallAsync(dto, newlyAddedIds, cancellationToken);
        }

        return dto;
    }
}
