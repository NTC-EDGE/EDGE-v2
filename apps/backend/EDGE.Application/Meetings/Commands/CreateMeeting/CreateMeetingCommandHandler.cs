using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Meetings.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Meetings.Commands.CreateMeeting;

public class CreateMeetingCommandHandler : IRequestHandler<CreateMeetingCommand, MeetingDto>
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

    public CreateMeetingCommandHandler(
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

    public async Task<MeetingDto> Handle(CreateMeetingCommand request, CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
        Guid? fallbackTenantId = allTenants.FirstOrDefault(t => t.IsActive)?.Id
            ?? allTenants.FirstOrDefault()?.Id;

        var userMemberships = await _tenantMemberRepository.GetMembersByUserAsync(currentUser.Id, cancellationToken);
        if (!TenantParticipantPolicyHelper.IsEligibleInternalOfficer(currentUser, userMemberships))
        {
            throw new UnauthorizedAccessException(TenantParticipantPolicyHelper.OfficerAccessRequiredMessage);
        }

        var callerEligibleMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(
            userMemberships,
            request.TenantId)
            ?? TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(currentUser.TenantMemberships, request.TenantId);

        var hostTenantId = (request.TenantId.HasValue && request.TenantId != Guid.Empty)
            ? request.TenantId
            : callerEligibleMembership?.TenantId
              ?? fallbackTenantId;

        var meetingCode = $"edg-{Guid.NewGuid().ToString()[..8]}";
        var now = DateTimeOffset.UtcNow;

        var meeting = new Meeting
        {
            Title = request.Title,
            Description = request.Description,
            MeetingCode = meetingCode,
            Scope = request.Scope,
            TenantId = hostTenantId,
            HostUserId = currentUser.Id,
            LinkedConversationId = request.LinkedConversationId,
            ScheduledStartTime = request.IsInstant ? now : request.ScheduledStartTime,
            ScheduledEndTime = request.ScheduledEndTime,
            ActualStartTime = request.IsInstant ? now : null,
            Status = request.IsInstant ? MeetingStatus.Live : MeetingStatus.Scheduled
        };

        meeting.Participants.Add(new MeetingParticipant
        {
            UserId = currentUser.Id,
            TenantId = hostTenantId ?? fallbackTenantId,
            Role = ParticipantRole.Owner,
            IsDeleted = false,
            IsDeletedBy = string.Empty
        });

        if (request.ParticipantUserIds != null)
        {
            foreach (var pUserId in request.ParticipantUserIds.Where(id => id != currentUser.Id && id != Guid.Empty).Distinct())
            {
                var pUser = await _userRepository.GetByIdAsync(pUserId, cancellationToken);
                if (pUser == null || pUser.IsDeleted)
                {
                    throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
                }

                var pMemberships = await _tenantMemberRepository.GetMembersByUserAsync(pUserId, cancellationToken);
                var eligibleMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(pMemberships, hostTenantId)
                    ?? TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(pUser.TenantMemberships, hostTenantId);

                if (eligibleMembership == null)
                {
                    throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
                }

                if (request.Scope == ConversationScope.IntraRegional &&
                    hostTenantId.HasValue &&
                    hostTenantId.Value != Guid.Empty &&
                    eligibleMembership.TenantId != hostTenantId.Value)
                {
                    throw new InvalidOperationException(
                        "Regional-only meetings can only invite officers from the same regional office. Switch Access Scope to Inter-Regional to invite other regions.");
                }

                meeting.Participants.Add(new MeetingParticipant
                {
                    UserId = pUserId,
                    TenantId = eligibleMembership.TenantId,
                    Role = ParticipantRole.Member,
                    IsDeleted = false,
                    IsDeletedBy = string.Empty
                });
            }
        }

        await _meetingRepository.AddMeetingAsync(meeting, cancellationToken);

        var formattedTime = meeting.ScheduledStartTime.ToString("MMM dd, yyyy 'at' hh:mm tt");
        var hostName = $"{currentUser.FirstName} {currentUser.LastName}".Trim();

        var notifications = meeting.Participants
            .Where(p => p.UserId != currentUser.Id)
            .Select(p => new UserNotification
            {
                UserId = p.UserId,
                TenantId = p.TenantId ?? hostTenantId,
                Type = NotificationType.MeetingInvite,
                Title = request.IsInstant ? $"Live Call: {meeting.Title}" : $"Meeting Scheduled: {meeting.Title}",
                Body = request.IsInstant
                    ? $"{hostName} started '{meeting.Title}'. Join now with code: {meeting.MeetingCode}."
                    : $"You have been invited by {hostName} to join '{meeting.Title}' scheduled on {formattedTime}. Meeting Code: {meeting.MeetingCode}.",
                ActionUrl = $"/meet?code={meeting.MeetingCode}",
                ReferenceId = meeting.MeetingCode,
                IsRead = false
            })
            .ToList();

        if (notifications.Any())
        {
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

        var created = await _meetingRepository.GetByIdAsync(meeting.Id, cancellationToken)
            ?? throw new InvalidOperationException($"Failed to retrieve meeting with ID {meeting.Id} after creation.");

        var dto = new MeetingDto
        {
            Id = created.Id,
            Title = created.Title,
            Description = created.Description,
            MeetingCode = created.MeetingCode,
            Scope = created.Scope,
            TenantId = created.TenantId,
            TenantName = created.Tenant?.Name,
            HostUserId = created.HostUserId,
            HostUserName = created.HostUser != null
                ? $"{created.HostUser.FirstName} {created.HostUser.LastName}".Trim()
                : hostName,
            LinkedConversationId = created.LinkedConversationId,
            ScheduledStartTime = created.ScheduledStartTime,
            ScheduledEndTime = created.ScheduledEndTime,
            ActualStartTime = created.ActualStartTime,
            ActualEndTime = created.ActualEndTime,
            Status = created.Status,
            Participants = created.Participants.Select(p => new MeetingParticipantDto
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

        if (request.RingParticipants)
        {
            var invitedUserIds = created.Participants.Where(p => p.UserId != currentUser.Id).Select(p => p.UserId).ToList();
            if (invitedUserIds.Any())
            {
                await _meetingNotificationService.NotifyIncomingCallAsync(dto, invitedUserIds, cancellationToken);
            }
        }

        return dto;
    }
}
