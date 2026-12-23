using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Conversations.Commands.CreateConversation;

public class CreateConversationCommandHandler : IRequestHandler<CreateConversationCommand, ConversationDto>
{
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IChatNotificationService _chatNotificationService;
    private readonly IUnitOfWork _unitOfWork;

    public CreateConversationCommandHandler(
        IConversationRepository conversationRepository,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ITenantRepository tenantRepository,
        ICurrentUserService currentUserService,
        IChatNotificationService chatNotificationService,
        IUnitOfWork unitOfWork)
    {
        _conversationRepository = conversationRepository;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantRepository = tenantRepository;
        _currentUserService = currentUserService;
        _chatNotificationService = chatNotificationService;
        _unitOfWork = unitOfWork;
    }

    public async Task<ConversationDto> Handle(CreateConversationCommand request, CancellationToken cancellationToken)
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

        var defaultTenantId = (request.TenantId.HasValue && request.TenantId != Guid.Empty)
            ? request.TenantId
            : callerEligibleMembership?.TenantId
              ?? fallbackTenantId;

        var allUserIds = new HashSet<Guid>(request.ParticipantUserIds.Where(id => id != Guid.Empty)) { currentUser.Id };

        var conversation = new Conversation
        {
            Title = request.Title,
            Description = request.Description,
            Type = request.Type,
            Scope = request.Scope,
            TenantId = defaultTenantId
        };

        foreach (var userId in allUserIds)
        {
            if (userId == currentUser.Id)
            {
                var ownerTenantId = callerEligibleMembership?.TenantId ?? defaultTenantId ?? fallbackTenantId;
                conversation.Participants.Add(new ConversationParticipant
                {
                    UserId = currentUser.Id,
                    TenantId = ownerTenantId,
                    Role = ParticipantRole.Owner,
                    IsDeleted = false,
                    IsDeletedBy = string.Empty
                });
                continue;
            }

            var pUser = await _userRepository.GetByIdAsync(userId, cancellationToken);
            if (pUser == null || pUser.IsDeleted)
            {
                throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
            }

            var memberships = await _tenantMemberRepository.GetMembersByUserAsync(userId, cancellationToken);
            var eligibleMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(memberships, defaultTenantId)
                ?? TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(pUser.TenantMemberships, defaultTenantId);

            if (eligibleMembership == null)
            {
                throw new InvalidOperationException(TenantParticipantPolicyHelper.NonMemberParticipantRejectedMessage);
            }

            conversation.Participants.Add(new ConversationParticipant
            {
                UserId = userId,
                TenantId = eligibleMembership.TenantId,
                Role = ParticipantRole.Member,
                IsDeleted = false,
                IsDeletedBy = string.Empty
            });
        }

        // If participants span across multiple distinct tenants, mark scope as InterRegional
        var distinctParticipantTenants = conversation.Participants
            .Where(p => p.TenantId.HasValue && p.TenantId.Value != Guid.Empty)
            .Select(p => p.TenantId!.Value)
            .Distinct()
            .ToList();

        if (distinctParticipantTenants.Count > 1 && conversation.Scope != ConversationScope.InterRegional)
        {
            conversation.Scope = ConversationScope.InterRegional;
        }

        // Prevent duplicate 1-on-1 Direct chat threads (Row 97): reuse existing thread if one already exists
        if (request.Type == ConversationType.Direct && allUserIds.Count == 2)
        {
            var existingConvs = await _conversationRepository.GetUserConversationsAsync(currentUser.Id, null, null, cancellationToken);
            var existingDirect = existingConvs?
                .Where(c => !c.IsDeleted && c.Type == ConversationType.Direct)
                .OrderByDescending(c => c.LastMessageAt ?? c.CreatedAt)
                .FirstOrDefault(c =>
                {
                    var participantIds = c.Participants
                        .Where(p => !p.IsDeleted && !p.HasLeft)
                        .Select(p => p.UserId)
                        .ToHashSet();
                    return participantIds.Count == allUserIds.Count && participantIds.SetEquals(allUserIds);
                });

            if (existingDirect != null)
            {
                var hydratedExisting = await _conversationRepository.GetByIdAsync(existingDirect.Id, cancellationToken) ?? existingDirect;
                return new ConversationDto
                {
                    Id = hydratedExisting.Id,
                    Title = hydratedExisting.Title,
                    Description = hydratedExisting.Description,
                    Type = hydratedExisting.Type,
                    Scope = hydratedExisting.Scope,
                    TenantId = hydratedExisting.TenantId,
                    TenantName = hydratedExisting.Tenant?.Name,
                    LastMessageAt = hydratedExisting.LastMessageAt,
                    LastMessagePreview = hydratedExisting.LastMessagePreview,
                    Participants = hydratedExisting.Participants.Select(p => new ConversationParticipantDto
                    {
                        UserId = p.UserId,
                        FullName = $"{p.User?.FirstName} {p.User?.LastName}".Trim(),
                        Email = p.User?.Email ?? string.Empty,
                        AvatarUrl = p.User?.ProfilePicture,
                        TenantId = p.TenantId,
                        TenantName = p.Tenant?.Name ?? string.Empty,
                        Role = p.Role,
                        IsMuted = p.IsMuted,
                        LastReadAt = p.LastReadAt
                    }).ToList()
                };
            }
        }

        await _conversationRepository.AddConversationAsync(conversation, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var created = await _conversationRepository.GetByIdAsync(conversation.Id, cancellationToken);
        var dto = new ConversationDto
        {
            Id = created!.Id,
            Title = created.Title,
            Description = created.Description,
            Type = created.Type,
            Scope = created.Scope,
            TenantId = created.TenantId,
            TenantName = created.Tenant?.Name,
            LastMessageAt = created.LastMessageAt,
            LastMessagePreview = created.LastMessagePreview,
            Participants = created.Participants.Select(p => new ConversationParticipantDto
            {
                UserId = p.UserId,
                FullName = $"{p.User?.FirstName} {p.User?.LastName}".Trim(),
                Email = p.User?.Email ?? string.Empty,
                AvatarUrl = p.User?.ProfilePicture,
                TenantId = p.TenantId,
                TenantName = p.Tenant?.Name ?? string.Empty,
                Role = p.Role,
                IsMuted = p.IsMuted,
                LastReadAt = p.LastReadAt
            }).ToList()
        };

        var participantUserIds = created.Participants.Where(p => !p.HasLeft).Select(p => p.UserId).ToList();
        await _chatNotificationService.NotifyConversationUpdatedAsync(created.Id, participantUserIds, cancellationToken);

        return dto;
    }
}
