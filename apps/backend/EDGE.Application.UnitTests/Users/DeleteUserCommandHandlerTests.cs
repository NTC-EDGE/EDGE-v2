using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.DeleteUser;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.Users;

public class DeleteUserCommandHandlerTests
{
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ITenantMemberRepository> _memberRepositoryMock = new();
    private readonly Mock<IFieldOfficeRepository> _fieldOfficeRepositoryMock = new();
    private readonly Mock<IClerkUserService> _clerkUserServiceMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserAuthorizationService> _authServiceMock = new();
    private readonly DeleteUserCommandHandler _handler;

    public DeleteUserCommandHandlerTests()
    {
        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _currentUserServiceMock.Setup(c => c.UserId).Returns("clerk_superadmin");
        _currentUserServiceMock.Setup(c => c.Email).Returns("superadmin@ntcedge.com");
        _clerkUserServiceMock.Setup(c => c.DeleteUserAsync(It.IsAny<string>())).ReturnsAsync(true);

        _handler = new DeleteUserCommandHandler(
            _userRepositoryMock.Object,
            _unitOfWorkMock.Object,
            _memberRepositoryMock.Object,
            _fieldOfficeRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _currentUserServiceMock.Object,
            _authServiceMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldDeleteUser_DeleteNonOicMembership_AndDeleteFromClerk()
    {
        var tenantId = Guid.NewGuid();
        var user = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_staff_1",
            Email = "staff1@ntc.gov.ph",
            FirstName = "Ana",
            LastName = "Reyes"
        };
        var member = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user.Id
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(user);
        _memberRepositoryMock.Setup(m => m.GetMembersByUserAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember> { member });
        _fieldOfficeRepositoryMock.Setup(f => f.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<FieldOffice>());

        var deleted = await _handler.Handle(new DeleteUserCommand(user.Id), CancellationToken.None);

        deleted.Should().BeTrue();
        _memberRepositoryMock.Verify(m => m.Delete(member), Times.Once);
        _userRepositoryMock.Verify(r => r.Delete(user), Times.Once);
        _unitOfWorkMock.Verify(u => u.BeginTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.CommitTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync("user_clerk_staff_1"), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldVacateSeatInsteadOfDeleting_WhenMemberIsFieldOfficeOic()
    {
        var tenantId = Guid.NewGuid();
        var user = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_oic_1",
            Email = "oic@ntc.gov.ph",
            FirstName = "Carlos",
            LastName = "Dela Cruz"
        };
        var oicMember = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user.Id,
            IsVacant = false
        };
        var mainOffice = new FieldOffice
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            Name = "Region VII - Main Office",
            OfficerInChargeId = oicMember.Id
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(user);
        _memberRepositoryMock.Setup(m => m.GetMembersByUserAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember> { oicMember });
        _fieldOfficeRepositoryMock.Setup(f => f.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<FieldOffice> { mainOffice });

        var deleted = await _handler.Handle(new DeleteUserCommand(user.Id), CancellationToken.None);

        deleted.Should().BeTrue();
        oicMember.IsVacant.Should().BeTrue();
        oicMember.UserId.Should().BeNull();
        oicMember.VacatedReason.Should().Be("Account Deleted");
        oicMember.PreviousOccupantEmail.Should().Be("oic@ntc.gov.ph");
        _memberRepositoryMock.Verify(m => m.Delete(It.IsAny<TenantMember>()), Times.Never);
        _userRepositoryMock.Verify(r => r.Delete(user), Times.Once);
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync("user_clerk_oic_1"), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldRejectSelfDeletion()
    {
        var selfUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "clerk_superadmin",
            Email = "superadmin@ntcedge.com",
            IsSuperAdmin = true
        };
        _userRepositoryMock.Setup(r => r.GetByIdAsync(selfUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(selfUser);

        Func<Task> act = async () => await _handler.Handle(new DeleteUserCommand(selfUser.Id), CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*own account*");
        _userRepositoryMock.Verify(r => r.Delete(It.IsAny<User>()), Times.Never);
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync(It.IsAny<string>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldRejectUnauthorizedCaller()
    {
        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _authServiceMock.Setup(a => a.HasPermissionAsync(Permissions.DeleteUsers, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _authServiceMock.Setup(a => a.HasPermissionAsync(Permissions.ManageUsers, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        Func<Task> act = async () => await _handler.Handle(new DeleteUserCommand(Guid.NewGuid()), CancellationToken.None);

        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }
}
