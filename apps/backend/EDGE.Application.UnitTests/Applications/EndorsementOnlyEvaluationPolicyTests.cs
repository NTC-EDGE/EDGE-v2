using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.UpdateApplicationStatus;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Applications;

public class EndorsementOnlyEvaluationPolicyTests
{
    private static readonly Guid TestTenantId = Guid.NewGuid();
    private static readonly Guid TestUserId = Guid.NewGuid();
    private static readonly Guid TestAppId = Guid.NewGuid();

    // ─── RegionalConfigurationService Persistence Tests ──────────────────────

    [Fact]
    public async Task RegionalConfigurationService_ShouldDefaultEndorsementOnlyEvaluationRoles_ToRdEodLegal()
    {
        var (service, _) = CreateRegionalConfigService();

        var config = await service.GetConfigurationAsync(TestTenantId);

        config.EndorsementOnlyEvaluationRoles.Should().BeEquivalentTo(
            new[] { "regional_director", "chief_eod", "legal" });
    }

    [Fact]
    public async Task RegionalConfigurationService_ShouldPersistCustomAndEmptyEndorsementOnlyEvaluationRoles()
    {
        var (service, _) = CreateRegionalConfigService();

        await service.UpdateConfigurationAsync(new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            RcCodeSoa = "61",
            RcCodeOp = "61",
            FundCluster = "01",
            EndorsementOnlyEvaluationRoles = new List<string> { "regional_director", "senior_inspector" }
        });

        var loadedCustom = await service.GetConfigurationAsync(TestTenantId);
        loadedCustom.EndorsementOnlyEvaluationRoles.Should().BeEquivalentTo(
            new[] { "regional_director", "senior_inspector" });

