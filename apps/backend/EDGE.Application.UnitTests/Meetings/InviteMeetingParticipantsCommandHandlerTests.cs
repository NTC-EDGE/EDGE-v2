using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Meetings.Commands.InviteMeetingParticipants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Meetings;

public class InviteMeetingParticipantsCommandHandlerTests
{
    private readonly Mock<IMeetingRepository> _meetingRepositoryMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<ITenantMemberRepository> _tenantMemberRepositoryMock = new();
    private readonly Mock<ITenantRepository> _tenantRepositoryMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserNotificationRepository> _userNotificationRepositoryMock = new();
    private readonly Mock<IMeetingNotificationService> _meetingNotificationServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly InviteMeetingParticipantsCommandHandler _handler;

    public InviteMeetingParticipantsCommandHandlerTests()
    {
        _handler = new InviteMeetingParticipantsCommandHandler(
            _meetingRepositoryMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _currentUserServiceMock.Object,
            _userNotificationRepositoryMock.Object,
            _meetingNotificationServiceMock.Object,
            _unitOfWorkMock.Object
        );
    }

    [Fact]
    public async Task Handle_ShouldInviteActiveTenantMemberOfficer()
    {
        var hostId = Guid.NewGuid();
        var inviteeId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var meetingCode = "edg-test1234";

        var hostUser = new User { Id = hostId, FirstName = "Host", LastName = "Officer", Email = "host@ntc.gov.ph" };
        var inviteeUser = new User { Id = inviteeId, FirstName = "Invitee", LastName = "Officer", Email = "invitee@ntc.gov.ph" };
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var staffRole = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        var meeting = new Meeting
        {
            Id = Guid.NewGuid(),
            MeetingCode = meetingCode,
            Title = "Regional Meeting",
            HostUserId = hostId,
            TenantId = tenantId
        };

        _currentUserServiceMock.Setup(s => s.UserId).Returns(hostId.ToString());
        _userRepositoryMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(hostUser);
        _meetingRepositoryMock.Setup(m => m.GetByCodeAsync(meetingCode, It.IsAny<CancellationToken>())).ReturnsAsync(meeting);
        _meetingRepositoryMock.Setup(m => m.GetAllParticipantsAsync(meeting.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<MeetingParticipant>());
        _tenantRepositoryMock.Setup(t => t.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Tenant> { tenant });
        _userRepositoryMock.Setup(u => u.GetByIdAsync(inviteeId, It.IsAny<CancellationToken>())).ReturnsAsync(inviteeUser);
        _tenantMemberRepositoryMock.Setup(t => t.GetMembersByUserAsync(hostId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = hostId, TenantId = tenantId, Tenant = tenant, Role = staffRole }
            });
        _tenantMemberRepositoryMock.Setup(t => t.GetMembersByUserAsync(inviteeId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = inviteeId, TenantId = tenantId, Tenant = tenant, Role = staffRole }
            });
        _meetingRepositoryMock.Setup(m => m.GetByIdAsync(meeting.Id, It.IsAny<CancellationToken>())).ReturnsAsync(meeting);

        var command = new InviteMeetingParticipantsCommand(meetingCode, new List<Guid> { inviteeId });
        var result = await _handler.Handle(command, CancellationToken.None);

        result.Should().NotBeNull();
        meeting.Participants.Should().ContainSingle(p => p.UserId == inviteeId && p.TenantId == tenantId);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldRejectNonTenantMemberOrClientUser_WhenInvitingToMeeting()
    {
        var hostId = Guid.NewGuid();
        var clientId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var meetingCode = "edg-rejectclient";

        var hostUser = new User { Id = hostId, FirstName = "Host", LastName = "Officer" };
        var clientUser = new User { Id = clientId, FirstName = "Client", LastName = "Applicant" };
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var meeting = new Meeting { Id = Guid.NewGuid(), MeetingCode = meetingCode, Title = "Regional Meeting", HostUserId = hostId, TenantId = tenantId };

        _currentUserServiceMock.Setup(s => s.UserId).Returns(hostId.ToString());
        _userRepositoryMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(hostUser);
        _meetingRepositoryMock.Setup(m => m.GetByCodeAsync(meetingCode, It.IsAny<CancellationToken>())).ReturnsAsync(meeting);
        _meetingRepositoryMock.Setup(m => m.GetAllParticipantsAsync(meeting.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<MeetingParticipant>());
        _tenantRepositoryMock.Setup(t => t.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Tenant> { tenant });
        _userRepositoryMock.Setup(u => u.GetByIdAsync(clientId, It.IsAny<CancellationToken>())).ReturnsAsync(clientUser);
        _tenantMemberRepositoryMock.Setup(t => t.GetMembersByUserAsync(hostId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = hostId, TenantId = tenantId, Tenant = tenant, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });
        _tenantMemberRepositoryMock.Setup(t => t.GetMembersByUserAsync(clientId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = clientId, TenantId = tenantId, Tenant = tenant, Role = new Role { Key = "applicant", Name = "Applicant" } }
            });

        var command = new InviteMeetingParticipantsCommand(meetingCode, new List<Guid> { clientId });
        var act = async () => await _handler.Handle(command, CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>();
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }
}
