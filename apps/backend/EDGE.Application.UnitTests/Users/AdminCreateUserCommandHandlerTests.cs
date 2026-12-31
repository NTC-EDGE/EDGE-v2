using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.Users;

public class AdminCreateUserCommandHandlerTests
{
    private readonly Mock<IClerkUserService> _clerkUserServiceMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<ITenantMemberRepository> _tenantMemberRepositoryMock = new();
    private readonly Mock<IRoleRepository> _roleRepositoryMock = new();
    private readonly Mock<ITenantRepository> _tenantRepositoryMock = new();
    private readonly Mock<ITenantContextService> _tenantContextServiceMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserAuthorizationService> _userAuthorizationServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ILogger<AdminCreateUserCommandHandler>> _loggerMock = new();
    private readonly Mock<IEmailService> _emailServiceMock = new();

    private readonly AdminCreateUserCommandHandler _handler;

    public AdminCreateUserCommandHandlerTests()
    {
        _emailServiceMock
            .Setup(e => e.SendEmailAsync(
                It.IsAny<string>(),
                It.IsAny<string?>(),
                It.IsAny<string>(),
                It.IsAny<string>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _handler = new AdminCreateUserCommandHandler(
            _clerkUserServiceMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _roleRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _tenantContextServiceMock.Object,
            _currentUserServiceMock.Object,
            _userAuthorizationServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            emailService: _emailServiceMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldCreateUserInClerkAndDatabase_WhenCallerIsAuthorized()
    {
        // Arrange
        var tenantId = SeedConstants.DefaultTenantId;
        var tenant = new Tenant { Id = tenantId, Name = "Central Office", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _tenantRepositoryMock
            .Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(tenant);

        _userAuthorizationServiceMock
            .Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _roleRepositoryMock
            .Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>()))
            .ReturnsAsync(role);

        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("new.evaluator@ntc.gov.ph"))
            .ReturnsAsync(new List<ClerkUserResponse>());

        var createdClerkUser = new ClerkUserResponse
        {
            Id = "user_clerk123",
            FirstName = "Maria",
            LastName = "Santos",
            EmailAddresses = new List<ClerkEmailAddress>
            {
                new() { Id = "email_1", EmailAddress = "new.evaluator@ntc.gov.ph" }
            }
        };

        _clerkUserServiceMock
            .Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(createdClerkUser);

        _userRepositoryMock
            .Setup(u => u.GetByEmailAsync("new.evaluator@ntc.gov.ph", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var command = new AdminCreateUserCommand(
            Email: "new.evaluator@ntc.gov.ph",
            FirstName: "Maria",
            LastName: "Santos",
            RoleKey: "evaluator",
            TenantId: tenantId,
            Division: "Licensing & Registration Division",
            Position: "Technical Evaluator II"
        );

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Should().NotBeNull();
        result.AuthUserId.Should().Be("user_clerk123");
        result.Email.Should().Be("new.evaluator@ntc.gov.ph");
        result.FirstName.Should().Be("Maria");
        result.LastName.Should().Be("Santos");
        result.RoleKey.Should().Be("evaluator");
        result.InvitationSent.Should().BeTrue();
        result.WelcomeEmailSent.Should().BeTrue();

        _clerkUserServiceMock.Verify(c => c.CreateUserAsync(It.Is<CreateClerkUserPayload>(p =>
            p.EmailAddress == "new.evaluator@ntc.gov.ph" &&
            p.FirstName == "Maria" &&
            p.LastName == "Santos"
        )), Times.Once);

        // Must NOT call conflicting Clerk /v1/invitations alongside /v1/users
        _clerkUserServiceMock.Verify(c => c.CreateInvitationAsync(It.IsAny<CreateClerkInvitationPayload>()), Times.Never);

        // Sends onboarding welcome email via IEmailService instead
        _emailServiceMock.Verify(e => e.SendEmailAsync(
            "new.evaluator@ntc.gov.ph",
            "Maria Santos",
            It.Is<string>(s => s.Contains("NTC EDGE")),
            It.Is<string>(b => b.Contains("new.evaluator@ntc.gov.ph")),
            It.IsAny<CancellationToken>()), Times.Once);

        _userRepositoryMock.Verify(u => u.AddAsync(It.Is<User>(user =>
            user.AuthUserId == "user_clerk123" &&
            user.Email == "new.evaluator@ntc.gov.ph"
        ), It.IsAny<CancellationToken>()), Times.Once);

        _tenantMemberRepositoryMock.Verify(m => m.AddAsync(It.Is<TenantMember>(member =>
            member.TenantId == tenantId &&
            member.RoleId == role.Id &&
            member.Division == "Licensing & Registration Division"
        ), It.IsAny<CancellationToken>()), Times.Once);

        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldThrowUnauthorizedAccessException_WhenCallerHasNoPermissions()
    {
        // Arrange
        _userAuthorizationServiceMock
            .Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _userAuthorizationServiceMock
            .Setup(u => u.HasPermissionAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var command = new AdminCreateUserCommand(
            Email: "unauth@ntc.gov.ph",
            FirstName: "Unauthorized",
            LastName: "User"
        );

        // Act
        Func<Task> act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<UnauthorizedAccessException>()
            .WithMessage("*You do not have permission to create users.*");
    }

    [Fact]
    public async Task Handle_ShouldThrowUnauthorizedAccessException_WhenNonSuperAdminTriesToCreateUserInForeignTenant()
    {
        // Arrange
        var foreignTenantId = Guid.NewGuid();
        var foreignTenant = new Tenant { Id = foreignTenantId, Name = "Foreign Regional Office", IsActive = true };

        _tenantRepositoryMock
            .Setup(t => t.GetByIdAsync(foreignTenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(foreignTenant);

        _userAuthorizationServiceMock
            .Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _userAuthorizationServiceMock
            .Setup(u => u.HasPermissionAsync(Permissions.ManageUsers, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _tenantContextServiceMock
            .Setup(t => t.EnsureUserActiveMemberAsync(foreignTenantId, It.IsAny<string?>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new UnauthorizedAccessException("You are only authorized to create and assign users for your own regional tenant."));

        var command = new AdminCreateUserCommand(
            Email: "evaluator@foreign.ntc.gov.ph",
            FirstName: "Foreign",
            LastName: "Evaluator",
            TenantId: foreignTenantId
        );

        // Act
        Func<Task> act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<UnauthorizedAccessException>()
            .WithMessage("*You are only authorized to create and assign users for your own regional tenant.*");
    }

    [Fact]
    public async Task Handle_ShouldThrowInvalidOperationException_WhenEmailAlreadyExistsInDatabase()
    {
        // Arrange
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Regional Office 7", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _tenantRepositoryMock
            .Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(tenant);

        _userAuthorizationServiceMock
            .Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _roleRepositoryMock
            .Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>()))
            .ReturnsAsync(role);

        _userRepositoryMock
            .Setup(u => u.GetByEmailAsync("existing.officer@ntc.gov.ph", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User
            {
                Id = Guid.NewGuid(),
                Email = "existing.officer@ntc.gov.ph",
                FirstName = "Existing",
                LastName = "Officer"
            });

        var command = new AdminCreateUserCommand(
            Email: "existing.officer@ntc.gov.ph",
            FirstName: "Duplicate",
            LastName: "User",
            RoleKey: "evaluator",
            TenantId: tenantId
        );

        // Act
        Func<Task> act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*An account with the email address 'existing.officer@ntc.gov.ph' already exists*");
    }

    [Fact]
    public async Task Handle_ShouldThrowInvalidOperationException_WhenEmailAlreadyExistsInClerk()
    {
        // Arrange
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Regional Office 10", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _tenantRepositoryMock
            .Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(tenant);

        _userAuthorizationServiceMock
            .Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _roleRepositoryMock
            .Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>()))
            .ReturnsAsync(role);

        _userRepositoryMock
            .Setup(u => u.GetByEmailAsync("clerk.user@ntc.gov.ph", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("clerk.user@ntc.gov.ph"))
            .ReturnsAsync(new List<ClerkUserResponse>
            {
                new()
                {
                    Id = "user_clerk_existing",
                    FirstName = "Clerk",
                    LastName = "User",
                    EmailAddresses = new List<ClerkEmailAddress>
                    {
                        new() { Id = "email_existing", EmailAddress = "clerk.user@ntc.gov.ph" }
                    }
                }
            });

        var command = new AdminCreateUserCommand(
            Email: "clerk.user@ntc.gov.ph",
            FirstName: "Clerk",
            LastName: "User",
            RoleKey: "evaluator",
            TenantId: tenantId
        );

        // Act
        Func<Task> act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*An account with the email address 'clerk.user@ntc.gov.ph' already exists*");
    }

    [Fact]
    public async Task Handle_ShouldCreateRegionalAdmin_AndAllowManualBlankPasswordAutoGeneration()
    {
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var adminRole = new Role { Id = Guid.NewGuid(), Key = "admin", Name = "Administrator", IsSystemRole = false };

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByIdAsync(adminRole.Id, It.IsAny<CancellationToken>())).ReturnsAsync(adminRole);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("regional.admin@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("regional.admin@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_reg_admin_1", FirstName = "Juan", LastName = "Dela Cruz" });

        var command = new AdminCreateUserCommand(
            Email: "regional.admin@ntc.gov.ph",
            FirstName: "Juan",
            LastName: "Dela Cruz",
            RoleKey: "admin",
            RoleId: adminRole.Id,
            TenantId: tenantId,
            SendInvitation: false,
            Password: null);

        var validator = new AdminCreateUserCommandValidator();
        validator.Validate(command).IsValid.Should().BeTrue();

        var result = await _handler.Handle(command, CancellationToken.None);

        result.RoleKey.Should().Be("admin");
        result.WelcomeEmailSent.Should().BeTrue();
        result.TemporaryPassword.Should().StartWith("NtcStaff_");
        _clerkUserServiceMock.Verify(c => c.CreateInvitationAsync(It.IsAny<CreateClerkInvitationPayload>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldAllowRegionalAdminToCreateMember_AndReconcileWebhookRace()
    {
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region IV-A", IsActive = true };
        var evalRole = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator", IsSystemRole = false };
        var webhookCreatedUser = new User { Id = Guid.NewGuid(), AuthUserId = "user_clerk_race", Email = "eval.r4a@ntc.gov.ph" };

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _userAuthorizationServiceMock.Setup(u => u.HasPermissionAsync(Permissions.ManageUsers, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>())).ReturnsAsync(evalRole);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("eval.r4a@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("eval.r4a@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_race", FirstName = "Ana", LastName = "Reyes" });
        _userRepositoryMock.Setup(u => u.GetByAuthUserIdAsync("user_clerk_race", It.IsAny<CancellationToken>())).ReturnsAsync(webhookCreatedUser);

        var command = new AdminCreateUserCommand(
            Email: "eval.r4a@ntc.gov.ph",
            FirstName: "Ana",
            LastName: "Reyes",
            RoleKey: "evaluator",
            TenantId: tenantId,
            SendInvitation: true);

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Id.Should().Be(webhookCreatedUser.Id);
        result.WelcomeEmailSent.Should().BeTrue();
        _userRepositoryMock.Verify(u => u.AddAsync(It.IsAny<User>(), It.IsAny<CancellationToken>()), Times.Never);
        _tenantMemberRepositoryMock.Verify(m => m.AddAsync(It.Is<TenantMember>(tm => tm.UserId == webhookCreatedUser.Id && tm.RoleId == evalRole.Id), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldValidateFieldOfficeBeforeClerkCreation_PreventingOrphanedClerkUser()
    {
        var tenantId = Guid.NewGuid();
        var foreignOfficeId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region III", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };
        var fieldOfficeRepoMock = new Mock<IFieldOfficeRepository>();

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>())).ReturnsAsync(role);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("orphan.guard@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("orphan.guard@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        fieldOfficeRepoMock.Setup(f => f.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<FieldOffice>());
        fieldOfficeRepoMock.Setup(f => f.GetByIdAsync(foreignOfficeId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new FieldOffice { Id = foreignOfficeId, TenantId = Guid.NewGuid(), Name = "Foreign Office" });

        var handlerWithOffices = new AdminCreateUserCommandHandler(
            _clerkUserServiceMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _roleRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _tenantContextServiceMock.Object,
            _currentUserServiceMock.Object,
            _userAuthorizationServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            fieldOfficeRepository: fieldOfficeRepoMock.Object,
            emailService: _emailServiceMock.Object);

        var command = new AdminCreateUserCommand(
            Email: "orphan.guard@ntc.gov.ph",
            FirstName: "Orphan",
            LastName: "Guard",
            RoleKey: "evaluator",
            TenantId: tenantId,
            FieldOfficeId: foreignOfficeId);

        Func<Task> act = async () => await handlerWithOffices.Handle(command, CancellationToken.None);
        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*field office*");
        _clerkUserServiceMock.Verify(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldRollbackClerkUser_WhenDatabaseSaveFails()
    {
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region II", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>())).ReturnsAsync(role);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("rollback.test@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("rollback.test@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_rollback_1", FirstName = "Roll", LastName = "Back" });
        _unitOfWorkMock.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("Simulated DB failure"));

        var command = new AdminCreateUserCommand(
            Email: "rollback.test@ntc.gov.ph",
            FirstName: "Roll",
            LastName: "Back",
            RoleKey: "evaluator",
            TenantId: tenantId);

        Func<Task> act = async () => await _handler.Handle(command, CancellationToken.None);
        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*Simulated DB failure*");
        _clerkUserServiceMock.Verify(c => c.DeleteUserAsync("user_clerk_rollback_1"), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldReturnTemporaryPasswordFallback_WhenInvitationEmailDeliveryFails()
    {
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region VI", IsActive = true };
        var role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" };

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("evaluator", It.IsAny<CancellationToken>())).ReturnsAsync(role);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("smtp.down@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("smtp.down@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_smtp_fail", FirstName = "Smtp", LastName = "Fail" });
        _emailServiceMock
            .Setup(e => e.SendEmailWithDiagnosticsAsync(
                "smtp.down@ntc.gov.ph",
                It.IsAny<string?>(),
                It.IsAny<string>(),
                It.IsAny<string>(),
                null,
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EmailDispatchResult(
                Succeeded: false,
                Simulated: true,
                Message: "SMTP server is not configured yet.",
                ErrorDetail: "Configure SMTP settings.",
                ResolvedHost: "smtp.ntc.gov.ph",
                ResolvedPort: 587,
                UseSsl: true,
                FromAddress: "no-reply@ntc.gov.ph",
                HasCredentials: false,
                DurationMs: 5));

        var command = new AdminCreateUserCommand(
            Email: "smtp.down@ntc.gov.ph",
            FirstName: "Smtp",
            LastName: "Fail",
            RoleKey: "evaluator",
            TenantId: tenantId,
            SendInvitation: true);

        var result = await _handler.Handle(command, CancellationToken.None);

        result.WelcomeEmailSent.Should().BeFalse();
        result.InvitationSent.Should().BeFalse();
        result.EmailDeliveryMessage.Should().Contain("SMTP server is not configured yet.");
        result.TemporaryPassword.Should().NotBeNullOrWhiteSpace();
        result.TemporaryPassword.Should().StartWith("NtcStaff_");
    }

    [Fact]
    public async Task Handle_ShouldAutoCreateMainFieldOfficeAtomically_WhenNewTenantHasZeroOffices_AndLongCodeIsSafe()
    {
        var tenantId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var longCode = new string('R', 50);
        var tenant = new Tenant { Id = tenantId, Name = "Region IX", Code = longCode, RegionId = regionId, IsActive = true };
        var adminRole = new Role { Id = Guid.NewGuid(), Key = "admin", Name = "Administrator" };
        var fieldOfficeRepoMock = new Mock<IFieldOfficeRepository>();
        FieldOffice? addedOffice = null;

        fieldOfficeRepoMock
            .Setup(f => f.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FieldOffice>());
        fieldOfficeRepoMock
            .Setup(f => f.GetByTenantAndCodeIncludingDeletedAsync(tenantId, It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((FieldOffice?)null);
        fieldOfficeRepoMock
            .Setup(f => f.AddAsync(It.IsAny<FieldOffice>(), It.IsAny<CancellationToken>()))
            .Callback<FieldOffice, CancellationToken>((fo, _) => addedOffice = fo)
            .Returns(Task.CompletedTask);

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetAllByTenantAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<Role> { adminRole });
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("r9.admin@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("r9.admin@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_r9_admin", FirstName = "Juan", LastName = "Admin" });

        var handlerWithOffices = new AdminCreateUserCommandHandler(
            _clerkUserServiceMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _roleRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _tenantContextServiceMock.Object,
            _currentUserServiceMock.Object,
            _userAuthorizationServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            fieldOfficeRepository: fieldOfficeRepoMock.Object,
            emailService: _emailServiceMock.Object);

        var command = new AdminCreateUserCommand(
            Email: "r9.admin@ntc.gov.ph",
            FirstName: "Juan",
            LastName: "Admin",
            RoleKey: "regional_admin",
            TenantId: tenantId,
            FieldOfficeId: null);

        var result = await handlerWithOffices.Handle(command, CancellationToken.None);

        result.RoleKey.Should().Be("admin");
        result.FieldOfficeId.Should().NotBeNull();
        addedOffice.Should().NotBeNull();
        addedOffice!.Code.Length.Should().BeLessThanOrEqualTo(50);
        addedOffice.Code.Should().EndWith("-MAIN");
        addedOffice.OfficerInChargeId.Should().NotBe(Guid.Empty);
        _unitOfWorkMock.Verify(u => u.BeginTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.CommitTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldReactivateSoftDeletedMainOffice_InsteadOfInsertingDuplicateCode()
    {
        var tenantId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region X", Code = "R10", RegionId = regionId, IsActive = true };
        var adminRole = new Role { Id = Guid.NewGuid(), Key = "admin", Name = "Administrator" };
        var deletedMainOffice = new FieldOffice
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            Code = "R10-MAIN",
            Name = "Old Main",
            IsDeleted = true,
            IsActive = false
        };

        var fieldOfficeRepoMock = new Mock<IFieldOfficeRepository>();
        fieldOfficeRepoMock
            .Setup(f => f.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FieldOffice>());
        fieldOfficeRepoMock
            .Setup(f => f.GetByTenantAndCodeIncludingDeletedAsync(tenantId, "R10-MAIN", It.IsAny<CancellationToken>()))
            .ReturnsAsync(deletedMainOffice);

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("admin", It.IsAny<CancellationToken>())).ReturnsAsync(adminRole);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("r10.admin@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("r10.admin@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse>());
        _clerkUserServiceMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_r10_admin", FirstName = "Maria", LastName = "Santos" });

        var handlerWithOffices = new AdminCreateUserCommandHandler(
            _clerkUserServiceMock.Object,
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _roleRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _tenantContextServiceMock.Object,
            _currentUserServiceMock.Object,
            _userAuthorizationServiceMock.Object,
            _unitOfWorkMock.Object,
            _loggerMock.Object,
            fieldOfficeRepository: fieldOfficeRepoMock.Object,
            emailService: _emailServiceMock.Object);

        var command = new AdminCreateUserCommand(
            Email: "r10.admin@ntc.gov.ph",
            FirstName: "Maria",
            LastName: "Santos",
            RoleKey: "admin",
            TenantId: tenantId,
            FieldOfficeId: null);

        var result = await handlerWithOffices.Handle(command, CancellationToken.None);

        result.FieldOfficeId.Should().Be(deletedMainOffice.Id);
        deletedMainOffice.IsDeleted.Should().BeFalse();
        deletedMainOffice.IsActive.Should().BeTrue();
        fieldOfficeRepoMock.Verify(f => f.AddAsync(It.IsAny<FieldOffice>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldReconcileExistingClerkUser_WhenReactivatingSoftDeletedLocalUser()
    {
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region XI", Code = "R11", IsActive = true };
        var adminRole = new Role { Id = Guid.NewGuid(), Key = "admin", Name = "Administrator" };
        var deletedUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_existing_11",
            Email = "recreate.admin@ntc.gov.ph",
            FirstName = "Old",
            LastName = "Name",
            IsDeleted = true
        };
        var existingClerk = new ClerkUserResponse
        {
            Id = "user_clerk_existing_11",
            FirstName = "Old",
            LastName = "Name"
        };

        _tenantRepositoryMock.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        _userAuthorizationServiceMock.Setup(u => u.HasRoleAsync("superadmin", It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _roleRepositoryMock.Setup(r => r.GetByKeyAsync("admin", It.IsAny<CancellationToken>())).ReturnsAsync(adminRole);
        _userRepositoryMock.Setup(u => u.GetByEmailAsync("recreate.admin@ntc.gov.ph", It.IsAny<CancellationToken>())).ReturnsAsync(deletedUser);
        _clerkUserServiceMock.Setup(c => c.GetUsersByEmailAsync("recreate.admin@ntc.gov.ph")).ReturnsAsync(new List<ClerkUserResponse> { existingClerk });
        _clerkUserServiceMock.Setup(c => c.UpdateUserAsync("user_clerk_existing_11", It.IsAny<UpdateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_existing_11", FirstName = "New", LastName = "Admin" });

        var command = new AdminCreateUserCommand(
            Email: "recreate.admin@ntc.gov.ph",
            FirstName: "New",
            LastName: "Admin",
            RoleKey: "admin",
            TenantId: tenantId);

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Id.Should().Be(deletedUser.Id);
        result.AuthUserId.Should().Be("user_clerk_existing_11");
        deletedUser.IsDeleted.Should().BeFalse();
        deletedUser.FirstName.Should().Be("New");
        _clerkUserServiceMock.Verify(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()), Times.Never);
        _clerkUserServiceMock.Verify(c => c.UpdateUserAsync("user_clerk_existing_11", It.IsAny<UpdateClerkUserPayload>()), Times.Once);
    }

    [Fact]
    public void AdministrativeIdentityPolicy_ShouldTreatSystemAdminAsSuperAdmin()
    {
        EDGE.Domain.Authorization.AdministrativeIdentityPolicy.IsSuperAdminRole("system_admin").Should().BeTrue();
        EDGE.Domain.Authorization.AdministrativeIdentityPolicy.IsSuperAdminRole("systemadmin").Should().BeTrue();
        EDGE.Domain.Authorization.AdministrativeIdentityPolicy.IsSuperAdminRole("admin").Should().BeFalse();
    }
}
