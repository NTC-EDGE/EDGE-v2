using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.AuditLogs;
using EDGE.Application.Applications.Commands.ReturnOp;
using EDGE.Application.Applications.Commands.ToggleArchiveApplication;
using EDGE.Application.Applications.Commands.TogglePinApplication;
using EDGE.Application.Applications.Commands.UpdateApplicationStatus;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Interceptors;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.AuditLogs;

public class WorkflowAuditLoggingTests
{
    [Theory]
    [InlineData("Evaluation Started by Engr. Maria Santos", null, "Take", "Success")]
    [InlineData("Financial Review Started", "Authority claimed.", "Take", "Success")]
    [InlineData("Payment Verification Started", "Authority claimed.", "Take", "Success")]
    [InlineData("Document Issuance Started", "Authority claimed.", "Take", "Success")]
    [InlineData("Evaluation Released / Returned to Queue by Engr. Maria Santos", null, "Release", "Warning")]
    [InlineData("Financial Review Released", "Returned to accountant queue.", "Release", "Warning")]
    [InlineData("Payment Verification Released", "Returned to cashier queue.", "Release", "Warning")]
    [InlineData("Approved & Forwarded to Accountant", null, "Approve", "Success")]
    [InlineData("SOA Approved by Accountant", null, "Approve SOA", "Success")]
    [InlineData("SOA Returned to Evaluator", "Wrong fee computation", "Return SOA", "Warning")]
    [InlineData("OP Returned to Accountant", "Amount mismatch", "Return OP", "Warning")]
    [InlineData("Returned with Notice", "Missing 1x1 photo", "Return", "Warning")]
    [InlineData("Endorsed to Engr. Juan Reyes", null, "Endorse", "Success")]
    [InlineData("Statement of Account (SOA) Generated", null, "Generate SOA", "Success")]
    [InlineData("Official Receipt #OR-2026-001 issued for OP #OP-001", null, "Issue OR", "Success")]
    [InlineData("Official Receipt #OR-2026-001 Edited", null, "Edit OR", "Success")]
    [InlineData("Official Receipt #OR-2026-001 cancelled. Status reverted to Pending Payment.", null, "Cancel OR", "Warning")]
    [InlineData("Payment verified. OR: OR-2026-001. Forwarded for Document & License Issuance.", null, "Verify Payment", "Success")]
    [InlineData("Document & License issued by Engr. Maria Santos. Form No: F-001", null, "Issue Document", "Success")]
    [InlineData("Application Archived", null, "Archive", "Warning")]
    [InlineData("Application Unarchived", null, "Unarchive", "Success")]
    [InlineData("Application Pinned", null, "Pin", "Success")]
    [InlineData("Application Unpinned", null, "Unpin", "Success")]
    [InlineData("Application Record Edited", null, "Edit Record", "Success")]
    public void WorkflowAuditClassifier_ClassifiesEveryInternalWorkflowMoveAccurately(
        string action,
        string? remarks,
        string expectedVerb,
        string expectedStatus)
    {
        var history = new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = Guid.NewGuid(),
            Action = action,
            FromStatus = ApplicationStatus.Evaluating,
            ToStatus = ApplicationStatus.ForAccountant,
            StaffName = "Engr. Maria Santos",
            StaffRole = "Evaluating Officer",
            Remarks = remarks,
            Timestamp = DateTime.UtcNow
        };

        var metadata = WorkflowAuditClassifier.Classify(
            history,
            applicationNumber: "APP-20261201-0001",
            referenceNumber: "REF-ABCD1234");