        // Explicitly clearing all roles should persist [] and NOT revert to defaults
        await service.UpdateConfigurationAsync(new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            RcCodeSoa = "61",
            RcCodeOp = "61",
            FundCluster = "01",
            EndorsementOnlyEvaluationRoles = new List<string>()
        });

        var loadedEmpty = await service.GetConfigurationAsync(TestTenantId);
        loadedEmpty.EndorsementOnlyEvaluationRoles.Should().BeEmpty();
    }

    [Fact]
    public async Task RegionalConfigurationService_ShouldIntersectDefaultEndorsementOnlyRoles_WithTenantRealRoles()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"EndorsementRealRolesTests_{Guid.NewGuid()}")
            .Options;
        var context = new ApplicationDbContext(options);

        // Seed only Regional Director, Legal Officer, Evaluator (standard), and Higher-Ups (tenant-custom) — NO Chief of EOD
        context.Roles.AddRange(
            new Role { Id = Guid.NewGuid(), Name = "Regional Director", Key = "regional_director", TenantId = null, IsSystemRole = false },
            new Role { Id = Guid.NewGuid(), Name = "Legal Officer", Key = "legal_officer", TenantId = null, IsSystemRole = false },
            new Role { Id = Guid.NewGuid(), Name = "Evaluator", Key = "evaluator", TenantId = null, IsSystemRole = false },
            new Role { Id = Guid.NewGuid(), Name = "Higher-Ups", Key = "higherups", TenantId = TestTenantId, IsSystemRole = false }
        );
        await context.SaveChangesAsync();

        var configRepoMock = new Mock<ISystemConfigRepository>();
        configRepoMock
            .Setup(r => r.GetByKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((SystemConfig?)null);
        var uowMock = new Mock<IUnitOfWork>();

        var service = new RegionalConfigurationService(context, configRepoMock.Object, uowMock.Object);
        var config = await service.GetConfigurationAsync(TestTenantId);

        config.EndorsementOnlyEvaluationRoles.Should().BeEquivalentTo(new[] { "regional_director", "legal" });
        config.EndorsementOnlyEvaluationRoles.Should().NotContain("chief_eod");
    }

    [Fact]
    public void MatchesConfiguredRole_ShouldMatchHyphenatedCustomRoleNameAgainstCompactKey()
    {
        EvaluationTakePolicyHelper.MatchesConfiguredRole("higherups", "Higher-Ups", new[] { "higher_ups" })
            .Should().BeTrue();
        EvaluationTakePolicyHelper.MatchesConfiguredRole(null, "Higher-Ups", new[] { "higherups" })
            .Should().BeTrue();
        EvaluationTakePolicyHelper.MatchesConfiguredRole("higher_ups", "Higher-Ups", new[] { "higherups" })
            .Should().BeTrue();
    }

    // ─── EvaluationTakePolicyHelper Unit Tests ───────────────────────────────

    [Theory]
    [InlineData("ntcr7.chief_eod", "chief_eod")]
    [InlineData("Chief of EOD", "chief_eod")]
    [InlineData("EOD", "chief_eod")]
    [InlineData("ntcr7.regional_director", "regional_director")]
    [InlineData("RD", "regional_director")]
    [InlineData("Legal Officer", "legal")]
    [InlineData("ntcr10.senior_inspector", "senior_inspector")]
    public void NormalizeRoleToken_ShouldCanonicalizeAliasesAndStripTenantPrefix(string input, string expected)
    {
        EvaluationTakePolicyHelper.NormalizeRoleToken(input).Should().Be(expected);
    }

    [Fact]
    public void IsEvaluationTakeAttempt_ShouldOnlyFlagEvaluationTakeTransitions()
    {
        EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(
            ApplicationStatus.Submitted, ApplicationStatus.Evaluating, "Started Evaluation")
            .Should().BeTrue();

        EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(
            ApplicationStatus.Returned, ApplicationStatus.Evaluating, "Evaluation Resumed")
            .Should().BeTrue();

        EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(
            ApplicationStatus.Evaluating, ApplicationStatus.Evaluating, "Application Endorsed to Engr. Maria")
            .Should().BeFalse();

        EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(
            ApplicationStatus.Evaluating, ApplicationStatus.ForAccountant, "Forwarded to Accountant")
            .Should().BeFalse();

        EvaluationTakePolicyHelper.IsEvaluationTakeAttempt(
            ApplicationStatus.ForIssuance, ApplicationStatus.Completed, "Issued Permit")
            .Should().BeFalse();
    }

    [Fact]
    public void IsApplicationActivelyEndorsedToUser_ShouldRespectLatestEndorsementAndReturns()
    {
        var user = new User
        {
            Id = TestUserId,
            FirstName = "Maria",
            LastName = "Santos",
            Email = "maria.santos@ntc.gov.ph"
        };

        var app = new Domain.Entities.Application
        {
            Id = TestAppId,
            TenantId = TestTenantId,
            Status = ApplicationStatus.Evaluating,
            Histories = new List<ApplicationHistory>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = TestAppId,
                    Action = "Endorsed to Maria Santos (Chief of EOD)",
                    ToStatus = ApplicationStatus.Evaluating,
                    Timestamp = DateTime.UtcNow.AddMinutes(-10)
                }
            }
        };

        EvaluationTakePolicyHelper.IsApplicationActivelyEndorsedToUser(app, user, null, null)
            .Should().BeTrue();

        // Once returned after endorsement, endorsement is no longer active
        app.Histories.Add(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = TestAppId,
            Action = "Returned to Evaluator",
            ToStatus = ApplicationStatus.Returned,
            Timestamp = DateTime.UtcNow
        });

        EvaluationTakePolicyHelper.IsApplicationActivelyEndorsedToUser(app, user, null, null)
            .Should().BeFalse();
    }

    // ─── UpdateApplicationStatusCommandHandler Enforcement Tests ─────────────

    [Theory]
    [InlineData("ntcr7.regional_director", "Regional Director")]
    [InlineData("ntcr7.chief_eod", "Chief of EOD")]
    [InlineData("ntcr7.legal", "Legal")]
    public async Task Handler_ShouldBlockUnendorsedEvaluationTake_ForDefaultEndorsementOnlyRoles(
        string roleKey,
        string roleName)
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: false);
        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            RequestAndComplaintRouting = "DirectToLegal",
            EndorsementOnlyEvaluationRoles = new List<string> { "regional_director", "chief_eod", "legal" }
        };

        var (handler, repoMock) = CreateHandler(app, config, roleKey, roleName);

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Juan Dela Cruz",
            StaffRole = roleName
        }, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("403 Forbidden");
        repoMock.Verify(r => r.UpdateAsync(It.IsAny<Domain.Entities.Application>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Handler_ShouldAllowEvaluationTake_WhenApplicationIsEndorsedToOfficer()
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: false);
        app.Status = ApplicationStatus.Evaluating;
        app.Histories = new List<ApplicationHistory>
        {
            new()
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = "Endorsed to Juan Dela Cruz (Chief of EOD)",
                ToStatus = ApplicationStatus.Evaluating,
                Timestamp = DateTime.UtcNow.AddMinutes(-5)
            }
        };

        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            EndorsementOnlyEvaluationRoles = new List<string> { "regional_director", "chief_eod", "legal" }
        };

        var (handler, repoMock) = CreateHandler(app, config, "ntcr7.chief_eod", "Chief of EOD");

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Juan Dela Cruz",
            StaffRole = "Chief of EOD"
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        repoMock.Verify(r => r.UpdateAsync(app, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handler_ShouldAllowLegalToSelfTakeComplaint_WhenRoutingIsDirectToLegal()
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: true);
        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            RequestAndComplaintRouting = "DirectToLegal",
            EndorsementOnlyEvaluationRoles = new List<string> { "regional_director", "chief_eod", "legal" }
        };

        var (handler, repoMock) = CreateHandler(app, config, "ntcr7.legal", "Legal");

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Atty. Juan Dela Cruz",
            StaffRole = "Legal"
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        repoMock.Verify(r => r.UpdateAsync(app, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handler_ShouldBlockLegalOnComplaint_WhenRoutingIsDirectToEvaluator()
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: true);
        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            RequestAndComplaintRouting = "DirectToEvaluator",
            EndorsementOnlyEvaluationRoles = new List<string> { "regional_director", "chief_eod", "legal" }
        };

        var (handler, repoMock) = CreateHandler(app, config, "ntcr7.legal", "Legal");

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Atty. Juan Dela Cruz",
            StaffRole = "Legal"
        }, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("403 Forbidden");
        repoMock.Verify(r => r.UpdateAsync(It.IsAny<Domain.Entities.Application>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Handler_ShouldAllowRdTake_WhenRemovedFromTenantEndorsementOnlyRoles()
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: false);
        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            EndorsementOnlyEvaluationRoles = new List<string> { "chief_eod", "legal" }
        };

        var (handler, repoMock) = CreateHandler(app, config, "ntcr7.regional_director", "Regional Director");

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Juan Dela Cruz",
            StaffRole = "Regional Director"
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        repoMock.Verify(r => r.UpdateAsync(app, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handler_ShouldBlockCustomRole_WhenConfiguredInTenantEndorsementOnlyRoles()
    {
        var app = CreateSubmittedApplication(isComplaintOrRequest: false);
        var config = new RegionalConfigurationDto
        {
            TenantId = TestTenantId,
            EndorsementOnlyEvaluationRoles = new List<string> { "senior_inspector" }
        };

        var (handler, repoMock) = CreateHandler(app, config, "ntcr7.senior_inspector", "Senior Inspector");

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = app.Id,
            Status = "Evaluating",
            Action = "Started Evaluation",
            StaffName = "Juan Dela Cruz",
            StaffRole = "Senior Inspector"
        }, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("403 Forbidden");
        repoMock.Verify(r => r.UpdateAsync(It.IsAny<Domain.Entities.Application>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    private static (RegionalConfigurationService Service, Dictionary<string, SystemConfig> Store) CreateRegionalConfigService()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"EndorsementRoleConfigTests_{Guid.NewGuid()}")
            .Options;
        var context = new ApplicationDbContext(options);
        var store = new Dictionary<string, SystemConfig>();
        var configRepoMock = new Mock<ISystemConfigRepository>();
        var uowMock = new Mock<IUnitOfWork>();

        configRepoMock
            .Setup(r => r.GetByKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string key, CancellationToken _) => store.TryGetValue(key, out var val) ? val : null);
        configRepoMock
            .Setup(r => r.AddAsync(It.IsAny<SystemConfig>(), It.IsAny<CancellationToken>()))
            .Returns((SystemConfig c, CancellationToken _) =>
            {
                store[c.Key] = c;
                return Task.CompletedTask;
            });
        configRepoMock
            .Setup(r => r.Update(It.IsAny<SystemConfig>()))
            .Callback<SystemConfig>(c => store[c.Key] = c);

        return (new RegionalConfigurationService(context, configRepoMock.Object, uowMock.Object), store);
    }

    private static Domain.Entities.Application CreateSubmittedApplication(bool isComplaintOrRequest)
    {
        var serviceCategory = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = isComplaintOrRequest ? "Complaints and Request" : "Radio Operator Services"
        };
        var service = new Service
        {
            Id = Guid.NewGuid(),
            Code = isComplaintOrRequest ? "NTC_1_24" : "NTC_1_01",
            Name = isComplaintOrRequest ? "Mobile Phone Blocking Complaint" : "Radio Operator Examination",
            ServiceCategory = serviceCategory
        };
        var applicant = new Applicant
        {
            Id = Guid.NewGuid(),
            Service = service
        };

        return new Domain.Entities.Application
        {
            Id = TestAppId,
            TenantId = TestTenantId,
            Status = ApplicationStatus.Submitted,
            Histories = new List<ApplicationHistory>(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicationId = TestAppId,
                    ApplicantId = applicant.Id,
                    Applicant = applicant
                }
            }
        };
    }

    private static (UpdateApplicationStatusCommandHandler Handler, Mock<IApplicationFullRepository> RepoMock) CreateHandler(
        Domain.Entities.Application app,
        RegionalConfigurationDto regionalConfig,
        string roleKey,
        string roleName)
    {
        var repoMock = new Mock<IApplicationFullRepository>();
        repoMock.Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repoMock.Setup(r => r.UserExistsAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns(TestUserId.ToString());
        currentUserMock.Setup(u => u.FullName).Returns("Juan Dela Cruz");
        currentUserMock.Setup(u => u.Email).Returns("juan.delacruz@ntc.gov.ph");

        var loggerMock = new Mock<ILogger<UpdateApplicationStatusCommandHandler>>();

        var regionalConfigMock = new Mock<IRegionalConfigurationService>();
        regionalConfigMock.Setup(s => s.GetConfigurationAsync(TestTenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(regionalConfig);

        var user = new User
        {
            Id = TestUserId,
            FirstName = "Juan",
            LastName = "Dela Cruz",
            Email = "juan.delacruz@ntc.gov.ph"
        };
        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(u => u.ResolveCurrentUserAsync(currentUserMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        var tenantMemberMock = new Mock<ITenantMemberRepository>();
        tenantMemberMock.Setup(m => m.GetByTenantAndUserAsync(TestTenantId, TestUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new TenantMember
            {
                Id = Guid.NewGuid(),
                TenantId = TestTenantId,
                UserId = TestUserId,
                Role = new Role
                {
                    Id = Guid.NewGuid(),
                    Key = roleKey,
                    Name = roleName
                }
            });

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var handler = new UpdateApplicationStatusCommandHandler(
            repoMock.Object,
            uowMock.Object,
            currentUserMock.Object,
            loggerMock.Object,
            regionalConfigService: regionalConfigMock.Object,
            userRepository: userRepoMock.Object,
            tenantMemberRepository: tenantMemberMock.Object,
            tenantContextService: tenantContextMock.Object);

        return (handler, repoMock);
    }
}
