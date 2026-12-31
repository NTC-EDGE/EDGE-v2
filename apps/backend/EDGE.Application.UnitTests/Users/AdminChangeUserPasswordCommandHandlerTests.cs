using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.ChangeUserPassword;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.Users;

public class AdminChangeUserPasswordCommandHandlerTests
{
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<IClerkUserService> _clerkUserServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ILogger<AdminChangeUserPasswordCommandHandler>> _loggerMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserAuthorizationService> _authServiceMock = new();
    private readonly Mock<ITenantContextService> _tenantContextServiceMock = new();
    private readonly Mock<ITenantMemberRepository> _memberRepositoryMock = new();
    private readonly Mock<IUserActivityService> _activityServiceMock = new();
    private readonly AdminChangeUserPasswordCommandHandler _handler;

    public AdminChangeUserPasswordCommandHandlerTests()
    {
        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _currentUserServiceMock.Setup(c => c.UserId).Returns("user_superadmin_1");
        _currentUserServiceMock.Setup(c => c.Email).Returns("superadmin@ntcedge.com");

        _handler = new AdminChangeUserPasswordCommandHandler(
            _userRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            _currentUserServiceMock.Object,
            _authServiceMock.Object,
            _tenantContextServiceMock.Object,
            _memberRepositoryMock.Object,
            _activityServiceMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldUpdatePasswordInClerk_ForLinkedClientUser_AndNeverExposePassword()
    {
        var clientUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_client_42",
            Email = "applicant@example.com",
            FirstName = "Pedro",
            LastName = "Penduko"
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(clientUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(clientUser);
        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPasswordAsync("user_clerk_client_42", "NewPass#2026!", true, false))
            .Returns(Task.CompletedTask);

        var result = await _handler.Handle(
            new AdminChangeUserPasswordCommand(clientUser.Id, "NewPass#2026!", "NewPass#2026!", true),
            CancellationToken.None);

        result.Should().NotBeNull();
        result!.PasswordUpdated.Should().BeTrue();
        result.SessionsRevoked.Should().BeTrue();
        result.IdentityAccountProvisioned.Should().BeFalse();
        result.Email.Should().Be("applicant@example.com");
        result.Message.Should().NotContain("NewPass#2026!");

        _clerkUserServiceMock.Verify(
            c => c.UpdateUserPasswordAsync("user_clerk_client_42", "NewPass#2026!", true, false),
            Times.Once);
        _activityServiceMock.Verify(
            a => a.LogActivityAsync(
                "AdminChangePassword",
                It.Is<string>(s => !s.Contains("NewPass#2026!")),
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldProvisionClerkUser_WhenPendingAccountHasNoClerkUserId()
    {
        var pendingUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "inv_pending_email_failed",
            Email = "newstaff@ntc.gov.ph",
            FirstName = "Liza",
            LastName = "Soberano"
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(pendingUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(pendingUser);
        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("newstaff@ntc.gov.ph"))
            .ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock
            .Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_newly_created" });

        var result = await _handler.Handle(
            new AdminChangeUserPasswordCommand(pendingUser.Id, "Recovery#2026!", "Recovery#2026!", true),
            CancellationToken.None);

        result.Should().NotBeNull();
        result!.PasswordUpdated.Should().BeTrue();
        result.IdentityAccountProvisioned.Should().BeTrue();
        pendingUser.AuthUserId.Should().Be("user_clerk_newly_created");
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldAllowRegionalAdmin_ForActiveStaffInOwnTenant()
    {
        var tenantId = Guid.NewGuid();
        var staffUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_staff_r7",
            Email = "eval.r7@ntc.gov.ph",
            FirstName = "Jose",
            LastName = "Rizal"
        };

        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _authServiceMock.Setup(a => a.HasPermissionAsync(Permissions.UpdateUsers, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _tenantContextServiceMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { tenantId });
        _userRepositoryMock.Setup(r => r.GetByIdAsync(staffUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(staffUser);
        _memberRepositoryMock.Setup(m => m.GetMembersByUserAsync(staffUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember>
        {
            new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = staffUser.Id }
        });

        var result = await _handler.Handle(
            new AdminChangeUserPasswordCommand(staffUser.Id, "Region7#Pass99", "Region7#Pass99", true),
            CancellationToken.None);

        result.Should().NotBeNull();
        result!.PasswordUpdated.Should().BeTrue();
        _clerkUserServiceMock.Verify(
            c => c.UpdateUserPasswordAsync("user_clerk_staff_r7", "Region7#Pass99", true, false),
            Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldRejectRegionalAdmin_ForClientOrOtherRegionUser()
    {
        var callerTenantId = Guid.NewGuid();
        var clientUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_client_ext",
            Email = "client@example.com"
        };

        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _authServiceMock.Setup(a => a.HasPermissionAsync(Permissions.UpdateUsers, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _tenantContextServiceMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { callerTenantId });
        _userRepositoryMock.Setup(r => r.GetByIdAsync(clientUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(clientUser);
        _memberRepositoryMock.Setup(m => m.GetMembersByUserAsync(clientUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember>());

        Func<Task> act = async () => await _handler.Handle(
            new AdminChangeUserPasswordCommand(clientUser.Id, "Client#Pass99", "Client#Pass99", true),
            CancellationToken.None);

        await act.Should().ThrowAsync<UnauthorizedAccessException>().WithMessage("*regional office*");
        _clerkUserServiceMock.Verify(
            c => c.UpdateUserPasswordAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<bool>(), It.IsAny<bool>()),
            Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldRejectSelfPasswordOverride()
    {
        var selfUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_superadmin_1",
            Email = "superadmin@ntcedge.com",
            IsSuperAdmin = true
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(selfUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(selfUser);

        Func<Task> act = async () => await _handler.Handle(
            new AdminChangeUserPasswordCommand(selfUser.Id, "SelfPass#2026!", "SelfPass#2026!", true),
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*personal password*");
    }

    [Fact]
    public void Validator_ShouldRejectWeakOrMismatchedPasswords_AndAcceptStrongMatch()
    {
        var validator = new AdminChangeUserPasswordCommandValidator();
        var userId = Guid.NewGuid();

        validator.Validate(new AdminChangeUserPasswordCommand(userId, "weak", "weak")).IsValid.Should().BeFalse();
        validator.Validate(new AdminChangeUserPasswordCommand(userId, "alllowercase1!", "alllowercase1!")).IsValid.Should().BeFalse();
        validator.Validate(new AdminChangeUserPasswordCommand(userId, "NoSymbol123A", "NoSymbol123A")).IsValid.Should().BeFalse();
        validator.Validate(new AdminChangeUserPasswordCommand(userId, "StrongPass#1", "Mismatch#1")).IsValid.Should().BeFalse();
        validator.Validate(new AdminChangeUserPasswordCommand(userId, "StrongPass#1", "StrongPass#1")).IsValid.Should().BeTrue();
    }
}