        metadata.NormalizedAction.Should().Be(expectedVerb);
        metadata.Status.Should().Be(expectedStatus);
        metadata.Type.Should().Be("Workflow");
        metadata.EventSummary.Should().Contain("[APP-20261201-0001]");
        metadata.ActorDisplay.Should().Be("Engr. Maria Santos (Evaluating Officer)");
        metadata.Resource.Should().Be("/applications/APP-20261201-0001");
        metadata.OldValuesJson.Should().Contain("Evaluating");
        metadata.NewValuesJson.Should().Contain("ForAccountant");
    }

    [Fact]
    public async Task UpdateApplicationStatusCommandHandler_RecordsFromStatusAndResolvedStaffContext()
    {
        var appId = Guid.NewGuid();
        var officerId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-1001",
            Status = ApplicationStatus.Submitted
        };

        ApplicationHistory? capturedHistory = null;

        var repoMock = new Mock<IApplicationFullRepository>();
        repoMock.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        repoMock.Setup(r => r.UserExistsAsync(officerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        repoMock.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => capturedHistory = h)
            .Returns(Task.CompletedTask);

        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("user_clerk_eval_1");
        currentUserMock.Setup(u => u.Email).Returns("maria.santos@ntc.gov.ph");

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(u => u.GetStaffUserContextAsync("user_clerk_eval_1", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(officerId, "Engr. Maria Santos", "Evaluator"));

        var loggerMock = new Mock<ILogger<UpdateApplicationStatusCommandHandler>>();

        var handler = new UpdateApplicationStatusCommandHandler(
            repoMock.Object,
            uowMock.Object,
            currentUserMock.Object,
            loggerMock.Object,
            userRepository: userRepoMock.Object);

        var result = await handler.Handle(new UpdateApplicationStatusCommand
        {
            Id = appId,
            Status = ApplicationStatus.Evaluating.ToString(),
            Action = "Evaluation Started",
            Remarks = "Claimed by Evaluator."
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        capturedHistory.Should().NotBeNull();
        capturedHistory!.FromStatus.Should().Be(ApplicationStatus.Submitted);
        capturedHistory.ToStatus.Should().Be(ApplicationStatus.Evaluating);
        capturedHistory.StaffName.Should().Be("Engr. Maria Santos");
        capturedHistory.StaffRole.Should().Be("Evaluator");
        capturedHistory.PerformedByUserId.Should().Be(officerId);
    }

    [Fact]
    public async Task ReturnOpCommandHandler_RecordsFromStatusOnApplicationHistory()
    {
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var cashierId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-2002",
            Status = ApplicationStatus.PendingPayment
        };
        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            OpNumber = "OP-2026-009",
            AmountDue = 500m,
            Status = OpStatus.Billed
        };

        ApplicationHistory? capturedHistory = null;

        var repoMock = new Mock<IApplicationFullRepository>();
        repoMock.Setup(r => r.GetOpByIdAsync(opId, It.IsAny<CancellationToken>())).ReturnsAsync(op);
        repoMock.Setup(r => r.GetByIdAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repoMock.Setup(r => r.UserExistsAsync(cashierId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        repoMock.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => capturedHistory = h)
            .Returns(Task.CompletedTask);

        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("user_clerk_cashier");

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(u => u.GetStaffUserContextAsync("user_clerk_cashier", "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(cashierId, "Ana Cruz", "Cashier"));

        var handler = new ReturnOpCommandHandler(
            repoMock.Object,
            uowMock.Object,
            currentUserMock.Object,
            userRepoMock.Object);

        var result = await handler.Handle(
            new ReturnOpCommand(opId, "Incorrect fee breakdown", ReturnTarget.Accountant),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        capturedHistory.Should().NotBeNull();
        capturedHistory!.FromStatus.Should().Be(ApplicationStatus.PendingPayment);
        capturedHistory.ToStatus.Should().Be(ApplicationStatus.ForAccountant);
        capturedHistory.Action.Should().Be("OP Returned to Accountant");
        capturedHistory.StaffName.Should().Be("Ana Cruz");
        capturedHistory.StaffRole.Should().Be("Cashier");
    }

    [Fact]
    public async Task ToggleArchiveAndPinHandlers_RecordApplicationHistoryEntries()
    {
        var appId = Guid.NewGuid();
        var officerId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = Guid.NewGuid(),
            Status = ApplicationStatus.Evaluating,
            IsArchived = false,
            IsPinned = false
        };

        var recordedHistories = new List<ApplicationHistory>();

        var repoMock = new Mock<IApplicationFullRepository>();
        repoMock.Setup(r => r.GetByIdAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repoMock.Setup(r => r.UserExistsAsync(officerId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        repoMock.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => recordedHistories.Add(h))
            .Returns(Task.CompletedTask);

        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("user_supervisor");
        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(u => u.GetStaffUserContextAsync("user_supervisor", "Staff", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(officerId, "Chief Reyes", "Chief of EOD"));

        var pinHandler = new TogglePinApplicationCommandHandler(repoMock.Object, uowMock.Object, currentUserMock.Object, userRepoMock.Object);
        var archiveHandler = new ToggleArchiveApplicationCommandHandler(repoMock.Object, uowMock.Object, currentUserMock.Object, userRepoMock.Object);

        await pinHandler.Handle(new TogglePinApplicationCommand(appId, true), CancellationToken.None);
        await archiveHandler.Handle(new ToggleArchiveApplicationCommand(appId, true), CancellationToken.None);

        recordedHistories.Should().HaveCount(2);
        recordedHistories[0].Action.Should().Be("Application Pinned");
        recordedHistories[0].StaffName.Should().Be("Chief Reyes");
        recordedHistories[0].StaffRole.Should().Be("Chief of EOD");
        recordedHistories[0].FromStatus.Should().Be(ApplicationStatus.Evaluating);
        recordedHistories[1].Action.Should().Be("Application Archived");
        recordedHistories[1].StaffName.Should().Be("Chief Reyes");
    }

    [Fact]
    public async Task SaveChangesInterceptor_AndAuditLogRepository_RecordAndQueryTenantScopedWorkflowLogs()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.UserId).Returns("user_acct_1");
        currentUserMock.Setup(u => u.IpAddress).Returns("10.20.30.40");
        currentUserMock.Setup(u => u.TenantId).Returns(tenantA);

        var interceptor = new AuditableEntitySaveChangesInterceptor(currentUserMock.Object);

        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"WorkflowAuditTests_{Guid.NewGuid():N}")
            .AddInterceptors(interceptor)
            .Options;

        await using var context = new ApplicationDbContext(options);

        var appA = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantA,
            ApplicationNumber = "APP-2026-R07-001",
            ReferenceNumber = "REF-R07-001",
            Status = ApplicationStatus.ForAccountant
        };
        var appB = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantB,
            ApplicationNumber = "APP-2026-NCR-999",
            ReferenceNumber = "REF-NCR-999",
            Status = ApplicationStatus.PendingPayment
        };
        context.Applications.AddRange(appA, appB);
        await context.SaveChangesAsync();

        // Simulate Accountant releasing appA back to queue (with paired ApplicationStatusHistory)
        context.ApplicationStatusHistories.Add(new ApplicationStatusHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = appA.Id,
            Status = ApplicationStatus.ForAccountant,
            Remarks = "Financial review released by Clara Mendoza. Returned to accountant queue.",
            Timestamp = DateTime.UtcNow
        });
        context.ApplicationHistories.Add(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = appA.Id,
            Action = "Financial Review Released",
            FromStatus = ApplicationStatus.ForAccountant,
            ToStatus = ApplicationStatus.ForAccountant,
            StaffName = "Clara Mendoza",
            StaffRole = "Accountant",
            Remarks = "Returned to accountant queue for reassignment.",
            Timestamp = DateTime.UtcNow
        });

        // Simulate Cashier issuing OR on tenant B
        context.ApplicationHistories.Add(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = appB.Id,
            Action = "Official Receipt #OR-99901 issued for OP #OP-999",
            FromStatus = ApplicationStatus.PendingPayment,
            ToStatus = ApplicationStatus.ForIssuance,
            StaffName = "Pedro Lim",
            StaffRole = "Cashier",
            Remarks = "Cash payment verified.",
            Timestamp = DateTime.UtcNow
        });

        await context.SaveChangesAsync();

        var repo = new AuditLogRepository(context);

        // 1. Strict tenant isolation for Regional Supervisor / Auditor in Tenant A: sees ONLY Tenant A workflow logs
        var (tenantALogs, tenantACount) = await repo.GetPagedAuditLogsAsync(
            pageNumber: 1,
            pageSize: 20,
            searchTerm: "APP-2026-R07-001",
            tenantId: tenantA,
            type: "Workflow",
            strictTenantIsolation: true);

        tenantACount.Should().Be(1);
        var releaseLog = tenantALogs.Single();
        releaseLog.TenantId.Should().Be(tenantA);
        releaseLog.EntityName.Should().Be("Application");
        releaseLog.Action.Should().Be("Release");
        releaseLog.Type.Should().Be("Workflow");
        releaseLog.Status.Should().Be("Warning");
        releaseLog.ChangedBy.Should().Be("Clara Mendoza (Accountant)");
        releaseLog.IpAddress.Should().Be("10.20.30.40");
        releaseLog.Resource.Should().Be("/applications/APP-2026-R07-001");
        releaseLog.Event.Should().Contain("Financial Review Released");

        // 2. Duplicate ApplicationStatusHistory raw audit row was suppressed
        context.AuditLogs.Where(a => a.EntityName == "ApplicationStatusHistory").Should().BeEmpty();

        // 3. Tenant A supervisor CANNOT see Tenant B logs even when searching Tenant B's app number
        var (crossTenantLogs, crossTenantCount) = await repo.GetPagedAuditLogsAsync(
            pageNumber: 1,
            pageSize: 20,
            searchTerm: "APP-2026-NCR-999",
            tenantId: tenantA,
            type: "Workflow",
            strictTenantIsolation: true);

        crossTenantCount.Should().Be(0);
        crossTenantLogs.Should().BeEmpty();

        // 4. SystemAdmin (no tenant restriction) can search by officer role "Cashier" across tenants
        var (cashierLogs, cashierCount) = await repo.GetPagedAuditLogsAsync(
            pageNumber: 1,
            pageSize: 20,
            searchTerm: "Cashier",
            tenantId: null,
            type: "Workflow",
            strictTenantIsolation: false);

        cashierCount.Should().Be(1);
        cashierLogs.Single().Action.Should().Be("Issue OR");
        cashierLogs.Single().TenantId.Should().Be(tenantB);
    }
}
