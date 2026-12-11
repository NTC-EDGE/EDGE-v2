using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Queries.GetAllApplications;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Feedback.Queries.GetFeedbacks;
using EDGE.Application.Tenants.DTOs;
using EDGE.Application.Tenants.Queries.GetTenantTransactions;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Services;
using FeedbackEntity = EDGE.Domain.Entities.Feedback;

namespace EDGE.Application.UnitTests.Authorization;

public class SystemAdminDataVisibilityTests
{
    private static ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"SystemAdminVisibilityTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    private static (RegionalConfigurationService Service, ApplicationDbContext Db) CreateRegionalConfigService()
    {
        var db = CreateDbContext();
        var configRepo = new SystemConfigRepository(db);
        var uowMock = new Mock<IUnitOfWork>();
        uowMock
            .Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => db.SaveChangesAsync(ct));

        var service = new RegionalConfigurationService(db, configRepo, uowMock.Object);
        return (service, db);
    }

    [Fact]
    public async Task RegionalConfigurationService_ShouldDefaultToAllowed_AndPersistPerTenantIndependently()
    {
        var (service, db) = CreateRegionalConfigService();
        using var _ = db;

        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var regionId = Guid.NewGuid();

        db.Regions.Add(new Region { Id = regionId, Code = "R10", Name = "Region X", IsActive = true });
        db.Tenants.AddRange(
            new Tenant { Id = tenantA, Code = "NTC-R10", Name = "Region X", RegionId = regionId, IsActive = true },
            new Tenant { Id = tenantB, Code = "NTC-R11", Name = "Region XI", RegionId = regionId, IsActive = true });
        await db.SaveChangesAsync();

        // Default is allowed (true)
        (await service.IsSystemAdminDataVisibleAsync(tenantA)).Should().BeTrue();
        (await service.IsSystemAdminDataVisibleAsync(tenantB)).Should().BeTrue();
        (await service.GetSystemAdminHiddenTenantIdsAsync()).Should().BeEmpty();

        // Restrict Tenant A only
        var cfgA = await service.GetConfigurationAsync(tenantA);
        cfgA.AllowSystemAdminDataVisibility.Should().BeTrue();
        cfgA.AllowSystemAdminDataVisibility = false;
        var savedA = await service.UpdateConfigurationAsync(cfgA);
        savedA.AllowSystemAdminDataVisibility.Should().BeFalse();

        // Tenant A restricted, Tenant B still allowed
        (await service.IsSystemAdminDataVisibleAsync(tenantA)).Should().BeFalse();
        (await service.IsSystemAdminDataVisibleAsync(tenantB)).Should().BeTrue();

        var hiddenIds = await service.GetSystemAdminHiddenTenantIdsAsync();
        hiddenIds.Should().BeEquivalentTo(new[] { tenantA });
    }

    [Fact]
    public async Task TenantDataVisibilityService_ExternalSuperAdmin_IsBlockedFromRestrictedTenant_AndCannotModifyToggle()
    {
        var (regService, db) = CreateRegionalConfigService();
        using var _ = db;

        var regionId = Guid.NewGuid();
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var superAdminUserId = Guid.NewGuid();

        db.Regions.Add(new Region { Id = regionId, Code = "R1", Name = "Region I", IsActive = true });
        db.Tenants.AddRange(
            new Tenant { Id = tenantA, Code = "NTC-R1", Name = "Region I", RegionId = regionId, IsActive = true },
            new Tenant { Id = tenantB, Code = "NTC-R2", Name = "Region II", RegionId = regionId, IsActive = true });
        db.Users.Add(new User
        {
            Id = superAdminUserId,
            AuthUserId = "clerk_superadmin",
            Email = "sysadmin@ntc.gov.ph",
            FirstName = "Central",
            LastName = "Admin",
            IsSuperAdmin = true
        });
        await db.SaveChangesAsync();

        var cfgA = await regService.GetConfigurationAsync(tenantA);
        cfgA.AllowSystemAdminDataVisibility = false;
        await regService.UpdateConfigurationAsync(cfgA);

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("clerk_superadmin");
        currentUserMock.Setup(u => u.Email).Returns("sysadmin@ntc.gov.ph");

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var visibilityService = new TenantDataVisibilityService(
            db,
            currentUserMock.Object,
            tenantContextMock.Object,
            regService);

        (await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(tenantA)).Should().BeFalse();
        (await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(tenantB)).Should().BeTrue();
        (await visibilityService.GetRestrictedTenantIdsForCurrentUserAsync()).Should().BeEquivalentTo(new[] { tenantA });
        (await visibilityService.CanCurrentUserModifySystemAdminVisibilityAsync(tenantA)).Should().BeFalse();
    }

    [Fact]
    public async Task TenantDataVisibilityService_RegionalMemberOfRestrictedTenant_RetainsFullAccess_AndCanModifyToggle()
    {
        var (regService, db) = CreateRegionalConfigService();
        using var _ = db;

        var regionId = Guid.NewGuid();
        var tenantA = Guid.NewGuid();
        var roleId = Guid.NewGuid();
        var regionalAdminUserId = Guid.NewGuid();

        db.Regions.Add(new Region { Id = regionId, Code = "R7", Name = "Region VII", IsActive = true });
        db.Tenants.Add(new Tenant { Id = tenantA, Code = "NTC-R7", Name = "Region VII", RegionId = regionId, IsActive = true });
        db.Roles.Add(new Role { Id = roleId, Name = "Tenant Admin", Key = "tenant_admin", TenantId = tenantA });
        db.Users.Add(new User
        {
            Id = regionalAdminUserId,
            AuthUserId = "clerk_reg_admin",
            Email = "admin.r7@ntc.gov.ph",
            FirstName = "Region",
            LastName = "Admin",
            IsSuperAdmin = true // Even if user also holds SuperAdmin flag, direct membership in Tenant A grants access
        });
        db.TenantMembers.Add(new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenantA,
            UserId = regionalAdminUserId,
            RoleId = roleId,
            IsVacant = false
        });
        await db.SaveChangesAsync();

        var cfgA = await regService.GetConfigurationAsync(tenantA);
        cfgA.AllowSystemAdminDataVisibility = false;
        await regService.UpdateConfigurationAsync(cfgA);

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("clerk_reg_admin");
        currentUserMock.Setup(u => u.Email).Returns("admin.r7@ntc.gov.ph");

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var visibilityService = new TenantDataVisibilityService(
            db,
            currentUserMock.Object,
            tenantContextMock.Object,
            regService);

        (await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(tenantA)).Should().BeTrue();
        (await visibilityService.GetRestrictedTenantIdsForCurrentUserAsync()).Should().BeEmpty();
        (await visibilityService.CanCurrentUserModifySystemAdminVisibilityAsync(tenantA)).Should().BeTrue();
    }

    [Fact]
    public async Task GetTenantTransactionsQueryHandler_ShouldReturnEmpty_WhenRestrictedForExternalSuperAdmin()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock
            .Setup(r => r.GetTenantTransactionsAsync(tenantB, null, 1, 10, It.IsAny<CancellationToken>()))
            .ReturnsAsync((new List<TenantTransactionDto>
            {
                new(Guid.NewGuid(), "OR-001", "Juan Dela Cruz", "Radio Permit", 500m, "Paid", DateTime.UtcNow)
            }, 1));

        var visibilityMock = new Mock<ITenantDataVisibilityService>();
        visibilityMock
            .Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantA, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        visibilityMock
            .Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantB, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var handler = new GetTenantTransactionsQueryHandler(tenantRepoMock.Object, visibilityMock.Object);

        var restrictedResult = await handler.Handle(new GetTenantTransactionsQuery(tenantA, null, 1, 10), CancellationToken.None);
        restrictedResult.Data.Should().BeEmpty();
        restrictedResult.TotalCount.Should().Be(0);
        tenantRepoMock.Verify(r => r.GetTenantTransactionsAsync(tenantA, It.IsAny<string?>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()), Times.Never);

        var allowedResult = await handler.Handle(new GetTenantTransactionsQuery(tenantB, null, 1, 10), CancellationToken.None);
        allowedResult.Data.Should().HaveCount(1);
        allowedResult.TotalCount.Should().Be(1);
    }

    [Fact]
    public async Task GetAllApplicationsQueryHandler_ShouldExcludeRestrictedTenants_ForExternalSuperAdmin()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        var appRepoMock = new Mock<IApplicationFullRepository>();
        List<Guid>? capturedTenantIds = null;
        appRepoMock
            .Setup(r => r.GetPagedApplicationSummaryDtosAsync(
                It.IsAny<ApplicationStatus?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<Guid?>(),
                It.IsAny<string?>(),
                It.IsAny<int>(),
                It.IsAny<int>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<Guid?>(),
                It.IsAny<List<Guid>?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<CancellationToken>()))
            .Callback<ApplicationStatus?, string?, string?, Guid?, string?, int, int, string?, string?, Guid?, List<Guid>?, string?, string?, string?, CancellationToken>(
                (_, _, _, _, _, _, _, _, _, _, tenantIds, _, _, _, _) => capturedTenantIds = tenantIds)
            .ReturnsAsync(new PagedApplicationListDto());

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns(Guid.NewGuid().ToString());

        var authMock = new Mock<IUserAuthorizationService>();
        authMock.Setup(a => a.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);
        tenantContextMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { tenantA, tenantB });

        var visibilityMock = new Mock<ITenantDataVisibilityService>();
        visibilityMock.Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantA, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        visibilityMock.Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantB, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        visibilityMock.Setup(v => v.GetRestrictedTenantIdsForCurrentUserAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new HashSet<Guid> { tenantA });

        var handler = new GetAllApplicationsQueryHandler(
            appRepoMock.Object,
            currentUserMock.Object,
            new Mock<IUserRepository>().Object,
            authMock.Object,
            tenantContextMock.Object,
            new Mock<ITenantMemberRepository>().Object,
            new Mock<IFieldOfficeRepository>().Object,
            null,
            visibilityMock.Object);

        // Global query excludes Tenant A and only passes Tenant B
        await handler.Handle(new GetAllApplicationsQuery(Scope: "all"), CancellationToken.None);
        capturedTenantIds.Should().NotBeNull();
        capturedTenantIds.Should().BeEquivalentTo(new[] { tenantB });

        // Direct query for restricted Tenant A returns empty without hitting repository
        appRepoMock.Invocations.Clear();
        var directResult = await handler.Handle(new GetAllApplicationsQuery(Scope: "all", TenantId: tenantA), CancellationToken.None);
        directResult.Succeeded.Should().BeTrue();
        directResult.Data!.Items.Should().BeEmpty();
        appRepoMock.Invocations.Should().BeEmpty();
    }

    [Fact]
    public async Task GetFeedbacksQueryHandler_ShouldExcludeRestrictedTenantFeedback_ForExternalSuperAdmin()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        var feedbackRepoMock = new Mock<IFeedbackRepository>();
        feedbackRepoMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FeedbackEntity>
            {
                new() { Id = Guid.NewGuid(), TenantId = tenantA, Subject = "Secret R1", Message = "Private", Rating = 5, CreatedAt = DateTime.UtcNow },
                new() { Id = Guid.NewGuid(), TenantId = tenantB, Subject = "Visible R2", Message = "Public", Rating = 4, CreatedAt = DateTime.UtcNow },
                new() { Id = Guid.NewGuid(), TenantId = null, Subject = "Central Office", Message = "General", Rating = 5, CreatedAt = DateTime.UtcNow }
            });

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant>
            {
                new() { Id = tenantA, Name = "Region I", Code = "NTC-R1" },
                new() { Id = tenantB, Name = "Region II", Code = "NTC-R2" }
            });

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);
        tenantContextMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { tenantA, tenantB });

        var visibilityMock = new Mock<ITenantDataVisibilityService>();
        visibilityMock.Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantA, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        visibilityMock.Setup(v => v.GetRestrictedTenantIdsForCurrentUserAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new HashSet<Guid> { tenantA });

        var handler = new GetFeedbacksQueryHandler(
            feedbackRepoMock.Object,
            tenantRepoMock.Object,
            tenantContextMock.Object,
            visibilityMock.Object);

        // Global query excludes Tenant A
        var globalFeedbacks = await handler.Handle(new GetFeedbacksQuery(null), CancellationToken.None);
        globalFeedbacks.Should().HaveCount(2);
        globalFeedbacks.Should().NotContain(f => f.TenantId == tenantA);

        // Direct query for Tenant A returns empty
        var restrictedFeedbacks = await handler.Handle(new GetFeedbacksQuery(tenantA), CancellationToken.None);
        restrictedFeedbacks.Should().BeEmpty();
    }
}
