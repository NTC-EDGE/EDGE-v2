using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Announcements.Commands.CreateAnnouncement;
using EDGE.Application.Announcements.Commands.DeleteAnnouncement;
using EDGE.Application.Announcements.Commands.TogglePublishAnnouncement;
using EDGE.Application.Announcements.Commands.UpdateAnnouncement;
using EDGE.Application.Announcements.Queries.GetAnnouncementFeed;
using EDGE.Application.Announcements.Queries.GetManagedAnnouncements;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Announcements;

public class AnnouncementScopingAndAuthorizationTests : IDisposable
{
    private readonly ApplicationDbContext _dbContext;
    private readonly SystemAnnouncementRepository _announcementRepo;
    private readonly TenantRepository _tenantRepo;
    private readonly UserRepository _userRepo;

    private readonly Tenant _tenantA;
    private readonly Tenant _tenantB;

    public AnnouncementScopingAndAuthorizationTests()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"AnnouncementTests_{Guid.NewGuid()}")
            .Options;
        _dbContext = new ApplicationDbContext(options);
        _announcementRepo = new SystemAnnouncementRepository(_dbContext);
        _tenantRepo = new TenantRepository(_dbContext);
        _userRepo = new UserRepository(_dbContext);

        var regionA = new Region { Id = Guid.NewGuid(), Code = "R4A", Name = "CALABARZON" };
        var regionB = new Region { Id = Guid.NewGuid(), Code = "R7", Name = "Central Visayas" };
        _dbContext.Regions.AddRange(regionA, regionB);

        _tenantA = new Tenant
        {
            Id = Guid.NewGuid(),
            Name = "NTC Region IV-A",
            Code = "NTC-R4A",
            RegionId = regionA.Id,
            IsActive = true
        };
        _tenantB = new Tenant
        {
            Id = Guid.NewGuid(),
            Name = "NTC Region VII",
            Code = "NTC-R7",
            RegionId = regionB.Id,
            IsActive = true
        };

        _dbContext.Tenants.AddRange(_tenantA, _tenantB);
        _dbContext.SaveChanges();
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }

    private static Mock<ITenantContextService> BuildTenantContext(
        bool isSuperAdmin,
        Guid? activeHeaderTenantId,
        params Guid[] memberTenantIds)
    {
        var mock = new Mock<ITenantContextService>();
        mock.Setup(x => x.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(isSuperAdmin);
        mock.Setup(x => x.TenantId).Returns(activeHeaderTenantId);
        mock.Setup(x => x.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(memberTenantIds.ToList());
        mock.Setup(x => x.IsUserActiveMemberAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Guid tid, CancellationToken _) => isSuperAdmin || memberTenantIds.Contains(tid));
        mock.Setup(x => x.EnsureUserActiveMemberAsync(It.IsAny<Guid>(), It.IsAny<string?>(), It.IsAny<CancellationToken>()))
            .Returns((Guid tid, string? msg, CancellationToken _) =>
            {
                if (!isSuperAdmin && !memberTenantIds.Contains(tid))
                {
                    throw new UnauthorizedAccessException(msg ?? "Unauthorized tenant access");
                }
                return Task.CompletedTask;
            });
        return mock;
    }

    private static Mock<ICurrentUserService> BuildCurrentUser(string? authUserId, string? email, string? fullName = "Test User")
    {
        var mock = new Mock<ICurrentUserService>();
        mock.Setup(x => x.UserId).Returns(authUserId);
        mock.Setup(x => x.Email).Returns(email);
        mock.Setup(x => x.FullName).Returns(fullName);
        return mock;
    }

    [Fact]
    public async Task SystemAdmin_CanCreate_SystemWide_And_SpecificTenant_Announcements()
    {
        var tenantCtx = BuildTenantContext(isSuperAdmin: true, activeHeaderTenantId: null, _tenantA.Id, _tenantB.Id);
        var currentUser = BuildCurrentUser("sa_1", "superadmin@ntc.gov.ph", "System Admin");
        var handler = new CreateAnnouncementCommandHandler(_announcementRepo, _tenantRepo, tenantCtx.Object, currentUser.Object, _dbContext);

        var sysDto = await handler.Handle(new CreateAnnouncementCommand(
            Title: "National Maintenance",
            Message: "Portal maintenance this Sunday.",
            Type: "Maintenance",
            IsActive: true,
            StartDate: null,
            EndDate: null,
            TargetAudience: "All",
            Scope: AnnouncementScopes.SystemWide,
            TenantId: _tenantA.Id // Should be cleared to null for SystemWide
        ), CancellationToken.None);

        sysDto.Scope.Should().Be(AnnouncementScopes.SystemWide);
        sysDto.TenantId.Should().BeNull();
        sysDto.CreatedBySystemAdmin.Should().BeTrue();
        sysDto.CanManage.Should().BeTrue();

        var regionalDto = await handler.Handle(new CreateAnnouncementCommand(
            Title: "Region IV-A Reminder",
            Message: "Renew permits before Friday.",
            Type: "Reminder",
            IsActive: true,
            StartDate: null,
            EndDate: null,
            TargetAudience: "Clients",
            Scope: AnnouncementScopes.Regional,
            TenantId: _tenantA.Id
        ), CancellationToken.None);

        regionalDto.Scope.Should().Be(AnnouncementScopes.Regional);
        regionalDto.TenantId.Should().Be(_tenantA.Id);
        regionalDto.TenantName.Should().Be("NTC Region IV-A");
        regionalDto.Type.Should().Be(AnnouncementTypes.Reminder);
        regionalDto.TargetAudience.Should().Be(AnnouncementAudiences.Clients);
        regionalDto.CreatedBySystemAdmin.Should().BeTrue();
    }

    [Fact]
    public async Task RegionalAdmin_CanCreateOwnRegion_AndIsBlockedFromSystemWideOrOtherTenant()
    {
        var tenantCtx = BuildTenantContext(isSuperAdmin: false, activeHeaderTenantId: _tenantA.Id, _tenantA.Id);
        var currentUser = BuildCurrentUser("ra_1", "admin.r4a@ntc.gov.ph", "Region IV-A Admin");
        var handler = new CreateAnnouncementCommandHandler(_announcementRepo, _tenantRepo, tenantCtx.Object, currentUser.Object, _dbContext);

        // Allowed: Regional announcement for own tenant
        var created = await handler.Handle(new CreateAnnouncementCommand(
            Title: "Regional Staff Briefing",
            Message: "Monthly calibration meeting.",
            Type: "Reminder",
            IsActive: true,
            StartDate: null,
            EndDate: null,
            TargetAudience: "Staff",
            Scope: AnnouncementScopes.Regional,
            TenantId: _tenantA.Id
        ), CancellationToken.None);

        created.Scope.Should().Be(AnnouncementScopes.Regional);
        created.TenantId.Should().Be(_tenantA.Id);
        created.CreatedBySystemAdmin.Should().BeFalse();

        // Blocked: System-wide announcement
        Func<Task> createSystemWide = () => handler.Handle(new CreateAnnouncementCommand(
            Title: "Illegal Global Notice",
            Message: "Should be blocked",
            Type: "Info",
            IsActive: true,
            StartDate: null,
            EndDate: null,
            TargetAudience: "All",
            Scope: AnnouncementScopes.SystemWide,
            TenantId: null
        ), CancellationToken.None);

        await createSystemWide.Should().ThrowAsync<UnauthorizedAccessException>();

        // Blocked: Other tenant's regional announcement
        Func<Task> createOtherTenant = () => handler.Handle(new CreateAnnouncementCommand(
            Title: "Cross-Region Notice",
            Message: "Should be blocked",
            Type: "Info",
            IsActive: true,
            StartDate: null,
            EndDate: null,
            TargetAudience: "All",
            Scope: AnnouncementScopes.Regional,
            TenantId: _tenantB.Id
        ), CancellationToken.None);

        await createOtherTenant.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task RegionalAdmin_CannotModifyOrDelete_SystemWide_OtherRegion_Or_SystemAdminAuthoredRegional()
    {
        var sysNotice = new SystemAnnouncement
        {
            Title = "Central Office Advisory",
            Message = "Global notice",
            Scope = AnnouncementScopes.SystemWide,
            TenantId = null,
            TargetAudience = AnnouncementAudiences.All,
            IsActive = true,
            CreatedBySystemAdmin = true
        };
        var saRegionalNotice = new SystemAnnouncement
        {
            Title = "Central Office Directive for R4A",
            Message = "Issued by System Admin",
            Scope = AnnouncementScopes.Regional,
            TenantId = _tenantA.Id,
            TargetAudience = AnnouncementAudiences.Staff,
            IsActive = true,
            CreatedBySystemAdmin = true
        };
        var otherTenantNotice = new SystemAnnouncement
        {
            Title = "Region VII Notice",
            Message = "R7 only",
            Scope = AnnouncementScopes.Regional,
            TenantId = _tenantB.Id,
            TargetAudience = AnnouncementAudiences.All,
            IsActive = true,
            CreatedBySystemAdmin = false
        };
        var ownRegionalNotice = new SystemAnnouncement
        {
            Title = "Region IV-A Own Notice",
            Message = "Editable by R4A admin",
            Scope = AnnouncementScopes.Regional,
            TenantId = _tenantA.Id,
            TargetAudience = AnnouncementAudiences.Clients,
            IsActive = true,
            CreatedBySystemAdmin = false
        };

        _dbContext.SystemAnnouncements.AddRange(sysNotice, saRegionalNotice, otherTenantNotice, ownRegionalNotice);
        await _dbContext.SaveChangesAsync();

        var tenantCtx = BuildTenantContext(isSuperAdmin: false, activeHeaderTenantId: _tenantA.Id, _tenantA.Id);
        var updateHandler = new UpdateAnnouncementCommandHandler(_announcementRepo, _tenantRepo, tenantCtx.Object, _dbContext);
        var toggleHandler = new TogglePublishAnnouncementCommandHandler(_announcementRepo, tenantCtx.Object, _dbContext);
        var deleteHandler = new DeleteAnnouncementCommandHandler(_announcementRepo, tenantCtx.Object, _dbContext);

        // System-Wide, SA-authored Regional, and Other-Region mutations must all throw UnauthorizedAccessException
        foreach (var protectedId in new[] { sysNotice.Id, saRegionalNotice.Id, otherTenantNotice.Id })
        {
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
                updateHandler.Handle(new UpdateAnnouncementCommand(protectedId, "Tampered", "Tampered", "Info", true, null, null, "All", "Regional", _tenantA.Id), CancellationToken.None));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
                toggleHandler.Handle(new TogglePublishAnnouncementCommand(protectedId, false), CancellationToken.None));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
                deleteHandler.Handle(new DeleteAnnouncementCommand(protectedId), CancellationToken.None));
        }

        // Own Regional notice can be updated, toggled, and deleted
        var updated = await updateHandler.Handle(
            new UpdateAnnouncementCommand(ownRegionalNotice.Id, "Updated R4A", "Updated body", "Reminder", true, null, null, "Clients", "Regional", _tenantA.Id),
            CancellationToken.None);
        updated.Title.Should().Be("Updated R4A");
        updated.Type.Should().Be("Reminder");

        var unpublished = await toggleHandler.Handle(new TogglePublishAnnouncementCommand(ownRegionalNotice.Id, false), CancellationToken.None);
        unpublished.IsActive.Should().BeFalse();

        var deleted = await deleteHandler.Handle(new DeleteAnnouncementCommand(ownRegionalNotice.Id), CancellationToken.None);
        deleted.Should().BeTrue();
    }

    [Fact]
    public async Task FeedQueries_ShouldEnforce_ClientTransactions_OfficerTenant_Audience_And_ScheduleWindows()
    {
        var now = DateTime.UtcNow;

        // Seed Client user with a SUBMITTED application in Tenant A and only a DRAFT in Tenant B
        var clientUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "clerk_client_1",
            Email = "applicant@example.com",
            FirstName = "Juan",
            LastName = "Dela Cruz"
        };
        _dbContext.Users.Add(clientUser);
        _dbContext.Applications.AddRange(
            new EDGE.Domain.Entities.Application
            {
                Id = Guid.NewGuid(),
                TenantId = _tenantA.Id,
                UserId = clientUser.Id,
                Status = ApplicationStatus.Submitted,
                ReferenceNumber = "APP-R4A-001"
            },
            new EDGE.Domain.Entities.Application
            {
                Id = Guid.NewGuid(),
                TenantId = _tenantB.Id,
                UserId = clientUser.Id,
                Status = ApplicationStatus.Draft, // Draft must NOT count as a submitted transaction
                ReferenceNumber = "APP-R7-DRAFT"
            }
        );

        // Seed announcements covering all scopes, audiences, and schedules
        _dbContext.SystemAnnouncements.AddRange(
            new SystemAnnouncement { Title = "SYS-ALL", Message = "M", Scope = "SystemWide", TargetAudience = "All", IsActive = true },
            new SystemAnnouncement { Title = "SYS-CLIENTS", Message = "M", Scope = "SystemWide", TargetAudience = "Clients", IsActive = true },
            new SystemAnnouncement { Title = "SYS-STAFF", Message = "M", Scope = "SystemWide", TargetAudience = "Staff", IsActive = true },
            new SystemAnnouncement { Title = "SYS-EXPIRED", Message = "M", Scope = "SystemWide", TargetAudience = "All", IsActive = true, EndDate = now.AddHours(-1) },
            new SystemAnnouncement { Title = "SYS-FUTURE", Message = "M", Scope = "SystemWide", TargetAudience = "All", IsActive = true, StartDate = now.AddHours(2) },
            new SystemAnnouncement { Title = "SYS-DRAFT", Message = "M", Scope = "SystemWide", TargetAudience = "All", IsActive = false },
            new SystemAnnouncement { Title = "R4A-ALL", Message = "M", Scope = "Regional", TenantId = _tenantA.Id, TargetAudience = "All", IsActive = true },
            new SystemAnnouncement { Title = "R4A-CLIENTS", Message = "M", Scope = "Regional", TenantId = _tenantA.Id, TargetAudience = "Clients", IsActive = true },
            new SystemAnnouncement { Title = "R4A-STAFF", Message = "M", Scope = "Regional", TenantId = _tenantA.Id, TargetAudience = "Staff", IsActive = true },
            new SystemAnnouncement { Title = "R7-ALL", Message = "M", Scope = "Regional", TenantId = _tenantB.Id, TargetAudience = "All", IsActive = true },
            new SystemAnnouncement { Title = "R7-CLIENTS", Message = "M", Scope = "Regional", TenantId = _tenantB.Id, TargetAudience = "Clients", IsActive = true },
            new SystemAnnouncement { Title = "R7-STAFF", Message = "M", Scope = "Regional", TenantId = _tenantB.Id, TargetAudience = "Staff", IsActive = true }
        );
        await _dbContext.SaveChangesAsync();

        // 1. Public / Guest Feed (Unauthenticated)
        var guestCtx = BuildTenantContext(isSuperAdmin: false, activeHeaderTenantId: null);
        var guestUser = BuildCurrentUser(null, null);
        var guestHandler = new GetAnnouncementFeedQueryHandler(_announcementRepo, guestCtx.Object, guestUser.Object, _userRepo);

        var guestFeed = await guestHandler.Handle(new GetAnnouncementFeedQuery("public", 1, 50), CancellationToken.None);
        guestFeed.Data.Select(x => x.Title).Should().BeEquivalentTo(new[] { "SYS-ALL", "SYS-CLIENTS" });

        // Unauthenticated caller requesting staff feed must receive empty list
        var guestStaffAttempt = await guestHandler.Handle(new GetAnnouncementFeedQuery("staff", 1, 50), CancellationToken.None);
        guestStaffAttempt.Data.Should().BeEmpty();

        // 2. Authenticated Client Feed (Submitted tx in Tenant A, only Draft in Tenant B)
        var clientCurrentUser = BuildCurrentUser(clientUser.AuthUserId, clientUser.Email);
        var clientHandler = new GetAnnouncementFeedQueryHandler(_announcementRepo, guestCtx.Object, clientCurrentUser.Object, _userRepo);

        var clientFeed = await clientHandler.Handle(new GetAnnouncementFeedQuery("client", 1, 50), CancellationToken.None);
        clientFeed.Data.Select(x => x.Title).Should().BeEquivalentTo(new[]
        {
            "SYS-ALL",
            "SYS-CLIENTS",
            "R4A-ALL",
            "R4A-CLIENTS"
        });

        // 3. Internal Officer Feed in Tenant A (Must see SYS + R4A for All/Staff; NEVER Clients-only or R7)
        var officerACtx = BuildTenantContext(isSuperAdmin: false, activeHeaderTenantId: _tenantA.Id, _tenantA.Id);
        var officerAUser = BuildCurrentUser("clerk_eval_r4a", "eval.r4a@ntc.gov.ph");
        var officerAHandler = new GetAnnouncementFeedQueryHandler(_announcementRepo, officerACtx.Object, officerAUser.Object, _userRepo);

        var officerAFeed = await officerAHandler.Handle(new GetAnnouncementFeedQuery("staff", 1, 50), CancellationToken.None);
        officerAFeed.Data.Select(x => x.Title).Should().BeEquivalentTo(new[]
        {
            "SYS-ALL",
            "SYS-STAFF",
            "R4A-ALL",
            "R4A-STAFF"
        });

        // 4. Managed Announcements View for Regional Admin in Tenant A
        var manageHandler = new GetManagedAnnouncementsQueryHandler(_announcementRepo, officerACtx.Object);
        var managedA = await manageHandler.Handle(new GetManagedAnnouncementsQuery(PageSize: 50, IncludeSystemWide: true), CancellationToken.None);
        // Should never contain any R7 notices or inactive system-wide drafts
        managedA.Data.Select(x => x.Title).Should().NotContain(new[] { "R7-ALL", "R7-CLIENTS", "R7-STAFF", "SYS-DRAFT" });
        managedA.Data.Where(x => x.Scope == "SystemWide").Should().OnlyContain(x => x.CanManage == false);
        managedA.Data.Where(x => x.TenantId == _tenantA.Id).Should().OnlyContain(x => x.CanManage == true);
    }

    [Fact]
    public void Validators_ShouldRejectInvalidTypeAudienceScopeAndDateRange()
    {
        var createValidator = new CreateAnnouncementCommandValidator();
        var invalidResult = createValidator.Validate(new CreateAnnouncementCommand(
            Title: "Test",
            Message: "Message",
            Type: "UnsupportedType",
            IsActive: true,
            StartDate: new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc),
            EndDate: new DateTime(2026, 12, 10, 0, 0, 0, DateTimeKind.Utc),
            TargetAudience: "UnknownAudience",
            Scope: "InvalidScope",
            TenantId: null
        ));

        invalidResult.IsValid.Should().BeFalse();
        invalidResult.Errors.Select(e => e.PropertyName).Should().Contain(new[] { "Type", "TargetAudience", "Scope", "EndDate" });
    }
}
