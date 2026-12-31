using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Verification;
using EDGE.Application.Verification.Queries.SearchIssuedDocuments;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.Verification;

public sealed class SearchIssuedDocumentsTests
{
    private static ApplicationDbContext CreateDb()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"SearchIssuedDocs_{Guid.NewGuid():N}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public void Validator_RejectsShortQueriesInvalidStatusAndInvalidPaging()
    {
        var validator = new SearchIssuedDocumentsQueryValidator();

        validator.Validate(new SearchIssuedDocumentsQuery("")).IsValid.Should().BeFalse();
        validator.Validate(new SearchIssuedDocumentsQuery("A")).IsValid.Should().BeFalse();
        validator.Validate(new SearchIssuedDocumentsQuery("RSL-001", Status: "UnknownStatus")).IsValid.Should().BeFalse();
        validator.Validate(new SearchIssuedDocumentsQuery("RSL-001", Page: 0)).IsValid.Should().BeFalse();
        validator.Validate(new SearchIssuedDocumentsQuery("RSL-001", PageSize: 100)).IsValid.Should().BeFalse();

        validator.Validate(new SearchIssuedDocumentsQuery("RSL-001", Status: "Valid", Page: 1, PageSize: 20)).IsValid.Should().BeTrue();
        validator.Validate(new SearchIssuedDocumentsQuery("Juan Dela Cruz", Status: "All")).IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task SearchInternalIssuedDocuments_FindsCrossRegionRecords_ByLicensePermitCallSignQrNameAndRenewalChain()
    {
        await using var db = CreateDb();

        var region1Id = Guid.NewGuid();
        var region10Id = Guid.NewGuid();
        var tenantR1Id = Guid.NewGuid();
        var tenantR10Id = Guid.NewGuid();

        var region1 = new Region { Id = region1Id, Code = "R01", Name = "Region I - Ilocos Region" };
        var region10 = new Region { Id = region10Id, Code = "R10", Name = "Region X - Northern Mindanao" };
        var tenantR1 = new Tenant { Id = tenantR1Id, Code = "NTC-R01", Name = "NTC Region I - Ilocos Region", RegionId = region1Id, Region = region1 };
        var tenantR10 = new Tenant { Id = tenantR10Id, Code = "NTC-R10", Name = "NTC Region X - Northern Mindanao", RegionId = region10Id, Region = region10 };
        db.Regions.AddRange(region1, region10);
        db.Tenants.AddRange(tenantR1, tenantR10);

        var service = new Service { Id = Guid.NewGuid(), Code = "RSL-AMATEUR", Name = "Amateur Radio Station License" };
        var variantNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = service.Id, Description = "New", Type = ServiceVariantType.New };
        var variantRenew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = service.Id, Description = "Renewal", Type = ServiceVariantType.Renewal };
        var permitService = new Service { Id = Guid.NewGuid(), Code = "MPDP", Name = "Mobile Phone Dealers Permit" };
        var permitVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = permitService.Id, Description = "New", Type = ServiceVariantType.New };
        db.Services.AddRange(service, permitService);
        db.ServiceVariants.AddRange(variantNew, variantRenew, permitVariant);

        var applicantDetail = new ApplicantDetail
        {
            Id = Guid.NewGuid(),
            FirstName = "Roberto",
            MiddleName = "M",
            LastName = "Villanueva"
        };
        var applicantR1 = new Applicant
        {
            Id = Guid.NewGuid(),
            TenantId = tenantR1Id,
            ApplicantType = ApplicantType.Individual,
            ApplicantDetailId = applicantDetail.Id,
            ApplicantDetail = applicantDetail,
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variantNew.Id,
            ServiceVariant = variantNew
        };
        var applicantR10 = new Applicant
        {
            Id = Guid.NewGuid(),
            TenantId = tenantR10Id,
            ApplicantType = ApplicantType.Individual,
            ApplicantDetailId = applicantDetail.Id,
            ApplicantDetail = applicantDetail,
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variantRenew.Id,
            ServiceVariant = variantRenew
        };
        var permitApplicant = new Applicant
        {
            Id = Guid.NewGuid(),
            TenantId = tenantR1Id,
            ApplicantType = ApplicantType.Individual,
            ApplicantDetailId = applicantDetail.Id,
            ApplicantDetail = applicantDetail,
            ServiceId = permitService.Id,
            Service = permitService,
            ServiceVariantId = permitVariant.Id,
            ServiceVariant = permitVariant
        };
        db.ApplicantDetails.Add(applicantDetail);
        db.Applicants.AddRange(applicantR1, applicantR10, permitApplicant);

        // Original license issued in Region I (now expired)
        var origAppId = Guid.NewGuid();
        var origApp = new Domain.Entities.Application
        {
            Id = origAppId,
            TenantId = tenantR1Id,
            RegionId = region1Id,
            Office = "NTC Region I - La Union",
            ReferenceNumber = "REF-R01-2022-0042",
            Status = ApplicationStatus.Completed
        };

        // Renewal issued in Region X referencing origApp
        var renewAppId = Guid.NewGuid();
        var renewApp = new Domain.Entities.Application
        {
            Id = renewAppId,
            TenantId = tenantR10Id,
            RegionId = region10Id,
            Office = "NTC Region X - Cagayan de Oro",
            ReferenceNumber = "REF-R10-2026-0099",
            RenewedFromApplicationId = origAppId,
            Status = ApplicationStatus.Completed
        };

        db.Applications.AddRange(origApp, renewApp);

        var origIssued = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = origAppId,
            ApplicantId = applicantR1.Id,
            DocumentType = "License",
            FormNumber = "NTC-R01-2022-0042",
            LicenseNumber = "RSL-R01-2022-8811",
            CallSign = "DU1RMV",
            StationClass = "Class B",
            FrequencyBand = "144 - 146 MHz",
            IssueDate = DateTime.UtcNow.AddYears(-4),
            ExpiryDate = DateTime.UtcNow.AddDays(-120),
            OfficialReceiptNumber = "OR-R01-77001",
            QrVerificationCode = "NTC-VERIFY-R01ORIG8811",
            IssuedByStaffName = "Engr. Mario Santos",
            ApprovalStage = IssuanceApprovalStage.Released
        };

        var renewedIssued = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = renewAppId,
            ApplicantId = applicantR10.Id,
            DocumentType = "License",
            FormNumber = "NTC-R10-2026-0099",
            LicenseNumber = "RSL-R10-2026-9901",
            CallSign = "DU1RMV",
            StationClass = "Class B",
            FrequencyBand = "144 - 146 MHz",
            IssueDate = DateTime.UtcNow.AddDays(-10),
            ExpiryDate = DateTime.UtcNow.AddYears(3),
            OfficialReceiptNumber = "OR-R10-88002",
            QrVerificationCode = "NTC-VERIFY-R10RENEW9901",
            IssuedByStaffName = "Engr. Elena Cruz",
            ApprovalStage = IssuanceApprovalStage.Released
        };

        // Draft/unreleased document must NOT appear in verification search
        var draftIssued = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = origAppId,
            ApplicantId = applicantR1.Id,
            DocumentType = "License",
            FormNumber = "DRAFT-R01-0001",
            LicenseNumber = "RSL-R01-DRAFT",
            IssueDate = DateTime.UtcNow,
            ApprovalStage = IssuanceApprovalStage.PendingChiefApproval
        };

        var permitIssued = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = origAppId,
            ApplicantId = permitApplicant.Id,
            DocumentType = "Permit",
            FormNumber = "MPDP-R01-2025-0011",
            IssueDate = DateTime.UtcNow.AddMonths(-6),
            ExpiryDate = DateTime.UtcNow.AddYears(2),
            OfficialReceiptNumber = "OR-R01-77055",
            QrVerificationCode = "NTC-VERIFY-MPDP0011",
            IssuedByStaffName = "Engr. Mario Santos",
            ApprovalStage = IssuanceApprovalStage.Released
        };

        db.IssuedDocumentDetails.AddRange(origIssued, renewedIssued, permitIssued, draftIssued);
        await db.SaveChangesAsync();

        var repo = new DocumentVerificationRepository(db);
        var handler = new SearchIssuedDocumentsQueryHandler(repo);

        // 1. Evaluator in Region X searches Region I license number -> finds Region I record, marks IsCrossRegion = true, includes RenewedBy chain
        var byLicense = await handler.Handle(
            new SearchIssuedDocumentsQuery("RSL-R01-2022-8811", CallerTenantId: tenantR10Id),
            CancellationToken.None);

        byLicense.Succeeded.Should().BeTrue();
        byLicense.Data.Should().NotBeNull();
        byLicense.Data!.TotalCount.Should().Be(1);
        var item = byLicense.Data.Items.Single();
        item.IsCrossRegion.Should().BeTrue();
        item.IssuingRegionName.Should().Be("Region I - Ilocos Region");
        item.IssuingOffice.Should().Be("NTC Region I - La Union");
        item.AuthenticityStatus.Should().Be("Expired");
        item.IsValid.Should().BeFalse();
        item.DaysUntilExpiry.Should().BeLessThan(0);
        item.GranteeName.Should().Be("Roberto M Villanueva");
        item.RenewalChain.Should().ContainSingle(l => l.Relationship == "RenewedBy" && l.LicenseNumber == "RSL-R10-2026-9901");

        // 2. Search via full QR Verification URL
        var byQrUrl = await handler.Handle(
            new SearchIssuedDocumentsQuery("https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-R01ORIG8811", CallerTenantId: tenantR10Id),
            CancellationToken.None);
        byQrUrl.Data!.DetectedQrCode.Should().Be("NTC-VERIFY-R01ORIG8811");
        byQrUrl.Data.Items.Should().ContainSingle(i => i.LicenseNumber == "RSL-R01-2022-8811");

        // 3. Multi-word Applicant Name search returns all 3 released records (never the PendingChiefApproval draft) and paginates accurately
        var byNamePage1 = await handler.Handle(
            new SearchIssuedDocumentsQuery("Roberto Villanueva", CallerTenantId: tenantR10Id, Page: 1, PageSize: 2),
            CancellationToken.None);
        byNamePage1.Data!.TotalCount.Should().Be(3);
        byNamePage1.Data.TotalPages.Should().Be(2);
        byNamePage1.Data.HasPreviousPage.Should().BeFalse();
        byNamePage1.Data.HasNextPage.Should().BeTrue();
        byNamePage1.Data.Items.Should().HaveCount(2);
        byNamePage1.Data.Items.Should().NotContain(i => i.FormNumber == "DRAFT-R01-0001");

        var byNamePage2 = await handler.Handle(
            new SearchIssuedDocumentsQuery("Roberto Villanueva", CallerTenantId: tenantR10Id, Page: 2, PageSize: 2),
            CancellationToken.None);
        byNamePage2.Data!.TotalCount.Should().Be(3);
        byNamePage2.Data.TotalPages.Should().Be(2);
        byNamePage2.Data.HasPreviousPage.Should().BeTrue();
        byNamePage2.Data.HasNextPage.Should().BeFalse();
        byNamePage2.Data.Items.Should().HaveCount(1);

        var allByName = await handler.Handle(
            new SearchIssuedDocumentsQuery("Roberto Villanueva", CallerTenantId: tenantR10Id, Page: 1, PageSize: 10),
            CancellationToken.None);
        var region10Match = allByName.Data!.Items.Single(i => i.LicenseNumber == "RSL-R10-2026-9901");
        region10Match.IsCrossRegion.Should().BeFalse();
        region10Match.AuthenticityStatus.Should().Be("Valid");
        region10Match.PrimaryNumberLabel.Should().Be("License No.");
        region10Match.RenewalChain.Should().ContainSingle(l => l.Relationship == "Previous" && l.LicenseNumber == "RSL-R01-2022-8811");

        var permitMatch = allByName.Data.Items.Single(i => i.FormNumber == "MPDP-R01-2025-0011");
        permitMatch.DocumentType.Should().Be("Permit");
        permitMatch.PrimaryNumberLabel.Should().Be("Permit No.");
        permitMatch.ServiceName.Should().Be("Mobile Phone Dealers Permit");
        permitMatch.IsCrossRegion.Should().BeTrue();

        // 4. Filter by Issuing Region I returns only Region I record
        var filteredByRegion = await handler.Handle(
            new SearchIssuedDocumentsQuery("DU1RMV", RegionId: region1Id, CallerTenantId: tenantR10Id),
            CancellationToken.None);
        filteredByRegion.Data!.TotalCount.Should().Be(1);
        filteredByRegion.Data.Items.Single().IssuingRegionId.Should().Be(region1Id);

        // 5. Search by O.R. number
        var byOr = await handler.Handle(
            new SearchIssuedDocumentsQuery("OR-R01-77001", CallerTenantId: tenantR10Id),
            CancellationToken.None);
        byOr.Data!.Items.Should().ContainSingle(i => i.LicenseNumber == "RSL-R01-2022-8811");
    }

    [Fact]
    public async Task AccessGuard_RejectsClientUserWithoutInternalPermissions_AndAllowsEvaluator()
    {
        var clientAuthMock = new Mock<IUserAuthorizationService>();
        clientAuthMock
            .Setup(a => a.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.IsSuperAdminClaim).Returns(false);
        currentUserMock.Setup(u => u.IsAdminClaim).Returns(false);
        currentUserMock.Setup(u => u.TenantId).Returns(Guid.NewGuid());

        // Client account -> denied
        var clientAllowed = await InternalVerificationAccessGuard.CanAccessAsync(
            currentUserMock.Object,
            clientAuthMock.Object,
            CancellationToken.None);
        clientAllowed.Should().BeFalse();

        // Evaluator account -> allowed
        var evalAuthMock = new Mock<IUserAuthorizationService>();
        evalAuthMock
            .Setup(a => a.HasAnyPermissionAsync(
                It.Is<IEnumerable<string>>(perms => perms.Contains(Permissions.EvaluateApplication)),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var evalAllowed = await InternalVerificationAccessGuard.CanAccessAsync(
            currentUserMock.Object,
            evalAuthMock.Object,
            CancellationToken.None);
        evalAllowed.Should().BeTrue();
    }
}
