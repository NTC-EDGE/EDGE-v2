using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Applications.Queries.GetMyApplications;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Applications;

public class GetMyApplicationsQueryHandlerTests
{
    private static ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"edge_my_apps_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task GetMyApplications_HydratesAllBatchedRelations_AndComputesAccurateStatistics()
    {
        await using var ctx = CreateDbContext();
        var repo = new ApplicationFullRepository(ctx);

        var tenant = new Tenant
        {
            Id = Guid.NewGuid(),
            Name = "NTC Region X",
            Code = "RX",
            RegionId = Guid.NewGuid()
        };
        var user = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_test_001",
            FirstName = "Juan",
            LastName = "Dela Cruz",
            Email = "juan@example.com",
            AccountType = ApplicantType.Individual
        };
        var otherUser = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_clerk_other_002",
            FirstName = "Maria",
            LastName = "Santos",
            Email = "maria@example.com",
            AccountType = ApplicantType.Individual
        };

        var category = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Radio Station Licenses",
            Code = "LIC",
            Type = ServiceCategoryType.License
        };
        var service = new Service
        {
            Id = Guid.NewGuid(),
            ServiceCategoryId = category.Id,
            ServiceCategory = category,
            Name = "Amateur Radio Station License",
            Code = "NTC_1_03",
            Contract = "{}"
        };
        var variantNew = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Service = service,
            Description = "Amateur Radio Station License",
            Type = ServiceVariantType.New
        };

        // App 1: Owned directly by UserId, Completed, Single, with SOA, Paid OP, History, IssuedDoc, Element, Renewal
        var app1Id = Guid.NewGuid();
        var app1 = new EDGE.Domain.Entities.Application
        {
            Id = app1Id,
            TenantId = tenant.Id,
            Tenant = tenant,
            UserId = user.Id,
            User = user,
            ReferenceNumber = "APP-2026-0001",
            ApplicationNumber = "NTC-RX-0001",
            Status = ApplicationStatus.Completed,
            SubmissionMode = SubmissionMode.Single,
            Intent = ApplicationIntent.Regular,
            CreatedAt = DateTime.UtcNow.AddDays(-5)
        };

        var applicant1Detail = new ApplicantDetail
        {
            Id = Guid.NewGuid(),
            FirstName = "Juan",
            LastName = "Dela Cruz",
            EmailAddress = "juan@example.com"
        };
        var applicant1 = new Applicant
        {
            Id = Guid.NewGuid(),
            ApplicantType = ApplicantType.Individual,
            ApplicantDetailId = applicant1Detail.Id,
            ApplicantDetail = applicant1Detail,
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variantNew.Id,
            ServiceVariant = variantNew,
            Status = ApplicantStatus.Complete
        };
        var form1 = new Form
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Key = "NTC_1_03",
            Version = "1.0",
            IsActive = true
        };
        var submission1 = new FormSubmission
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            ApplicantId = applicant1.Id,
            FormId = form1.Id
        };
        applicant1.FormSubmission = submission1;
        var elemFieldVal = new FormFieldValue
        {
            Id = Guid.NewGuid(),
            FormSubmissionId = submission1.Id,
            FormSubmission = submission1,
            FieldId = FormFieldConstants.ClassOfStation,
            Value = "Class A"
        };

        var soa1 = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            SoaNumber = "SOA-2026-0001",
            TotalAmount = 1250.50m,
            Status = SoaStatus.Approved,
            CreatedAt = DateTime.UtcNow.AddDays(-4)
        };
        var op1 = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            OpNumber = "OP-2026-0001",
            OfficialReceiptNumber = "OR-2026-9991",
            AmountDue = 1250.50m,
            AmountReceived = 1250.50m,
            Status = OpStatus.Paid,
            PaymentMethod = PaymentMethod.Check,
            CheckNumber = "CHK-12345",
            CheckName = "Juan Dela Cruz",
            CheckBank = "LandBank",
            PaidAt = DateTime.UtcNow.AddDays(-3),
            CreatedAt = DateTime.UtcNow.AddDays(-3)
        };
        var hist1 = new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            Action = "Evaluated Application",
            FromStatus = ApplicationStatus.Submitted,
            ToStatus = ApplicationStatus.Evaluating,
            StaffName = "Engr. Reyes",
            StaffRole = "Evaluator",
            Timestamp = DateTime.UtcNow.AddDays(-4)
        };
        var issuedDoc1 = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            ApplicantId = applicant1.Id,
            DocumentType = "Amateur Radio License",
            LicenseNumber = "ARL-2026-001",
            CallSign = "DU9JDC"
        };
        var req1 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = app1Id,
            IsApproved = true
        };

        // App 2: Owned via ApplicantDetail Email (filed by another UserId), Evaluating, Bulk, renewing App 1
        var app2Id = Guid.NewGuid();
        var app2 = new EDGE.Domain.Entities.Application
        {
            Id = app2Id,
            TenantId = tenant.Id,
            Tenant = tenant,
            UserId = otherUser.Id,
            User = otherUser,
            ReferenceNumber = "APP-2026-0002",
            Status = ApplicationStatus.Evaluating,
            SubmissionMode = SubmissionMode.Bulk,
            Intent = ApplicationIntent.Regular,
            RenewedFromApplicationId = app1Id,
            CreatedAt = DateTime.UtcNow.AddDays(-1)
        };
        var applicant2Detail = new ApplicantDetail
        {
            Id = Guid.NewGuid(),
            FirstName = "Juan",
            LastName = "Dela Cruz",
            EmailAddress = "JUAN@example.com"
        };
        var applicant2 = new Applicant
        {
            Id = Guid.NewGuid(),
            ApplicantType = ApplicantType.Individual,
            ApplicantDetailId = applicant2Detail.Id,
            ApplicantDetail = applicant2Detail,
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variantNew.Id,
            ServiceVariant = variantNew,
            Status = ApplicantStatus.Complete
        };

        // App 3: Draft (must be excluded)
        var draftApp = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            UserId = user.Id,
            ReferenceNumber = "DRAFT-001",
            Status = ApplicationStatus.Draft,
            SubmissionMode = SubmissionMode.Single,
            CreatedAt = DateTime.UtcNow
        };

        ctx.Tenants.Add(tenant);
        ctx.Users.AddRange(user, otherUser);
        ctx.ServiceCategories.Add(category);
        ctx.Services.Add(service);
        ctx.ServiceVariants.Add(variantNew);
        ctx.Forms.Add(form1);
        ctx.ApplicantDetails.AddRange(applicant1Detail, applicant2Detail);
        ctx.Applicants.AddRange(applicant1, applicant2);
        ctx.Applications.AddRange(app1, app2, draftApp);
        ctx.ApplicationApplicants.AddRange(
            new ApplicationApplicant { ApplicationId = app1Id, ApplicantId = applicant1.Id },
            new ApplicationApplicant { ApplicationId = app2Id, ApplicantId = applicant2.Id }
        );
        ctx.FormSubmissions.Add(submission1);
        ctx.FormFieldValues.Add(elemFieldVal);
        ctx.StatementsOfAccount.Add(soa1);
        ctx.OrdersOfPayment.Add(op1);
        ctx.ApplicationHistories.Add(hist1);
        ctx.IssuedDocumentDetails.Add(issuedDoc1);
        ctx.ApplicationRequirements.Add(req1);
        await ctx.SaveChangesAsync();

        var mockCurrentUser = new Mock<ICurrentUserService>();
        mockCurrentUser.Setup(c => c.UserId).Returns(user.AuthUserId);
        var mockUserRepo = new Mock<IUserRepository>();
        mockUserRepo.Setup(r => r.GetByAuthUserIdAsync(user.AuthUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        var handler = new GetMyApplicationsQueryHandler(repo, mockCurrentUser.Object, mockUserRepo.Object);
        var res = await handler.Handle(new GetMyApplicationsQuery(PageNumber: 1, PageSize: 6), CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        res.Data.Should().NotBeNull();
        res.Data!.TotalCount.Should().Be(2);
        res.Data.Items.Should().HaveCount(2);

        // Statistics assertions
        res.Data.Statistics.TotalCount.Should().Be(2);
        res.Data.Statistics.SingleCount.Should().Be(1);
        res.Data.Statistics.BulkCount.Should().Be(1);
        res.Data.Statistics.CompletedCount.Should().Be(1);
        res.Data.Statistics.EvaluatingCount.Should().Be(1);
        res.Data.Statistics.PaymentRequiredCount.Should().Be(1);
        res.Data.Statistics.ReadyDocumentsCount.Should().Be(1);

        // Batched hydration assertions on App 1
        var dto1 = res.Data.Items.First(i => i.Id == app1Id);
        dto1.ServiceName.Should().Be("Amateur Radio Station License");
        dto1.ServiceCategory.Should().Be("Radio Station Licenses");
        dto1.Element.Should().Be("Class A");
        dto1.SoaNumber.Should().Be("SOA-2026-0001");
        dto1.TotalAmountDue.Should().Be(1250.50m);
        dto1.OfficialReceiptNumber.Should().Be("OR-2026-9991");
        dto1.AmountPaid.Should().Be(1250.50m);
        dto1.CheckNumber.Should().Be("CHK-12345");
        dto1.OpNumber.Should().Be("OP-2026-0001");
        dto1.OpStatus.Should().Be("Paid");
        dto1.PaymentMethod.Should().Be("Check");
        dto1.IssuedDocumentDetails.Should().ContainSingle(d => d.CallSign == "DU9JDC");
        dto1.Histories.Should().ContainSingle(h => h.StaffName == "Engr. Reyes");
        dto1.HasActiveRenewal.Should().BeTrue();
        dto1.ActiveRenewalApplicationId.Should().Be(app2Id);
        dto1.ActiveRenewalReferenceNumber.Should().Be("APP-2026-0002");
        dto1.Applicants.Should().ContainSingle(a => a.Element == "Class A");
    }

    [Fact]
    public async Task GetMyApplications_WhenUserHasZeroApplications_ShortCircuitsCleanly()
    {
        await using var ctx = CreateDbContext();
        var repo = new ApplicationFullRepository(ctx);

        var result = await repo.GetPagedApplicationSummaryDtosAsync(
            userId: Guid.NewGuid(),
            userEmail: "nobody@example.com",
            pageNumber: 1,
            pageSize: 6,
            cancellationToken: CancellationToken.None);

        result.TotalCount.Should().Be(0);
        result.Items.Should().BeEmpty();
        result.Statistics.TotalCount.Should().Be(0);
    }
}
