using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Auth.Commands.VerifyStaffSession;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Authorization;

public class TenantAdminRbacTests : IDisposable
{
    private readonly ApplicationDbContext _dbContext;

    public TenantAdminRbacTests()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"TenantAdminRbacTests_{Guid.NewGuid()}")
            .Options;
        _dbContext = new ApplicationDbContext(options);
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }

    [Theory]
    [InlineData("admin", true)]
    [InlineData("r4a.admin", true)]
    [InlineData("ntcr7.regional_director", true)]
    [InlineData("region_7_admin", true)]
    [InlineData("Region VII Administrator", true)]
    [InlineData("evaluator", false)]
    [InlineData("r4a.evaluator", false)]
    [InlineData("cashier", false)]
    public void AdministrativeIdentityPolicy_ShouldRecognizeTenantPrefixedAdminRoles_AndNeverPromoteToSuperAdmin(
        string roleKey,
        bool expectedIsAdmin)
    {
        AdministrativeIdentityPolicy.IsAdministrativeRole(roleKey).Should().Be(expectedIsAdmin);
        AdministrativeIdentityPolicy.IsSuperAdminRole(roleKey).Should().BeFalse();
    }

    [Fact]
    public void PermissionsCatalog_ShouldExposeRegionalAdminPermissionsInInternalScope_AndKeepPlatformPermissionsInSystemAdmin()
    {
        var internalKeys = Permissions.InternalPermissions.Select(p => p.Key).ToHashSet();
        var systemAdminKeys = Permissions.SystemAdminPermissions.Select(p => p.Key).ToHashSet();

        internalKeys.Should().Contain(Permissions.ManageUsers);
        internalKeys.Should().Contain(Permissions.ManageTenantMembers);
        internalKeys.Should().Contain(Permissions.ManageAnnouncements);
        internalKeys.Should().Contain(Permissions.UpdateTenants);
        internalKeys.Should().Contain(Permissions.ViewAuditLogs);

        systemAdminKeys.Should().Contain(Permissions.SystemAdmin);
        systemAdminKeys.Should().Contain(Permissions.CreateTenants);
        systemAdminKeys.Should().Contain(Permissions.DeleteTenants);
        systemAdminKeys.Should().Contain(Permissions.SupportDiagnostics);
        internalKeys.Should().NotContain(Permissions.SystemAdmin);
    }

    [Fact]
    public async Task NewTenantAdmin_WithSeededAdminRole_ShouldHaveAllRegionalPermissionsInOwnTenant_AndZeroInOtherTenant()
    {
        var tenantA = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VII", Code = "NTC-R7", IsActive = true };
        var tenantB = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VIII", Code = "NTC-R8", IsActive = true };
        var adminRole = new Role { Id = Guid.NewGuid(), Name = "Administrator", Key = "admin", TenantId = null, IsSystemRole = false };
        var user = new User { Id = Guid.NewGuid(), AuthUserId = "user_r7_admin", Email = "r7admin@ntc.gov.ph", FirstName = "Region", LastName = "Admin", IsSuperAdmin = false };
        var membership = new TenantMember { Id = Guid.NewGuid(), TenantId = tenantA.Id, UserId = user.Id, RoleId = adminRole.Id, Division = "Admin", Position = "Regional Admin" };

        _dbContext.Tenants.AddRange(tenantA, tenantB);
        _dbContext.Roles.Add(adminRole);
        _dbContext.Users.Add(user);
        _dbContext.TenantMembers.Add(membership);
        _dbContext.RolePermissions.AddRange(
            Permissions.InternalPermissions.Select(p => new RolePermission
            {
                Id = Guid.NewGuid(),
                RoleId = adminRole.Id,
                PermissionKey = p.Key
            }));
        await _dbContext.SaveChangesAsync();

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(s => s.UserId).Returns(user.AuthUserId);
        currentUserMock.Setup(s => s.Email).Returns(user.Email);

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(r => r.ResolveCurrentUserAsync(It.IsAny<ICurrentUserService>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        // Tenant A (own tenant)
        var tenantContextOwn = new Mock<ITenantContextService>();
        tenantContextOwn.Setup(t => t.TenantId).Returns(tenantA.Id);
        var authOwn = new UserAuthorizationService(currentUserMock.Object, tenantContextOwn.Object, userRepoMock.Object, _dbContext, Mock.Of<ILogger<UserAuthorizationService>>());

        (await authOwn.HasPermissionAsync(Permissions.ManageUsers)).Should().BeTrue();
        (await authOwn.HasPermissionAsync(Permissions.ManageTenantMembers)).Should().BeTrue();
        (await authOwn.HasPermissionAsync(Permissions.ManageAnnouncements)).Should().BeTrue();
        (await authOwn.HasPermissionAsync(Permissions.UpdateTenants)).Should().BeTrue();
        (await authOwn.HasPermissionAsync(Permissions.ViewAuditLogs)).Should().BeTrue();
        (await authOwn.HasPermissionAsync(Permissions.SystemAdmin)).Should().BeFalse("Regional Admin must not silently receive global SystemAdmin");
        (await authOwn.HasRoleAsync(SystemRoles.SuperAdmin)).Should().BeFalse("Regional Admin must not pass SuperAdmin role checks");

        // Tenant B (other tenant)
        var tenantContextOther = new Mock<ITenantContextService>();
        tenantContextOther.Setup(t => t.TenantId).Returns(tenantB.Id);
        var authOther = new UserAuthorizationService(currentUserMock.Object, tenantContextOther.Object, userRepoMock.Object, _dbContext, Mock.Of<ILogger<UserAuthorizationService>>());

        (await authOther.HasPermissionAsync(Permissions.ManageTenantMembers)).Should().BeFalse("Regional Admin of Region VII must not have permissions in Region VIII");

        // TenantContextService strict tenant membership isolation
        var httpContextAccessor = new Mock<IHttpContextAccessor>();
        httpContextAccessor.Setup(h => h.HttpContext).Returns(new DefaultHttpContext());
        var realTenantContext = new TenantContextService(httpContextAccessor.Object, currentUserMock.Object, _dbContext);

        (await realTenantContext.IsUserActiveMemberAsync(tenantA.Id)).Should().BeTrue();
        (await realTenantContext.IsUserActiveMemberAsync(tenantB.Id)).Should().BeFalse("Non-SuperAdmin regional admin must not have cross-tenant membership");
    }

    [Fact]
    public async Task ReassignedUser_UnassignedFromTenant1Evaluator_AndAssignedToTenant2Director_ShouldOnlyHaveNewRolePermissions()
    {
        var tenant1 = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region I", Code = "NTC-R1", IsActive = true };
        var tenant2 = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region II", Code = "NTC-R2", IsActive = true };
        var evaluatorRole = new Role { Id = Guid.NewGuid(), Name = "Evaluator", Key = "evaluator", TenantId = null };
        var directorRole = new Role { Id = Guid.NewGuid(), Name = "Regional Director", Key = "regional_director", TenantId = null };
        var user = new User { Id = Guid.NewGuid(), AuthUserId = "user_promoted_01", Email = "officer@ntc.gov.ph", FirstName = "Maria", LastName = "Santos", IsSuperAdmin = false };

        // Old membership in Tenant 1 was unassigned (soft-deleted)
        var oldMembership = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant1.Id,
            UserId = user.Id,
            RoleId = evaluatorRole.Id,
            Division = "Licensing",
            Position = "Evaluator",
            IsDeleted = true
        };

        // New active membership in Tenant 2 as Regional Director
        var newMembership = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant2.Id,
            UserId = user.Id,
            RoleId = directorRole.Id,
            Division = "Office of the Regional Director",
            Position = "Regional Director",
            IsDeleted = false,
            IsVacant = false
        };

        _dbContext.Tenants.AddRange(tenant1, tenant2);
        _dbContext.Roles.AddRange(evaluatorRole, directorRole);
        _dbContext.Users.Add(user);
        _dbContext.TenantMembers.AddRange(oldMembership, newMembership);
        _dbContext.RolePermissions.AddRange(
            new RolePermission { Id = Guid.NewGuid(), RoleId = evaluatorRole.Id, PermissionKey = Permissions.SubmitApplication },
            new RolePermission { Id = Guid.NewGuid(), RoleId = directorRole.Id, PermissionKey = Permissions.ApproveApplication },
            new RolePermission { Id = Guid.NewGuid(), RoleId = directorRole.Id, PermissionKey = Permissions.ManageTenantMembers }
        );
        await _dbContext.SaveChangesAsync();

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(s => s.UserId).Returns(user.AuthUserId);
        currentUserMock.Setup(s => s.Email).Returns(user.Email);

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(r => r.ResolveCurrentUserAsync(It.IsAny<ICurrentUserService>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        // Tenant 1 (unassigned) -> ZERO permissions & NOT active member
        var tenant1Context = new Mock<ITenantContextService>();
        tenant1Context.Setup(t => t.TenantId).Returns(tenant1.Id);
        var authTenant1 = new UserAuthorizationService(currentUserMock.Object, tenant1Context.Object, userRepoMock.Object, _dbContext, Mock.Of<ILogger<UserAuthorizationService>>());

        (await authTenant1.HasPermissionAsync(Permissions.SubmitApplication)).Should().BeFalse("Old Evaluator permission must be revoked after unassignment");
        (await authTenant1.HasPermissionAsync(Permissions.ApproveApplication)).Should().BeFalse("Director permission in Tenant 2 must not grant access to unassigned Tenant 1");

        // Tenant 2 (newly assigned) -> ONLY Regional Director permissions (no old SubmitApplication)
        var tenant2Context = new Mock<ITenantContextService>();
        tenant2Context.Setup(t => t.TenantId).Returns(tenant2.Id);
        var authTenant2 = new UserAuthorizationService(currentUserMock.Object, tenant2Context.Object, userRepoMock.Object, _dbContext, Mock.Of<ILogger<UserAuthorizationService>>());

        (await authTenant2.HasPermissionAsync(Permissions.ApproveApplication)).Should().BeTrue();
        (await authTenant2.HasPermissionAsync(Permissions.ManageTenantMembers)).Should().BeTrue();
        (await authTenant2.HasPermissionAsync(Permissions.SubmitApplication)).Should().BeFalse("Old Evaluator role permission must not leak into Tenant 2");
        (await authTenant2.HasRoleAsync("evaluator")).Should().BeFalse("Old unassigned Evaluator role must be removed");
        (await authTenant2.HasRoleAsync("regional_director")).Should().BeTrue();
    }

    [Fact]
    public async Task AdminCreateUser_WithExplicitRoleId_ShouldAssignExactTenantCustomRole_AndRejectForeignTenantRole()
    {
        var tenantA = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VII", Code = "NTC-R7", IsActive = true };
        var tenantB = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VIII", Code = "NTC-R8", IsActive = true };
        var customRoleA = new Role { Id = Guid.NewGuid(), Name = "Administrator (NTC-R7)", Key = "ntcr7.admin", TenantId = tenantA.Id, IsSystemRole = false };
        var foreignRoleB = new Role { Id = Guid.NewGuid(), Name = "Administrator (NTC-R8)", Key = "ntcr8.admin", TenantId = tenantB.Id, IsSystemRole = false };

        var clerkMock = new Mock<IClerkUserService>();
        clerkMock.Setup(c => c.GetUsersByEmailAsync(It.IsAny<string>())).ReturnsAsync(new List<ClerkUserResponse>());
        clerkMock.Setup(c => c.CreateUserAsync(It.IsAny<CreateClerkUserPayload>()))
            .ReturnsAsync(new ClerkUserResponse { Id = "user_clerk_new" });

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(r => r.GetByEmailAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);

        TenantMember? capturedMember = null;
        var memberRepoMock = new Mock<ITenantMemberRepository>();
        memberRepoMock.Setup(r => r.AddAsync(It.IsAny<TenantMember>(), It.IsAny<CancellationToken>()))
            .Callback<TenantMember, CancellationToken>((m, _) => capturedMember = m)
            .Returns(Task.CompletedTask);

        var roleRepoMock = new Mock<IRoleRepository>();
        roleRepoMock.Setup(r => r.GetByIdAsync(customRoleA.Id, It.IsAny<CancellationToken>())).ReturnsAsync(customRoleA);
        roleRepoMock.Setup(r => r.GetByIdAsync(foreignRoleB.Id, It.IsAny<CancellationToken>())).ReturnsAsync(foreignRoleB);

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock.Setup(r => r.GetByIdAsync(tenantA.Id, It.IsAny<CancellationToken>())).ReturnsAsync(tenantA);

        var tenantContextMock = new Mock<ITenantContextService>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var authServiceMock = new Mock<IUserAuthorizationService>();
        authServiceMock.Setup(a => a.HasRoleAsync(SystemRoles.SuperAdmin, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var handler = new AdminCreateUserCommandHandler(
            clerkMock.Object,
            userRepoMock.Object,
            memberRepoMock.Object,
            roleRepoMock.Object,
            tenantRepoMock.Object,
            tenantContextMock.Object,
            currentUserMock.Object,
            authServiceMock.Object,
            Mock.Of<IUnitOfWork>(),
            Mock.Of<ILogger<AdminCreateUserCommandHandler>>());

        // Valid custom RoleId for Tenant A
        var result = await handler.Handle(new AdminCreateUserCommand(
            Email: "customadmin@ntc-r7.gov.ph",
            FirstName: "Juan",
            LastName: "Dela Cruz",
            RoleKey: "evaluator", // intentionally mismatched key to prove RoleId takes precedence
            TenantId: tenantA.Id,
            SendInvitation: false,
            RoleId: customRoleA.Id), CancellationToken.None);

        result.RoleKey.Should().Be("ntcr7.admin");
        capturedMember.Should().NotBeNull();
        capturedMember!.RoleId.Should().Be(customRoleA.Id);

        // Foreign tenant RoleId must be rejected
        var act = async () => await handler.Handle(new AdminCreateUserCommand(
            Email: "foreign@ntc-r7.gov.ph",
            FirstName: "Pedro",
            LastName: "Penduko",
            TenantId: tenantA.Id,
            SendInvitation: false,
            RoleId: foreignRoleB.Id), CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*not valid for this regional tenant*");
    }

    [Fact]
    public async Task VerifyStaffSession_ForNewTenantCustomAdmin_ShouldReturnExactDbPermissions_AndIsSuperAdminFalse()
    {
        var regionId = Guid.NewGuid();
        var region = new Region { Id = regionId, Code = "R7", Name = "Central Visayas", IsActive = true };
        var tenant = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VII", Code = "NTC-R7", RegionId = regionId, IsActive = true };
        var customAdminRole = new Role { Id = Guid.NewGuid(), Name = "Region VII Admin", Key = "ntcr7.admin", TenantId = tenant.Id };
        var user = new User { Id = Guid.NewGuid(), AuthUserId = "user_r7_custom", Email = "admin@ntc-r7.gov.ph", FirstName = "Ana", LastName = "Reyes", IsSuperAdmin = false };
        var membership = new TenantMember { Id = Guid.NewGuid(), TenantId = tenant.Id, UserId = user.Id, RoleId = customAdminRole.Id, Role = customAdminRole };

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(s => s.UserId).Returns(user.AuthUserId);
        currentUserMock.Setup(s => s.Email).Returns(user.Email);

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(r => r.ResolveCurrentUserAsync(It.IsAny<ICurrentUserService>(), It.IsAny<CancellationToken>())).ReturnsAsync(user);

        var memberRepoMock = new Mock<ITenantMemberRepository>();
        memberRepoMock.Setup(r => r.GetMembersByUserAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<TenantMember> { membership });

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock.Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Tenant> { tenant });

        var geoRepoMock = new Mock<IGeographicRepository>();
        geoRepoMock.Setup(r => r.GetRegionsAsync(true, It.IsAny<CancellationToken>())).ReturnsAsync(new List<Region> { region });

        var roleRepoMock = new Mock<IRoleRepository>();
        roleRepoMock.Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Role> { customAdminRole });

        var rolePermRepoMock = new Mock<IRolePermissionRepository>();
        rolePermRepoMock.Setup(r => r.GetPermissionKeysForRoleAsync(customAdminRole.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<string> { Permissions.UpdateTenants, Permissions.ManageTenantMembers, Permissions.ManageAnnouncements });

        var handler = new VerifyStaffSessionCommandHandler(
            currentUserMock.Object,
            userRepoMock.Object,
            memberRepoMock.Object,
            tenantRepoMock.Object,
            geoRepoMock.Object,
            roleRepoMock.Object,
            rolePermRepoMock.Object,
            Mock.Of<IUnitOfWork>());

        var response = await handler.Handle(new VerifyStaffSessionCommand("R7"), CancellationToken.None);

        response.Succeeded.Should().BeTrue();
        response.Data.Should().NotBeNull();
        response.Data!.IsSuperAdmin.Should().BeFalse();
        response.Data.EffectivePermissions.Should().Contain(Permissions.UpdateTenants);
        response.Data.EffectivePermissions.Should().Contain(Permissions.ManageTenantMembers);
        response.Data.EffectivePermissions.Should().Contain(Permissions.ManageAnnouncements);
        response.Data.EffectivePermissions.Should().NotContain(Permissions.SystemAdmin);
        response.Data.EffectivePermissions.Should().NotContain(Permissions.ReceiptsIssue, "Revoked/unassigned permissions must not be silently granted");
    }
}
