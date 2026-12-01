using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Applications.Queries.GetAllApplications;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Receipts.Queries.PendingPayments;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Authorization;

public class CrossFieldOfficeAndCombinedPermissionsTests
{
    [Fact]
    public async Task RegionalConfigurationService_PersistsCrossFieldOfficeFlagsPerTenantWithoutLeaking()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"CrossOfficeConfig_{Guid.NewGuid()}")
            .Options;
        using var context = new ApplicationDbContext(options);

        var configs = new Dictionary<string, SystemConfig>();
        var systemConfigRepo = new Mock<ISystemConfigRepository>();
        var unitOfWork = new Mock<IUnitOfWork>();

        systemConfigRepo
            .Setup(r => r.GetByKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string key, CancellationToken _) => configs.TryGetValue(key, out var val) ? val : null);
        systemConfigRepo
            .Setup(r => r.AddAsync(It.IsAny<SystemConfig>(), It.IsAny<CancellationToken>()))
            .Returns((SystemConfig c, CancellationToken _) =>
            {
                configs[c.Key] = c;
                return Task.CompletedTask;
            });
        systemConfigRepo
            .Setup(r => r.Update(It.IsAny<SystemConfig>()))
            .Callback<SystemConfig>(c => configs[c.Key] = c);

        var service = new RegionalConfigurationService(context, systemConfigRepo.Object, unitOfWork.Object);
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        var defaultA = await service.GetConfigurationAsync(tenantA);
        defaultA.AllowCrossFieldOfficeCashier.Should().BeFalse();
        defaultA.AllowCrossFieldOfficeAccountant.Should().BeFalse();

        await service.UpdateConfigurationAsync(new RegionalConfigurationDto
        {
            TenantId = tenantA,
            RcCodeSoa = "04",
            RcCodeOp = "04",
            AllowCrossFieldOfficeCashier = true,
            AllowCrossFieldOfficeAccountant = false
        });

        var updatedA = await service.GetConfigurationAsync(tenantA);
        var untouchedB = await service.GetConfigurationAsync(tenantB);

        updatedA.AllowCrossFieldOfficeCashier.Should().BeTrue();
        updatedA.AllowCrossFieldOfficeAccountant.Should().BeFalse();
        untouchedB.AllowCrossFieldOfficeCashier.Should().BeFalse();
        untouchedB.AllowCrossFieldOfficeAccountant.Should().BeFalse();
    }

    [Fact]
    public async Task GetPendingPayments_CashierInFieldOffice1_RestrictedWhenConfigOff_AndFullRegionWhenConfigOn()
    {
        var tenantId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var fieldOfficeId = Guid.NewGuid();

        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var memberRepo = new Mock<ITenantMemberRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var officeRepo = new Mock<IFieldOfficeRepository>();
        var regionalCfg = new Mock<IRegionalConfigurationService>();

        currentUser.Setup(u => u.UserId).Returns(userId.ToString());
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);

        var cashierRole = new Role { Id = Guid.NewGuid(), Key = "cashier", Name = "Cashier" };
        var branchOffice = new FieldOffice
        {
            Id = fieldOfficeId,
            TenantId = tenantId,
            Name = "Field Office 1",
            Category = FieldOfficeCategory.Extension,
            IsActive = true
        };
        var membership = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = userId,
            RoleId = cashierRole.Id,
            Role = cashierRole,
            FieldOfficeId = fieldOfficeId,
            FieldOffice = branchOffice
        };
        memberRepo.Setup(m => m.GetByTenantAndUserAsync(tenantId, userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(membership);

        string? capturedOffice = "INITIAL";
        receiptRepo
            .Setup(r => r.GetPendingOrdersOfPaymentAsync(tenantId, It.IsAny<string?>(), It.IsAny<string?>(), It.IsAny<CancellationToken>()))
            .Callback<Guid, string?, string?, CancellationToken>((_, _, fo, _) => capturedOffice = fo)
            .ReturnsAsync(new List<OrderOfPayment>());

        var handler = new GetPendingPaymentsQueryHandler(
            receiptRepo.Object,
            currentUser.Object,
            userRepo.Object,
            memberRepo.Object,
            tenantCtx.Object,
            officeRepo.Object,
            regionalCfg.Object);

        // 1. Config OFF -> scoped strictly to Field Office 1
        regionalCfg.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto { TenantId = tenantId, AllowCrossFieldOfficeCashier = false });

        await handler.Handle(new GetPendingPaymentsQuery(tenantId), CancellationToken.None);
        capturedOffice.Should().Be("Field Office 1");

        // 2. Config ON -> sees all Field Offices in the region (null filter)
        regionalCfg.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto { TenantId = tenantId, AllowCrossFieldOfficeCashier = true });

        await handler.Handle(new GetPendingPaymentsQuery(tenantId), CancellationToken.None);
        capturedOffice.Should().BeNull();
    }

    [Fact]
    public async Task GetAllApplications_CombinedEvaluatorAccountantCashierUser_GetsMultiStageUnionAndCrossOfficeWhenEnabled()
    {
        var tenantId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var office1Id = Guid.NewGuid();

        var appRepo = new Mock<IApplicationFullRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var authSvc = new Mock<IUserAuthorizationService>();
        var tenantCtx = new Mock<ITenantContextService>();
        var memberRepo = new Mock<ITenantMemberRepository>();
        var officeRepo = new Mock<IFieldOfficeRepository>();
        var regionalCfg = new Mock<IRegionalConfigurationService>();

        currentUser.Setup(u => u.UserId).Returns(userId.ToString());
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        tenantCtx.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { tenantId });
        authSvc.Setup(a => a.HasPermissionAsync(Permissions.ViewAllApplications, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var combinedRoleId = Guid.NewGuid();
        var combinedRole = new Role
        {
            Id = combinedRoleId,
            Key = "r4a.multi_officer",
            Name = "Evaluator",
            RolePermissions = new List<RolePermission>
            {
                new() { RoleId = combinedRoleId, PermissionKey = Permissions.EvaluateApplication },
                new() { RoleId = combinedRoleId, PermissionKey = Permissions.ApproveSoa },
                new() { RoleId = combinedRoleId, PermissionKey = Permissions.ReceiptsIssue }
            }
        };
        var office1 = new FieldOffice
        {
            Id = office1Id,
            TenantId = tenantId,
            Name = "Field Office 1",
            Category = FieldOfficeCategory.Extension,
            IsActive = true
        };
        var membership = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = userId,
            RoleId = combinedRoleId,
            Role = combinedRole,
            FieldOfficeId = office1Id,
            FieldOffice = office1
        };

        memberRepo.Setup(m => m.GetByTenantAndUserAsync(tenantId, userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(membership);
        regionalCfg.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = tenantId,
                AllowCrossFieldOfficeCashier = true,
                AllowCrossFieldOfficeAccountant = false
            });

        string? capturedOffice = "UNSET";
        string? capturedRole = "UNSET";
        appRepo.Setup(r => r.GetPagedApplicationSummaryDtosAsync(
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
                (_, _, _, _, _, _, _, _, _, _, _, fo, _, role, _) =>
                {
                    capturedOffice = fo;
                    capturedRole = role;
                })
            .ReturnsAsync(new PagedApplicationListDto());

        var handler = new GetAllApplicationsQueryHandler(
            appRepo.Object,
            currentUser.Object,
            userRepo.Object,
            authSvc.Object,
            tenantCtx.Object,
            memberRepo.Object,
            officeRepo.Object,
            regionalCfg.Object);

        await handler.Handle(new GetAllApplicationsQuery(QueueTab: "pending", Role: "Evaluator", TenantId: tenantId), CancellationToken.None);

        capturedRole.Should().Be("multi:evaluator,accountant,cashier");
        capturedOffice.Should().BeNull();
    }

    [Fact]
    public void ApplicationStatusHelper_MultiStageToken_MapsEvaluatorAccountantCashierPendingStagesCorrectly()
    {
        var token = ApplicationStatusHelper.BuildMultiStageRoleToken(true, true, true);
        token.Should().Be("multi:evaluator,accountant,cashier");

        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.Submitted, token).Should().Be("pending");
        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.Evaluating, token).Should().Be("pending");
        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.ForAccountant, token).Should().Be("pending");
        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.PendingPayment, token).Should().Be("pending");
        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.ForIssuance, token).Should().Be("issuance");
        ApplicationStatusHelper.DetermineQueueTab(ApplicationStatus.Completed, token).Should().Be("history");
    }

    [Fact]
    public void CashierCustodianPolicy_AuthorizesEvaluatorOrAccountantGrantedCashierPermissions()
    {
        var roleId = Guid.NewGuid();
        var user = new User { Id = Guid.NewGuid(), FirstName = "Combined", LastName = "Officer" };
        var membership = new TenantMember
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            RoleId = roleId,
            Role = new Role
            {
                Id = roleId,
                Key = "evaluator",
                Name = "Evaluator",
                RolePermissions = new List<RolePermission>
                {
                    new() { RoleId = roleId, PermissionKey = Permissions.EvaluateApplication },
                    new() { RoleId = roleId, PermissionKey = Permissions.ApproveSoa },
                    new() { RoleId = roleId, PermissionKey = Permissions.ReceiptsIssue }
                }
            }
        };

        CashierCustodianPolicy.IsAuthorizedCashier(user, membership).Should().BeTrue();
    }

    [Theory]
    [InlineData("cashier", true)]
    [InlineData("r4a.cashier", true)]
    [InlineData("Regional Cashier III", true)]
    [InlineData("Collecting Officer", true)]
    [InlineData("evaluator", false)]
    public void AdministrativeIdentityPolicy_IsCashierRole_MatchesStandardAndCustomRoles(string role, bool expected)
    {
        AdministrativeIdentityPolicy.IsCashierRole(role).Should().Be(expected);
    }

    [Theory]
    [InlineData("accountant", true)]
    [InlineData("ntcr7.accountant", true)]
    [InlineData("Regional Accountant III", true)]
    [InlineData("Accounting Officer", true)]
    [InlineData("evaluator", false)]
    public void AdministrativeIdentityPolicy_IsAccountantRole_MatchesStandardAndCustomRoles(string role, bool expected)
    {
        AdministrativeIdentityPolicy.IsAccountantRole(role).Should().Be(expected);
    }
}
