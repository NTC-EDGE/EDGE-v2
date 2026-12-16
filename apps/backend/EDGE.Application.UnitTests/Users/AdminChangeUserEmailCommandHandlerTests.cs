using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.ChangeUserEmail;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.Users;

public class AdminChangeUserEmailCommandHandlerTests
{
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<IClerkUserService> _clerkUserServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ILogger<AdminChangeUserEmailCommandHandler>> _loggerMock = new();

    private readonly AdminChangeUserEmailCommandHandler _handler;

    public AdminChangeUserEmailCommandHandlerTests()
    {
        _handler = new AdminChangeUserEmailCommandHandler(
            _userRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldReturnNull_WhenUserDoesNotExist()
    {
        var userId = Guid.NewGuid();
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var command = new AdminChangeUserEmailCommand(userId, "new@test.com");
        var result = await _handler.Handle(command, CancellationToken.None);

        result.Should().BeNull();
    }

    [Fact]
    public async Task Handle_ShouldThrowException_WhenEmailAlreadyExistsInLocalDb()
    {
        var userId = Guid.NewGuid();
        var existingUser = new User { Id = userId, Email = "old@test.com", AuthUserId = "user_123" };
        var duplicateUser = new User { Id = Guid.NewGuid(), Email = "taken@test.com" };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existingUser);

        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("taken@test.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync(duplicateUser);

        var command = new AdminChangeUserEmailCommand(userId, "taken@test.com");

        var act = () => _handler.Handle(command, CancellationToken.None);
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*already exists*");
    }

    [Fact]
    public async Task Handle_ShouldThrowException_WhenEmailAlreadyExistsInClerk()
    {
        var userId = Guid.NewGuid();
        var existingUser = new User { Id = userId, Email = "old@test.com", AuthUserId = "user_123" };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existingUser);

        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("clerk_taken@test.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("clerk_taken@test.com"))
            .ReturnsAsync(new List<ClerkUserResponse> { new() { Id = "user_other_999" } });

        var command = new AdminChangeUserEmailCommand(userId, "clerk_taken@test.com");

        var act = () => _handler.Handle(command, CancellationToken.None);
        var ex = (await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*already exists*")).Which;
        ex.Message.Should().NotContainEquivalentOf("in Clerk");
    }

    [Fact]
    public async Task Handle_ShouldUpdateEmailInClerkAndLocalDb_WhenValid()
    {
        var userId = Guid.NewGuid();
        var existingUser = new User
        {
            Id = userId,
            FirstName = "Juan",
            LastName = "Dela Cruz",
            Email = "old@test.com",
            AuthUserId = "user_ntc_123"
        };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existingUser);

        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("newemail@test.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("newemail@test.com"))
            .ReturnsAsync(new List<ClerkUserResponse>());

        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPrimaryEmailAsync("user_ntc_123", "newemail@test.com"))
            .ReturnsAsync(new ClerkEmailUpdateResult(PasswordEnabled: true));

        var command = new AdminChangeUserEmailCommand(userId, "newemail@test.com");

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Should().NotBeNull();
        result!.Email.Should().Be("newemail@test.com");
        result.PasswordProvisioned.Should().BeFalse();

        _clerkUserServiceMock.Verify(c => c.UpdateUserPrimaryEmailAsync("user_ntc_123", "newemail@test.com"), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldAllowTargetEmail_WhenOnlyHeldBySoftDeletedLocalUser()
    {
        var userId = Guid.NewGuid();
        var existingUser = new User { Id = userId, Email = "old@test.com", AuthUserId = "user_123" };
        var deletedUser = new User { Id = Guid.NewGuid(), Email = "reclaimed@test.com", IsDeleted = true };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existingUser);
        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("reclaimed@test.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync(deletedUser);
        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("reclaimed@test.com"))
            .ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPrimaryEmailAsync("user_123", "reclaimed@test.com"))
            .ReturnsAsync(new ClerkEmailUpdateResult(PasswordEnabled: true));

        var result = await _handler.Handle(new AdminChangeUserEmailCommand(userId, "reclaimed@test.com"), CancellationToken.None);

        result.Should().NotBeNull();
        result!.Email.Should().Be("reclaimed@test.com");
    }

    [Fact]
    public async Task Handle_ShouldPreserveSuperAdminFlagAndSyncMetadata_WhenSuperAdminChangesEmail()
    {
        var userId = Guid.NewGuid();
        var adminUser = new User
        {
            Id = userId,
            Email = "superadmin@ntcedge.com",
            AuthUserId = "user_super_1",
            IsSuperAdmin = false
        };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(adminUser);
        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("newadmin@ntc.gov.ph", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);
        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("newadmin@ntc.gov.ph"))
            .ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPrimaryEmailAsync("user_super_1", "newadmin@ntc.gov.ph"))
            .ReturnsAsync(new ClerkEmailUpdateResult(PasswordEnabled: true));

        var result = await _handler.Handle(new AdminChangeUserEmailCommand(userId, "newadmin@ntc.gov.ph"), CancellationToken.None);

        result.Should().NotBeNull();
        result!.Email.Should().Be("newadmin@ntc.gov.ph");
        result.IsSuperAdmin.Should().BeTrue();
        adminUser.IsSuperAdmin.Should().BeTrue();
        _clerkUserServiceMock.Verify(
            c => c.UpdateUserMetadataAsync("user_super_1", It.IsAny<UserMetadataPayload>()),
            Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldProvisionTemporaryPassword_WhenAccountHasNoPasswordEnabled()
    {
        var userId = Guid.NewGuid();
        var oauthUser = new User { Id = userId, Email = "google@gmail.com", AuthUserId = "user_google_1" };

        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(oauthUser);
        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("newlogin@company.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);
        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("newlogin@company.com"))
            .ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPrimaryEmailAsync("user_google_1", "newlogin@company.com"))
            .ReturnsAsync(new ClerkEmailUpdateResult(PasswordEnabled: false));
        _clerkUserServiceMock
            .Setup(c => c.UpdateUserAsync("user_google_1", It.IsAny<UpdateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_google_1", PasswordEnabled = true });

        var result = await _handler.Handle(new AdminChangeUserEmailCommand(userId, "newlogin@company.com"), CancellationToken.None);

        result.Should().NotBeNull();
        result!.PasswordProvisioned.Should().BeTrue();
        result.TemporaryPassword.Should().NotBeNullOrWhiteSpace();
        _clerkUserServiceMock.Verify(
            c => c.UpdateUserAsync("user_google_1", It.Is<UpdateClerkUserPayload>(p => !string.IsNullOrWhiteSpace(p.Password))),
            Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldThrowUnauthorized_WhenRegionalAdminTargetsSuperAdminOrCrossTenantUser()
    {
        var tenantContextMock = new Mock<ITenantContextService>();
        var tenantMemberRepoMock = new Mock<ITenantMemberRepository>();
        var scopedHandler = new AdminChangeUserEmailCommandHandler(
            _userRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            tenantContextMock.Object,
            tenantMemberRepoMock.Object);

        tenantContextMock
            .Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        tenantContextMock
            .Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Guid> { Guid.NewGuid() });

        var superAdminId = Guid.NewGuid();
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(superAdminId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User { Id = superAdminId, Email = "root@ntc.gov.ph", IsSuperAdmin = true });

        var superAdminAct = () => scopedHandler.Handle(new AdminChangeUserEmailCommand(superAdminId, "hijack@test.com"), CancellationToken.None);
        await superAdminAct.Should().ThrowAsync<UnauthorizedAccessException>();

        var otherRegionUserId = Guid.NewGuid();
        _userRepositoryMock
            .Setup(r => r.GetByIdAsync(otherRegionUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User { Id = otherRegionUserId, Email = "other@ntc.gov.ph", IsSuperAdmin = false });
        tenantMemberRepoMock
            .Setup(r => r.GetMembersByUserAsync(otherRegionUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = otherRegionUserId, TenantId = Guid.NewGuid(), IsDeleted = false, IsVacant = false }
            });

        var crossTenantAct = () => scopedHandler.Handle(new AdminChangeUserEmailCommand(otherRegionUserId, "moved@ntc.gov.ph"), CancellationToken.None);
        await crossTenantAct.Should().ThrowAsync<UnauthorizedAccessException>();
    }
}
