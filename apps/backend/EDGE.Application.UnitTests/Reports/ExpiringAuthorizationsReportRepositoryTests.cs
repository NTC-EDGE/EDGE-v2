using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;
using Xunit;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.Queries.GetExpiringAuthorizationsReport;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;

namespace EDGE.Application.UnitTests.Reports;

public class ExpiringAuthorizationsReportRepositoryTests
{
    static ExpiringAuthorizationsReportRepositoryTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"ExpiringAuthReportTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task GetExpiringAuthorizationsReportAsync_ShouldClassifyBuckets_FilterByApplicationAndRenewal_AndRenderPdf()
    {
        await using var context = CreateInMemoryContext();
        var tenantId = Guid.NewGuid();
        var today = DateTime.UtcNow.Date;

        var tenant = new Tenant { Id = tenantId, Name = "Region X - Northern Mindanao", Code = "R10", IsActive = true };
        var mainOffice = new FieldOffice { Id = Guid.NewGuid(), TenantId = tenantId, Name = "Cagayan de Oro Main Office", Category = FieldOfficeCategory.Main, IsActive = true };
        var catLicense = new ServiceCategory { Id = Guid.NewGuid(), Name = "Radio Station Licenses", Code = "LIC", Type = ServiceCategoryType.License };
        var catPermit = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var svcRsl = new Service { Id = Guid.NewGuid(), ServiceCategoryId = catLicense.Id, ServiceCategory = catLicense, Name = "Radio Station License (RSL)", Code = "RSL" };
        var svcCp = new Service { Id = Guid.NewGuid(), ServiceCategoryId = catPermit.Id, ServiceCategory = catPermit, Name = "Construction Permit", Code = "CP" };

        var user1 = new User { Id = Guid.NewGuid(), AuthUserId = "u1", Email = "acme@example.com", FirstName = "Juan", LastName = "Dela Cruz" };

        // 1. Expired & Unrenewed RSL (-15 days)
        var appExpired = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user1.Id,
            Office = "Cagayan de Oro Main Office",
            ApplicationNumber = "APP-2025-001",
            ReferenceNumber = "REF-001",
            Status = ApplicationStatus.Completed
        };
        var applicantExpired = new Domain.Entities.Applicant
        {
            Id = Guid.NewGuid(),
            UserId = user1.Id,
            ServiceId = svcRsl.Id,
            CompanyDetail = new CompanyDetail { Id = Guid.NewGuid(), Name = "Acme Telecom Corp", Email = "ops@acme.ph" }
        };
        appExpired.ApplicationApplicants.Add(new ApplicationApplicant { ApplicationId = appExpired.Id, ApplicantId = applicantExpired.Id, Applicant = applicantExpired, SequenceOrder = 1 });
        var docExpired = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appExpired.Id,
            ApplicantId = applicantExpired.Id,
            DocumentType = "License",
            LicenseNumber = "RSL-R10-001",
            FormNumber = "AF-001",
            CallSign = "DU10ACME",
            IssueDate = today.AddYears(-1),
            ExpiryDate = today.AddDays(-15),
            ApprovalStage = IssuanceApprovalStage.Released
        };

        // 2. Expiring in 20 days Construction Permit (Unrenewed)
        var appExpiring30 = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user1.Id,
            Office = "Iligan Field Office",
            ApplicationNumber = "APP-2025-002",
            ReferenceNumber = "REF-002",
            Status = ApplicationStatus.Completed
        };
        var applicantExp30 = new Domain.Entities.Applicant
        {
            Id = Guid.NewGuid(),
            UserId = user1.Id,
            ServiceId = svcCp.Id,
            ApplicantDetail = new ApplicantDetail { Id = Guid.NewGuid(), FirstName = "Maria", LastName = "Santos", EmailAddress = "maria@example.com" }
        };
        appExpiring30.ApplicationApplicants.Add(new ApplicationApplicant { ApplicationId = appExpiring30.Id, ApplicantId = applicantExp30.Id, Applicant = applicantExp30, SequenceOrder = 1 });
        var docExpiring30 = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appExpiring30.Id,
            ApplicantId = applicantExp30.Id,
            DocumentType = "Permit",
            LicenseNumber = "CP-R10-002",
            FormNumber = "AF-002",
            IssueDate = today.AddMonths(-11),
            ExpiryDate = today.AddDays(20),
            ApprovalStage = IssuanceApprovalStage.Released
        };

        // 3. Expired RSL that ALREADY has a Completed Renewal (should be excluded by default 'unrenewed' filter)
        var appRenewedParent = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user1.Id,
            Office = "Cagayan de Oro Main Office",
            ApplicationNumber = "APP-2024-003",
            ReferenceNumber = "REF-003",
            Status = ApplicationStatus.Completed
        };
        var applicantRenewed = new Domain.Entities.Applicant
        {
            Id = Guid.NewGuid(),
            UserId = user1.Id,
            ServiceId = svcRsl.Id,
            CompanyDetail = new CompanyDetail { Id = Guid.NewGuid(), Name = "Renewed Network Inc" }
        };
        appRenewedParent.ApplicationApplicants.Add(new ApplicationApplicant { ApplicationId = appRenewedParent.Id, ApplicantId = applicantRenewed.Id, Applicant = applicantRenewed, SequenceOrder = 1 });
        var docRenewedParent = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appRenewedParent.Id,
            ApplicantId = applicantRenewed.Id,
            DocumentType = "License",
            LicenseNumber = "RSL-R10-003",
            FormNumber = "AF-003",
            IssueDate = today.AddYears(-2),
            ExpiryDate = today.AddDays(-30),
            ApprovalStage = IssuanceApprovalStage.Released
        };
        var appRenewedChild = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = user1.Id,
            Office = "Cagayan de Oro Main Office",
            ApplicationNumber = "APP-2026-003R",
            ReferenceNumber = "REF-003R",
            Status = ApplicationStatus.Completed,
            RenewedFromApplicationId = appRenewedParent.Id
        };

        // 4. Admission Slip & Unreleased Draft (both must ALWAYS be excluded)
        var docAdmissionSlip = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appExpired.Id,
            ApplicantId = applicantExpired.Id,
            DocumentType = "Admission Slip",
            LicenseNumber = "ADM-001",
            FormNumber = "AF-ADM",
            IssueDate = today.AddDays(-10),
            ExpiryDate = today.AddDays(-1),
            ApprovalStage = IssuanceApprovalStage.Released
        };
        var docDraft = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appExpired.Id,
            ApplicantId = applicantExpired.Id,
            DocumentType = "Certificate",
            LicenseNumber = "CERT-DRAFT",
            FormNumber = "AF-DRAFT",
            IssueDate = today.AddDays(-10),
            ExpiryDate = today.AddDays(-2),
            ApprovalStage = IssuanceApprovalStage.Draft
        };

        context.Tenants.Add(tenant);
        context.FieldOffices.Add(mainOffice);
        context.ServiceCategories.AddRange(catLicense, catPermit);
        context.Services.AddRange(svcRsl, svcCp);
        context.Users.Add(user1);
        context.Applicants.AddRange(applicantExpired, applicantExp30, applicantRenewed);
        context.Applications.AddRange(appExpired, appExpiring30, appRenewedParent, appRenewedChild);
        context.IssuedDocumentDetails.AddRange(docExpired, docExpiring30, docRenewedParent, docAdmissionSlip, docDraft);
        await context.SaveChangesAsync();

        var repo = new ExpiringAuthorizationsReportRepository(context);

        // Default query: all expired & <=90d, unrenewed only
        var defaultReport = await repo.GetExpiringAuthorizationsReportAsync(tenantId, cancellationToken: CancellationToken.None);
        defaultReport.TotalMonitoredCount.Should().Be(2);
        defaultReport.ExpiredUnrenewedCount.Should().Be(1);
        defaultReport.ExpiringWithin30DaysCount.Should().Be(1);
        defaultReport.AvailableDocumentTypes.Should().BeEquivalentTo(new[] { "License", "Permit" });
        defaultReport.AvailableServices.Should().Contain(new[] { "Radio Station License (RSL)", "Construction Permit" });
        defaultReport.Items.Select(i => i.LicenseNumber).Should().NotContain("RSL-R10-003");
        defaultReport.Items.Select(i => i.LicenseNumber).Should().NotContain("ADM-001");
        defaultReport.Items.Select(i => i.LicenseNumber).Should().NotContain("CERT-DRAFT");

        // Filter by Application / Service = "Construction Permit"
        var filteredByService = await repo.GetExpiringAuthorizationsReportAsync(
            tenantId,
            serviceName: "Construction Permit",
            cancellationToken: CancellationToken.None);
        filteredByService.TotalMonitoredCount.Should().Be(1);
        filteredByService.Items[0].LicenseNumber.Should().Be("CP-R10-002");
        filteredByService.Items[0].GranteeName.Should().Be("Maria Santos");

        // Filter by RenewalStatus = "renewed"
        var renewedOnly = await repo.GetExpiringAuthorizationsReportAsync(
            tenantId,
            renewalStatus: "renewed",
            cancellationToken: CancellationToken.None);
        renewedOnly.TotalMonitoredCount.Should().Be(1);
        renewedOnly.Items[0].LicenseNumber.Should().Be("RSL-R10-003");
        renewedOnly.Items[0].ActiveRenewalReferenceNumber.Should().Be("APP-2026-003R");

        // Render both QuestPDF formats (standard Summary Matrix & ntc-sheet Detailed Ledger)
        var summaryPdf = new StatutoryReportDocument(new StatutoryReportModel
        {
            Code = ReportConstants.ExpiringAuthorizations.Code,
            Format = ReportConstants.FormatStandard,
            Title = ReportConstants.ExpiringAuthorizations.Title,
            TenantName = tenant.Name,
            Period = "As of Today",
            ExpiringAuthorizationsReport = defaultReport
        }).GeneratePdf();
        summaryPdf.Length.Should().BeGreaterThan(1000);

        var ledgerPdf = new StatutoryReportDocument(new StatutoryReportModel
        {
            Code = ReportConstants.ExpiringAuthorizations.Code,
            Format = ReportConstants.FormatNtcSheet,
            Title = ReportConstants.ExpiringAuthorizations.Title,
            TenantName = tenant.Name,
            Period = "As of Today",
            ExpiringAuthorizationsReport = defaultReport
        }).GeneratePdf();
        ledgerPdf.Length.Should().BeGreaterThan(1000);
    }

    [Fact]
    public void Validator_ShouldRejectInvalidExpiryAndRenewalStatuses()
    {
        var validator = new GetExpiringAuthorizationsReportQueryValidator();

        validator.Validate(new GetExpiringAuthorizationsReportQuery(ExpiryStatus: "expired", RenewalStatus: "unrenewed")).IsValid.Should().BeTrue();
        validator.Validate(new GetExpiringAuthorizationsReportQuery(ExpiryStatus: "bogus")).IsValid.Should().BeFalse();
        validator.Validate(new GetExpiringAuthorizationsReportQuery(RenewalStatus: "bogus")).IsValid.Should().BeFalse();
        validator.Validate(new GetExpiringAuthorizationsReportQuery(
            StartDate: new DateTime(2026, 6, 1),
            EndDate: new DateTime(2026, 5, 1))).IsValid.Should().BeFalse();
    }
}
