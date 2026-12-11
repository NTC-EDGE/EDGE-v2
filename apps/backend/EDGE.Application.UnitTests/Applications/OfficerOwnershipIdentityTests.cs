using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.UpdateApplicationStatus;
using EDGE.Application.Applications.Queries.GetApplicationById;
using EDGE.Application.Auth.Commands.VerifyStaffSession;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.Applications;

public class OfficerOwnershipIdentityTests
{
    [Fact]
    public async Task GetApplicationById_PopulatesOfficerIds_AndSkipsApplicationRecordEditedHistory()
    {
        var appId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var evaluatorId = Guid.NewGuid();
        var editorId = Guid.NewGuid();
        var accountantId = Guid.NewGuid();
        var cashierId = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ReferenceNumber = "REF-EVAL-LOCK-001",
            ApplicationNumber = "APP-EVAL-LOCK-001",
            Status = ApplicationStatus.Evaluating,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = SubmissionMode.Single,
            Office = "NTC Region VII",
            CreatedAt = DateTime.UtcNow.AddHours(-2),
            Histories = new List<ApplicationHistory>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = appId,
                    Action = "Evaluating",
                    FromStatus = ApplicationStatus.Submitted,
                    ToStatus = ApplicationStatus.Evaluating,
                    PerformedByUserId = evaluatorId,
                    StaffName = "Juan Dela Cruz",
                    StaffRole = "Evaluator",
                    Remarks = "Evaluation started by Juan Dela Cruz.",
                    Timestamp = DateTime.UtcNow.AddMinutes(-10)
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = appId,
                    Action = "Application Record Edited",
                    FromStatus = ApplicationStatus.Evaluating,
                    ToStatus = ApplicationStatus.Evaluating,
                    PerformedByUserId = editorId,
                    StaffName = "Admin Editor",
                    StaffRole = "Staff",
                    Remarks = "Application details updated by Admin Editor.",
                    Timestamp = DateTime.UtcNow.AddMinutes(-5)
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = appId,
                    Action = "Financial Review Started",
                    FromStatus = ApplicationStatus.ForAccountant,
                    ToStatus = ApplicationStatus.ForAccountant,
                    PerformedByUserId = accountantId,
                    StaffName = "Ana Accountant",
                    StaffRole = "Accountant",
                    Remarks = "Financial review started by Ana Accountant.",
                    Timestamp = DateTime.UtcNow.AddMinutes(-4)
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = appId,
                    Action = "Payment Verification Started",
                    FromStatus = ApplicationStatus.PendingPayment,
                    ToStatus = ApplicationStatus.PendingPayment,
                    PerformedByUserId = cashierId,
                    StaffName = "Carlos Cashier",
                    StaffRole = "Cashier",
                    Remarks = "Payment verification started by Carlos Cashier.",
                    Timestamp = DateTime.UtcNow.AddMinutes(-3)
                }
            }
        };

        var repoMock = new Mock<IApplicationFullRepository>();
        repoMock
            .Setup(r => r.GetByIdWithDetailsAsync(appId, true, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        repoMock
            .Setup(r => r.GetRegionalSignatoriesAsync(tenantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto());

        var handler = new GetApplicationByIdQueryHandler(repoMock.Object);
        var result = await handler.Handle(new GetApplicationByIdQuery(appId), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.EvaluatingOfficer.Should().Be("Juan Dela Cruz");
        result.Data.EvaluatingOfficerId.Should().Be(evaluatorId);
        result.Data.AccountingOfficer.Should().Be("Ana Accountant");
        result.Data.AccountingOfficerId.Should().Be(accountantId);
        result.Data.CashierOfficer.Should().Be("Carlos Cashier");
        result.Data.CashierOfficerId.Should().Be(cashierId);
        result.Data.Histories.Should().Contain(h => h.Action == "Evaluating" && h.PerformedByUserId == evaluatorId);
    }

    [Fact]
    public async Task VerifyStaffSession_ReturnsDatabaseFullNameAndNameParts()
    {
        var userId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var roleId = Guid.NewGuid();

        var dbUser = new User
        {
            Id = userId,
            AuthUserId = "user_clerk_eval_1",
            Email = "eval@ntc.gov.ph",
            FirstName = "Juan",
            MiddleName = "Santos",
            LastName = "Dela Cruz",
            Suffix = "Jr."
        };
        var region = new Region { Id = regionId, Code = "R7", Name = "Central Visayas" };
        var tenant = new Tenant { Id = tenantId, Code = "R7", Name = "NTC Region VII", RegionId = regionId, IsActive = true };
        var role = new Role { Id = roleId, Key = "evaluator", Name = "Evaluator" };
        var membership = new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = userId, RoleId = roleId, Role = role };

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.SetupGet(c => c.UserId).Returns("user_clerk_eval_1");
        currentUserMock.SetupGet(c => c.Email).Returns("eval@ntc.gov.ph");

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock
            .Setup(r => r.ResolveCurrentUserAsync(currentUserMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(dbUser);

        var memberRepoMock = new Mock<ITenantMemberRepository>();
        memberRepoMock
            .Setup(r => r.GetMembersByUserAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember> { membership });

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock.Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Tenant> { tenant });

        var geoRepoMock = new Mock<IGeographicRepository>();
        geoRepoMock.Setup(r => r.GetRegionsAsync(true, It.IsAny<CancellationToken>())).ReturnsAsync(new List<Region> { region });

        var roleRepoMock = new Mock<IRoleRepository>();
        roleRepoMock.Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Role> { role });

        var rolePermRepoMock = new Mock<IRolePermissionRepository>();
        rolePermRepoMock
            .Setup(r => r.GetPermissionKeysForRoleAsync(roleId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<string> { "applications:evaluate" });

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
        response.Data!.UserId.Should().Be(userId);
        response.Data.FullName.Should().Be("Juan Santos Dela Cruz Jr.");
        response.Data.FirstName.Should().Be("Juan");
        response.Data.MiddleName.Should().Be("Santos");
        response.Data.LastName.Should().Be("Dela Cruz");
        response.Data.Suffix.Should().Be("Jr.");
    }

    [Fact]
    public async Task UpdateApplicationStatus_ResolvesActingUserIdViaResolveCurrentUserFallback()
    {
        var appId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var dbUserId = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            Status = ApplicationStatus.Submitted,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = SubmissionMode.Single
        };

        ApplicationHistory? capturedHistory = null;

        var appRepoMock = new Mock<IApplicationFullRepository>();
        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        appRepoMock.Setup(r => r.UserExistsAsync(dbUserId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        appRepoMock
            .Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => capturedHistory = h)
            .Returns(Task.CompletedTask);

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.SetupGet(c => c.UserId).Returns("user_clerk_unlinked");
        currentUserMock.SetupGet(c => c.Email).Returns("eval@ntc.gov.ph");

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock
            .Setup(r => r.GetStaffUserContextAsync("user_clerk_unlinked", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(null, string.Empty, "Evaluating Officer"));
        userRepoMock
            .Setup(r => r.ResolveCurrentUserAsync(currentUserMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User
            {
                Id = dbUserId,
                Email = "eval@ntc.gov.ph",
                FirstName = "Juan",
                MiddleName = "Santos",
                LastName = "Dela Cruz"
            });

        var handler = new UpdateApplicationStatusCommandHandler(
            appRepoMock.Object,
            Mock.Of<IUnitOfWork>(),
            currentUserMock.Object,
            Mock.Of<ILogger<UpdateApplicationStatusCommandHandler>>(),
            userRepository: userRepoMock.Object);

        var response = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = appId,
            Status = "Evaluating",
            Action = "Evaluating",
            StaffName = "Juan Dela Cruz",
            StaffRole = "Evaluator",
            Remarks = "Evaluation started."
        }, CancellationToken.None);

        response.Succeeded.Should().BeTrue();
        capturedHistory.Should().NotBeNull();
        capturedHistory!.PerformedByUserId.Should().Be(dbUserId);
    }
}
