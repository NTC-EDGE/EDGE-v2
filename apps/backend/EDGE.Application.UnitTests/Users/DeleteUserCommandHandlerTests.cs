using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Exceptions;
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
    private readonly Mock<ITenantContextService> _tenantContextServiceMock = new();
    private readonly Mock<IUserTransactionCheckRepository> _txCheckRepositoryMock = new();
    private readonly DeleteUserCommandHandler _handler;

    public DeleteUserCommandHandlerTests()
    {
        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _currentUserServiceMock.Setup(c => c.UserId).Returns("clerk_superadmin");
        _currentUserServiceMock.Setup(c => c.Email).Returns("superadmin@ntcedge.com");
        _clerkUserServiceMock.Setup(c => c.DeleteUserAsync(It.IsAny<string>())).ReturnsAsync(true);
        _txCheckRepositoryMock
            .Setup(t => t.GetUserTransactionSummaryAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new UserTransactionSummary(false, Array.Empty<string>()));

        _handler = new DeleteUserCommandHandler(
            _userRepositoryMock.Object,
            _unitOfWorkMock.Object,
            _memberRepositoryMock.Object,
            _fieldOfficeRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _currentUserServiceMock.Object,
            _authServiceMock.Object,
            logger: null,
            tenantContextService: _tenantContextServiceMock.Object,
            userTransactionCheckRepository: _txCheckRepositoryMock.Object);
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

    [Fact]
    public async Task Handle_ShouldBlockDeletion_WhenClientUserHasTransactions()
    {
        var clientUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_client_1",
            Email = "client1@example.com",
            FirstName = "Juan",
            LastName = "Dela Cruz"
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(clientUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(clientUser);
        _txCheckRepositoryMock
            .Setup(t => t.GetUserTransactionSummaryAsync(clientUser.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new UserTransactionSummary(true, new[] { "Applications" }));

        Func<Task> act = async () => await _handler.Handle(new DeleteUserCommand(clientUser.Id), CancellationToken.None);

        var ex = await act.Should().ThrowAsync<UserHasTransactionsException>();
        ex.Which.Categories.Should().Contain("Applications");
        ex.Which.Message.Should().Contain("existing transactions");
        _userRepositoryMock.Verify(r => r.Delete(It.IsAny<User>()), Times.Never);
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync(It.IsAny<string>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldBlockDeletion_WhenInternalOfficerHasTransactions()
    {
        var officerUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_eval_1",
            Email = "evaluator1@ntc.gov.ph",
            FirstName = "Maria",
            LastName = "Santos"
        };

        _userRepositoryMock.Setup(r => r.GetByIdAsync(officerUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(officerUser);
        _txCheckRepositoryMock
            .Setup(t => t.GetUserTransactionSummaryAsync(officerUser.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new UserTransactionSummary(true, new[] { "Application Evaluations", "Statements of Account" }));

        Func<Task> act = async () => await _handler.Handle(new DeleteUserCommand(officerUser.Id), CancellationToken.None);

        var ex = await act.Should().ThrowAsync<UserHasTransactionsException>();
        ex.Which.Categories.Should().Contain(new[] { "Application Evaluations", "Statements of Account" });
        _userRepositoryMock.Verify(r => r.Delete(It.IsAny<User>()), Times.Never);
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync(It.IsAny<string>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldRejectRegionalAdminDeletingUserOutsideOwnTenant()
    {
        var callerTenantId = Guid.NewGuid();
        var otherTenantId = Guid.NewGuid();
        var targetUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_other_region",
            Email = "staff@region2.ntc.gov.ph"
        };

        _authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _authServiceMock.Setup(a => a.HasPermissionAsync(Permissions.DeleteUsers, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _tenantContextServiceMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { callerTenantId });
        _userRepositoryMock.Setup(r => r.GetByIdAsync(targetUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(targetUser);
        _memberRepositoryMock.Setup(m => m.GetMembersByUserAsync(targetUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember>
        {
            new TenantMember { Id = Guid.NewGuid(), TenantId = otherTenantId, UserId = targetUser.Id }
        });

        Func<Task> act = async () => await _handler.Handle(new DeleteUserCommand(targetUser.Id), CancellationToken.None);

        await act.Should().ThrowAsync<UnauthorizedAccessException>().WithMessage("*regional office*");
        _userRepositoryMock.Verify(r => r.Delete(It.IsAny<User>()), Times.Never);
    }
}
