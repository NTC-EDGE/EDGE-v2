using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Reports;

public class OfficerProcessingReportRepositoryTests
{
    private static ApplicationDbContext CreateContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"OfficerProcReportTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task GetStaffProcessingReportAsync_ShouldAggregateCountsPerOfficerAcrossAllWorkflowStages()
    {
        using var context = CreateContext();
        var tenantId = Guid.NewGuid();
        var officeMainId = Guid.NewGuid();
        var officeExtId = Guid.NewGuid();

        var roleEval = new Role { Id = Guid.NewGuid(), Name = "Evaluator", Key = "evaluator", TenantId = tenantId };
        var roleAcct = new Role { Id = Guid.NewGuid(), Name = "Accountant", Key = "accountant", TenantId = tenantId };
        var roleCash = new Role { Id = Guid.NewGuid(), Name = "Cashier", Key = "cashier", TenantId = tenantId };
        var roleChief = new Role { Id = Guid.NewGuid(), Name = "Chief of EOD", Key = "chief_eod", TenantId = tenantId };

        var evalUser = new User { Id = Guid.NewGuid(), FirstName = "Maria", LastName = "Evaluator", Email = "eval1@ntc.gov.ph" };
        var acctUser = new User { Id = Guid.NewGuid(), FirstName = "Jose", LastName = "Accountant", Email = "acct1@ntc.gov.ph" };
        var cashUser = new User { Id = Guid.NewGuid(), FirstName = "Ana", LastName = "Cashier", Email = "cash1@ntc.gov.ph" };
        var chiefUser = new User { Id = Guid.NewGuid(), FirstName = "Pedro", LastName = "Chief", Email = "chief1@ntc.gov.ph" };

        context.Tenants.Add(new Tenant { Id = tenantId, Code = "R7", Name = "NTC Region VII", IsActive = true });
        context.FieldOffices.AddRange(
            new FieldOffice { Id = officeMainId, TenantId = tenantId, Name = "Cebu Main Office", Code = "CEB" },
            new FieldOffice { Id = officeExtId, TenantId = tenantId, Name = "Bohol Extension", Code = "BOH" });
        context.Roles.AddRange(roleEval, roleAcct, roleCash, roleChief);
        context.Users.AddRange(evalUser, acctUser, cashUser, chiefUser);
        context.TenantMembers.AddRange(
            new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = evalUser.Id, RoleId = roleEval.Id, FieldOfficeId = officeMainId, Position = "Engineer II" },
            new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = acctUser.Id, RoleId = roleAcct.Id, FieldOfficeId = officeMainId, Position = "Accountant III" },
            new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = cashUser.Id, RoleId = roleCash.Id, FieldOfficeId = officeMainId, Position = "Cashier III" },
            new TenantMember { Id = Guid.NewGuid(), TenantId = tenantId, UserId = chiefUser.Id, RoleId = roleChief.Id, FieldOfficeId = officeMainId, Position = "Chief EOD" });

        var t0 = new DateTime(2026, 6, 10, 9, 0, 0, DateTimeKind.Utc);
        var app1 = new Domain.Entities.Application { Id = Guid.NewGuid(), TenantId = tenantId, Office = "Cebu Main Office", ApplicationNumber = "APP-2026-0001", ReferenceNumber = "REF-0001", Status = ApplicationStatus.Completed };
        var app2 = new Domain.Entities.Application { Id = Guid.NewGuid(), TenantId = tenantId, Office = "Bohol Extension", ApplicationNumber = "APP-2026-0002", ReferenceNumber = "REF-0002", Status = ApplicationStatus.Returned };
        context.Applications.AddRange(app1, app2);

        // App1: Evaluated & SOA prepared by evalUser (twice -> should deduplicate to 1), approved by acctUser, verified by cashUser, chief approved by chiefUser, released by evalUser
        // Also includes non-workflow Pinned action & Applicant submission that must be excluded
        context.ApplicationHistories.AddRange(
            new ApplicationHistory { Id = Guid.NewGuid(), ApplicationId = app1.Id, Action = "Application submitted by applicant", ToStatus = ApplicationStatus.Submitted, StaffName = "Client User", StaffRole = "Applicant", Timestamp = t0 },
            new ApplicationHistory { Id = Guid.NewGuid(), ApplicationId = app1.Id, Action = "Application Pinned", ToStatus = ApplicationStatus.Evaluating, PerformedByUserId = evalUser.Id, StaffName = "Maria Evaluator", StaffRole = "Evaluator", Timestamp = t0.AddMinutes(5) },
            new ApplicationHistory { Id = Guid.NewGuid(), ApplicationId = app1.Id, Action = "Claimed for Evaluation", ToStatus = ApplicationStatus.Evaluating, PerformedByUserId = evalUser.Id, StaffName = "Maria Evaluator", StaffRole = "Evaluator", Timestamp = t0.AddMinutes(10) },
            new ApplicationHistory { Id = Guid.NewGuid(), ApplicationId = app2.Id, Action = "Returned to Client with Notice of Discrepancy", ToStatus = ApplicationStatus.Returned, PerformedByUserId = evalUser.Id, StaffName = "Maria Evaluator", StaffRole = "Evaluator", Timestamp = t0.AddMinutes(20) });

        context.StatementsOfAccount.Add(new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1.Id,
            SoaNumber = "SOA-001",
            TotalAmount = 1500m,
            PreparedByUserId = evalUser.Id,
            CreatedAt = t0.AddMinutes(15),
            ApprovedByUserId = acctUser.Id,
            ApprovedAt = t0.AddMinutes(30)
        });

        context.OrdersOfPayment.Add(new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1.Id,
            OpNumber = "OP-001",
            AmountDue = 1500m,
            AmountReceived = 1500m,
            VerifiedByCashierId = cashUser.Id,
            PaidAt = t0.AddMinutes(45)
        });

        context.OfficialReceipts.Add(new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            ApplicationId = app1.Id,
            OfficialReceiptNumber = "OR-2026-0001",
            Amount = 1500m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Issued,
            IssuedByUserId = cashUser.Id,
            IssuedAt = t0.AddMinutes(45)
        });

        context.IssuedDocumentDetails.Add(new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1.Id,
            DocumentType = "License",
            FormNumber = "NTC-1-09",
            LicenseNumber = "RSL-001",
            ChiefApprovedByUserId = chiefUser.Id,
            ChiefApprovedByName = "Pedro Chief",
            ChiefApprovedAt = t0.AddMinutes(60),
            IssuedByUserId = evalUser.Id,
            IssuedByStaffName = "Maria Evaluator",
            ApprovalStage = IssuanceApprovalStage.Released,
            IssueDate = t0.AddMinutes(70)
        });

        await context.SaveChangesAsync();

        var repo = new OfficerProcessingReportRepository(context);
        var startUtc = new DateTime(2026, 6, 1, 0, 0, 0, DateTimeKind.Utc);
        var endUtc = new DateTime(2026, 6, 30, 23, 59, 59, DateTimeKind.Utc);

        // Full summary across all roles
        var full = await repo.GetStaffProcessingReportAsync(tenantId, startUtc, endUtc, includeDetails: true);
        full.TotalDistinctApplications.Should().Be(2);
        full.TotalOfficersActive.Should().Be(4);
        full.TotalAmountCollected.Should().Be(1500m);
        full.Officers.Should().NotContain(o => o.OfficerName == "Client User");

        var evalRow = full.Officers.Single(o => o.UserId == evalUser.Id);
        evalRow.EvaluatedCount.Should().Be(1); // deduplicated across Claimed + SOA Prepared for app1
        evalRow.IssuedReleasedCount.Should().Be(1);
        evalRow.ReturnedCount.Should().Be(1);
        evalRow.UniqueApplicationsCount.Should().Be(2);

        var acctRow = full.Officers.Single(o => o.UserId == acctUser.Id);
        acctRow.SoaApprovedCount.Should().Be(1);
        acctRow.UniqueApplicationsCount.Should().Be(1);

        var cashRow = full.Officers.Single(o => o.UserId == cashUser.Id);
        cashRow.PaymentsVerifiedCount.Should().Be(1); // deduplicated across OP + OR for app1
        cashRow.TotalAmountCollected.Should().Be(1500m);

        var chiefRow = full.Officers.Single(o => o.UserId == chiefUser.Id);
        chiefRow.IssuanceApprovedCount.Should().Be(1);

        // Filter by Role = Accountant
        var acctOnly = await repo.GetStaffProcessingReportAsync(tenantId, startUtc, endUtc, roleFilter: "Accountant");
        acctOnly.Officers.Should().HaveCount(1);
        acctOnly.Officers[0].UserId.Should().Be(acctUser.Id);

        // Filter by specific Officer UserId + Field Office
        var evalMainOffice = await repo.GetStaffProcessingReportAsync(
            tenantId,
            startUtc,
            endUtc,
            fieldOffices: new[] { "Cebu Main Office" },
            officerUserId: evalUser.Id);
        evalMainOffice.Officers.Should().HaveCount(1);
        evalMainOffice.Officers[0].UniqueApplicationsCount.Should().Be(1);
        evalMainOffice.Officers[0].ReturnedCount.Should().Be(0);
    }
}
