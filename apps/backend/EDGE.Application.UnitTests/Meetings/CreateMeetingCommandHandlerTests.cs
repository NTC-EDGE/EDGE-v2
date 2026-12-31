using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Meetings.Commands.CreateMeeting;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Meetings;

public class CreateMeetingCommandHandlerTests
{
    private readonly Mock<IMeetingRepository> _meetingRepositoryMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<ITenantMemberRepository> _tenantMemberRepositoryMock = new();
    private readonly Mock<ITenantRepository> _tenantRepositoryMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserNotificationRepository> _userNotificationRepositoryMock = new();
    private readonly Mock<IMeetingNotificationService> _meetingNotificationServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();

    private readonly CreateMeetingCommandHandler _handler;

    public CreateMeetingCommandHandlerTests()
    {
        _handler = new CreateMeetingCommandHandler(
            _meetingRepositoryMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _currentUserServiceMock.Object,
            _userNotificationRepositoryMock.Object,
            _meetingNotificationServiceMock.Object,
            _unitOfWorkMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldThrowUnauthorizedAccessException_WhenCurrentUserNotResolved()
    {
        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var command = new CreateMeetingCommand(
            Title: "Test Meeting",
            Description: null,
            Scope: ConversationScope.IntraRegional,
            TenantId: null,
            ScheduledStartTime: DateTimeOffset.UtcNow,
            ScheduledEndTime: null);

        var act = async () => await _handler.Handle(command, CancellationToken.None);

        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task Handle_ShouldCreateMeetingWithActiveTenantMemberParticipants()
    {
        var currentUserId = Guid.NewGuid();
        var inviteeId = Guid.NewGuid();
        var activeTenantId = Guid.NewGuid();

        var currentUser = new User { Id = currentUserId, FirstName = "Host", LastName = "User", Email = "host@test.com" };
        var inviteeUser = new User { Id = inviteeId, FirstName = "Staff", LastName = "User", Email = "staff@test.com" };

        var tenant = new Tenant { Id = activeTenantId, Name = "Region I", IsActive = true };
        var staffRole = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(currentUser);

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(inviteeId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(inviteeUser);

        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { tenant });

        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(currentUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = currentUserId, TenantId = activeTenantId, Tenant = tenant, Role = staffRole }
            });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(inviteeId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = inviteeId, TenantId = activeTenantId, Tenant = tenant, Role = staffRole }
            });

        Meeting? savedMeeting = null;
        _meetingRepositoryMock
            .Setup(r => r.AddMeetingAsync(It.IsAny<Meeting>(), It.IsAny<CancellationToken>()))
            .Callback<Meeting, CancellationToken>((m, _) => savedMeeting = m)
            .ReturnsAsync((Meeting m, CancellationToken _) => m);

        _meetingRepositoryMock
            .Setup(r => r.GetByIdAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => savedMeeting);

        var command = new CreateMeetingCommand(
            Title: "Coordination Meeting",
            Description: "Discussion notes",
            Scope: ConversationScope.IntraRegional,
            TenantId: null,
            ScheduledStartTime: DateTimeOffset.UtcNow,
            ScheduledEndTime: DateTimeOffset.UtcNow.AddHours(1),
            ParticipantUserIds: new List<Guid> { inviteeId });

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Should().NotBeNull();
        result.Title.Should().Be("Coordination Meeting");
        savedMeeting.Should().NotBeNull();
        savedMeeting!.Participants.Should().HaveCount(2);
        savedMeeting.Participants.Should().Contain(p => p.UserId == currentUserId && p.Role == ParticipantRole.Owner);
        savedMeeting.Participants.Should().Contain(p => p.UserId == inviteeId && p.Role == ParticipantRole.Member);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldRejectClientParticipant_WhenCreatingMeeting()
    {
        var currentUserId = Guid.NewGuid();
        var clientId = Guid.NewGuid();
        var activeTenantId = Guid.NewGuid();

        var currentUser = new User { Id = currentUserId, FirstName = "Host", LastName = "Officer" };
        var clientUser = new User { Id = clientId, FirstName = "Client", LastName = "User" };
        var tenant = new Tenant { Id = activeTenantId, Name = "Region I", IsActive = true };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(currentUser);
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(clientId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(clientUser);
        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { tenant });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(currentUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = currentUserId, TenantId = activeTenantId, Tenant = tenant, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(clientId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>());

        var command = new CreateMeetingCommand(
            Title: "Coordination Meeting",
            Description: null,
            Scope: ConversationScope.IntraRegional,
            TenantId: activeTenantId,
            ScheduledStartTime: DateTimeOffset.UtcNow,
            ScheduledEndTime: DateTimeOffset.UtcNow.AddHours(1),
            ParticipantUserIds: new List<Guid> { clientId });

        var act = async () => await _handler.Handle(command, CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>();
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldRejectCrossRegionParticipant_WhenScopeIsIntraRegional()
    {
        var currentUserId = Guid.NewGuid();
        var otherRegionOfficerId = Guid.NewGuid();
        var regionOneId = Guid.NewGuid();
        var regionTwoId = Guid.NewGuid();

        var currentUser = new User { Id = currentUserId, FirstName = "Host", LastName = "Officer" };
        var otherUser = new User { Id = otherRegionOfficerId, FirstName = "Other", LastName = "Accountant" };
        var regionOne = new Tenant { Id = regionOneId, Name = "Region I", Code = "R1", IsActive = true };
        var regionTwo = new Tenant { Id = regionTwoId, Name = "Region II", Code = "R2", IsActive = true };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(currentUser);
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(otherRegionOfficerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(otherUser);
        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { regionOne, regionTwo });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(currentUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = currentUserId, TenantId = regionOneId, Tenant = regionOne, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(otherRegionOfficerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = otherRegionOfficerId, TenantId = regionTwoId, Tenant = regionTwo, Role = new Role { Key = "accountant", Name = "Accountant" } }
            });

        var command = new CreateMeetingCommand(
            Title: "Regional Only Sync",
            Description: null,
            Scope: ConversationScope.IntraRegional,
            TenantId: regionOneId,
            ScheduledStartTime: DateTimeOffset.UtcNow,
            ScheduledEndTime: DateTimeOffset.UtcNow.AddHours(1),
            ParticipantUserIds: new List<Guid> { otherRegionOfficerId });

        var act = async () => await _handler.Handle(command, CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*same regional office*");
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldAllowCrossRegionParticipant_WhenScopeIsInterRegional()
    {
        var currentUserId = Guid.NewGuid();
        var otherRegionOfficerId = Guid.NewGuid();
        var regionOneId = Guid.NewGuid();
        var regionTwoId = Guid.NewGuid();

        var currentUser = new User { Id = currentUserId, FirstName = "Host", LastName = "Officer" };
        var otherUser = new User { Id = otherRegionOfficerId, FirstName = "Other", LastName = "RD" };
        var regionOne = new Tenant { Id = regionOneId, Name = "Region I", Code = "R1", IsActive = true };
        var regionTwo = new Tenant { Id = regionTwoId, Name = "Region II", Code = "R2", IsActive = true };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(currentUser);
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(otherRegionOfficerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(otherUser);
        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { regionOne, regionTwo });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(currentUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = currentUserId, TenantId = regionOneId, Tenant = regionOne, Role = new Role { Key = "cashier", Name = "Cashier" } }
            });
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(otherRegionOfficerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = otherRegionOfficerId, TenantId = regionTwoId, Tenant = regionTwo, Role = new Role { Key = "regional_director", Name = "Regional Director" } }
            });

        Meeting? savedMeeting = null;
        _meetingRepositoryMock
            .Setup(r => r.AddMeetingAsync(It.IsAny<Meeting>(), It.IsAny<CancellationToken>()))
            .Callback<Meeting, CancellationToken>((m, _) => savedMeeting = m)
            .ReturnsAsync((Meeting m, CancellationToken _) => m);
        _meetingRepositoryMock
            .Setup(r => r.GetByIdAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => savedMeeting);

        var command = new CreateMeetingCommand(
            Title: "Inter-Regional RD Briefing",
            Description: null,
            Scope: ConversationScope.InterRegional,
            TenantId: regionOneId,
            ScheduledStartTime: DateTimeOffset.UtcNow,
            ScheduledEndTime: DateTimeOffset.UtcNow.AddHours(1),
            ParticipantUserIds: new List<Guid> { otherRegionOfficerId });

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Should().NotBeNull();
        result.Scope.Should().Be(ConversationScope.InterRegional);
        savedMeeting!.Participants.Should().Contain(p => p.UserId == otherRegionOfficerId && p.TenantId == regionTwoId);
    }
}
