using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.CreateSoa;
using EDGE.Application.Applications.Queries.GetApplicationById;
using EDGE.Application.Applications.Queries.GetApplicationsByApplicant;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Application.Tenants.DTOs;
using EDGE.Application.Tenants.Queries.GetTenantClients;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Helpers;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace EDGE.Application.UnitTests.Applications;

public class SoaNotesPrivacyAndFeeLockTests
{
    private readonly FeeCalculationEngine _calculationEngine = new(new IFeeCalculationStrategy[]
    {
        new CertificateFeeCalculationStrategy(),
        new LicenseFeeCalculationStrategy(),
        new PermitFeeCalculationStrategy(),
        new ExamFeeCalculationStrategy(),
        new AccreditationFeeCalculationStrategy(),
        new RequestsAndComplaintsFeeCalculationStrategy(),
        new DefaultFeeCalculationStrategy()
    });

    [Fact]
    public void SoaRichTextParser_ShouldParseBoldItalicUnderlineAndRedColor_AndStripUnsafeTags()
    {
        var input = "<b>Important:</b> <span style=\"color:#DC2626\"><i>Pay within 15 days</i></span> <u>strictly</u>.<script>alert(1)</script>";

        SoaRichTextParser.HasRichMarkup(input).Should().BeTrue();
        var runs = SoaRichTextParser.Parse(input);

        runs.Should().Contain(r => r.Text == "Important:" && r.Bold && !r.Italic && r.ColorHex == null);
        runs.Should().Contain(r => r.Text == "Pay within 15 days" && r.Italic && r.ColorHex == "#DC2626");
        runs.Should().Contain(r => r.Text == "strictly" && r.Underline);
        SoaRichTextParser.StripFormatting(input).Should().NotContain("<script>");
        SoaRichTextParser.StripFormatting(input).Should().Contain("Important: Pay within 15 days strictly.");
    }

    [Fact]
    public void StatementOfAccountReport_ShouldRenderRichTextRemarksToPdfWithoutErrors()
    {
        QuestPDF.Settings.License = LicenseType.Community;
        var model = new StatementOfAccountModel
        {
            Date = "2026-12-16",
            Remarks = "<b>NOTICE:</b> <span style=\"color:#DC2626\"><i>Late renewal surcharge applies.</i></span>"
        };

        var report = new StatementOfAccountReport(model);
        var pdfBytes = report.GeneratePdf();

        pdfBytes.Should().NotBeNull();
        pdfBytes.Length.Should().BeGreaterThan(1000);
    }

    [Fact]
    public void SurchargeCalculator_ExpiredOneYearFiveMonths_ShouldReturn1Point5MultiplierAnd150Percent()
    {
        var expiry = new DateTime(2025, 7, 16, 0, 0, 0, DateTimeKind.Utc);
        var asOf = new DateTime(2026, 12, 16, 0, 0, 0, DateTimeKind.Utc); // exactly 1 yr, 5 mos expired

        var tier = SurchargeCalculator.CalculateSurchargeTierDetailed(expiry, asOf);

        tier.RateMultiplier.Should().Be(1.50m);
        tier.Percentage.Should().Be(150m);
        tier.FormattedDuration.Should().Be("1 yr, 5 mos");
        tier.Description.Should().Contain("1 yr, 5 mos");
        tier.Description.Should().Contain("1.5x");
        tier.Description.Should().Contain("150%");
    }

    [Fact]
    public async Task ApplicationFeeComputationService_ShouldAutoResolveExpiryDateFromPriorRenewedLicense()
    {
        var priorAppId = Guid.NewGuid();
        var priorExpiry = new DateTime(2025, 7, 16, 0, 0, 0, DateTimeKind.Utc);
        var evalDate = new DateTime(2026, 12, 16, 0, 0, 0, DateTimeKind.Utc);

        var service = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Amateur Radio Station License",
            Code = "AT-RSL",
            ServiceCategory = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Type = ServiceCategoryType.License }
        };
        var variant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Type = ServiceVariantType.Renewal,
            Description = "Amateur Radio Station License Renewal"
        };
        var applicant = new Domain.Entities.Applicant
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variant.Id,
            ServiceVariant = variant
        };
        var renewalApp = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            RenewedFromApplicationId = priorAppId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = applicant.Id, Applicant = applicant, SequenceOrder = 1 }
            }
        };

        var appRepoMock = new Mock<IApplicationFullRepository>();
        appRepoMock
            .Setup(r => r.GetIssuedDocumentByApplicationIdAsync(priorAppId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new IssuedDocumentDetail
            {
                ApplicationId = priorAppId,
                LicenseNumber = "R1-LIC-001",
                ExpiryDate = priorExpiry
            });

        var svc = new ApplicationFeeComputationService(_calculationEngine, applicationRepository: appRepoMock.Object);

        var outcome = await svc.ComputeForApplicationAsync(renewalApp, null, overrides: null, asOfDate: evalDate);

        outcome.Inputs.ExpirationDate.Should().Be(priorExpiry);
        var surchargeLine = outcome.Result.LineItems.FirstOrDefault(li => li.IsSurcharge);
        surchargeLine.Should().NotBeNull();
        surchargeLine!.Percentage.Should().Be(150m);
        surchargeLine.Description.Should().Contain("1 yr, 5 mos");
    }

    [Fact]
    public async Task CreateSoaCommandHandler_ShouldOverwriteEvaluatorTamperedFeeRate_AndPreserveEvaluatorUnits()
    {
        var appRepoMock = new Mock<IApplicationFullRepository>();
        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var userRepoMock = new Mock<IUserRepository>();
        var tenantContextMock = new Mock<ITenantContextService>();

        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        userRepoMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(null, "Evaluator One", "Evaluator"));

        var service = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Amateur Radio Station License",
            Code = "AT-RSL",
            ServiceCategory = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Type = ServiceCategoryType.License }
        };
        var variant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Type = ServiceVariantType.Renewal,
            Description = "Amateur Radio Station License Renewal"
        };
        var applicant = new Domain.Entities.Applicant
        {
            Id = Guid.NewGuid(),
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = variant.Id,
            ServiceVariant = variant
        };
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Status = ApplicationStatus.Evaluating,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = applicant.Id, Applicant = applicant, SequenceOrder = 1 }
            }
        };

        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        StatementOfAccount? savedSoa = null;
        appRepoMock
            .Setup(r => r.AddSoaAsync(It.IsAny<StatementOfAccount>(), It.IsAny<CancellationToken>()))
            .Callback<StatementOfAccount, CancellationToken>((s, _) => savedSoa = s)
            .Returns(Task.CompletedTask);

        var handler = new CreateSoaCommandHandler(
            appRepoMock.Object,
            uowMock.Object,
            currentUserMock.Object,
            userRepoMock.Object,
            _calculationEngine,
            tenantContextService: tenantContextMock.Object);

        // Evaluator tries to tamper LF rate from ₱120 -> ₱1.00 and DST from ₱30 -> ₱0.50, while legitimately changing NoOfUnits = 3
        var command = new CreateSoaCommand(
            app.Id,
            null,
            "Individual",
            "Juan Dela Cruz",
            "Cagayan de Oro",
            DateTime.UtcNow.AddDays(15),
            new List<CreateSoaLineItemRequest>
            {
                new("License Fee (Class A)", FeeConstants.Codes.LicenseFee, "Tampered", null, null, 1, 3, 1.00m, 3.00m),
                new("Documentary Stamp Tax (DST)", FeeConstants.Codes.Dst, "Tampered DST", null, null, 0, 1, 0.50m, 0.50m)
            });

        var result = await handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        savedSoa.Should().NotBeNull();
        var lfLine = savedSoa!.LineItems.First(li => li.ItemCode == FeeConstants.Codes.LicenseFee);
        lfLine.FeeRate.Should().Be(120m);
        lfLine.NoOfUnits.Should().Be(3);
        lfLine.Amount.Should().Be(360m);

        var dstLine = savedSoa.LineItems.First(li => li.ItemCode == FeeConstants.Codes.Dst);
        dstLine.FeeRate.Should().Be(30m);
        dstLine.Amount.Should().Be(30m);
    }

    [Fact]
    public async Task CreateSoaCommandHandler_ShouldRejectUnconfiguredCustomFee_ForNonSuperAdminEvaluator()
    {
        var appRepoMock = new Mock<IApplicationFullRepository>();
        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var userRepoMock = new Mock<IUserRepository>();
        var tenantContextMock = new Mock<ITenantContextService>();

        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        userRepoMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(null, "Evaluator One", "Evaluator"));

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Status = ApplicationStatus.Evaluating
        };
        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);

        var handler = new CreateSoaCommandHandler(
            appRepoMock.Object,
            uowMock.Object,
            currentUserMock.Object,
            userRepoMock.Object,
            _calculationEngine,
            tenantContextService: tenantContextMock.Object);

        var command = new CreateSoaCommand(
            app.Id,
            null,
            "Individual",
            "Juan Dela Cruz",
            "Cagayan de Oro",
            DateTime.UtcNow.AddDays(15),
            new List<CreateSoaLineItemRequest>
            {
                new("Arbitrary Custom Fee", "CUSTOM-999", "Invented", null, null, 1, 1, 9999m, 9999m)
            });

        var result = await handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("not configured by the System Administrator");
    }

    [Fact]
    public async Task CrossRegionPrivacy_ShouldBlockRegion7StaffFromReadingRegion1Application_AndExposeOnlyScopedRenewalSummary()
    {
        var region1TenantId = Guid.NewGuid();
        var region7TenantId = Guid.NewGuid();
        var region1LicenseAppId = Guid.NewGuid();
        var region7RenewalAppId = Guid.NewGuid();

        var region1LicenseApp = new Domain.Entities.Application
        {
            Id = region1LicenseAppId,
            TenantId = region1TenantId,
            Tenant = new Tenant { Id = region1TenantId, Name = "NTC Region I" },
            ReferenceNumber = "R1-REF-001",
            Status = ApplicationStatus.Completed,
            Remarks = "CONFIDENTIAL REGION 1 REMARKS",
            IssuedDocumentDetails = new List<IssuedDocumentDetail>
            {
                new()
                {
                    ApplicationId = region1LicenseAppId,
                    DocumentType = "Radio Station License",
                    LicenseNumber = "NTC-R1-2023-001",
                    CallSign = "DU1ABC",
                    IssueDate = new DateTime(2023, 7, 16, 0, 0, 0, DateTimeKind.Utc),
                    ExpiryDate = new DateTime(2025, 7, 16, 0, 0, 0, DateTimeKind.Utc)
                }
            }
        };

        var region7RenewalApp = new Domain.Entities.Application
        {
            Id = region7RenewalAppId,
            TenantId = region7TenantId,
            Tenant = new Tenant { Id = region7TenantId, Name = "NTC Region VII" },
            ReferenceNumber = "R7-REN-001",
            Status = ApplicationStatus.Evaluating,
            RenewedFromApplicationId = region1LicenseAppId
        };

        var appRepoMock = new Mock<IApplicationFullRepository>();
        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(region1LicenseAppId, true, It.IsAny<CancellationToken>())).ReturnsAsync(region1LicenseApp);
        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(region7RenewalAppId, true, It.IsAny<CancellationToken>())).ReturnsAsync(region7RenewalApp);
        appRepoMock.Setup(r => r.GetRegionalSignatoriesAsync(It.IsAny<Guid?>(), It.IsAny<Guid?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto());

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantContextMock.Setup(t => t.IsUserActiveMemberAsync(region7TenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        tenantContextMock.Setup(t => t.IsUserActiveMemberAsync(region1TenantId, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantContextMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { region7TenantId });

        var handler = new GetApplicationByIdQueryHandler(appRepoMock.Object, tenantContextService: tenantContextMock.Object);

        // 1. Direct read of Region 1 application by Region 7 staff MUST be blocked with 403
        var directRegion1Res = await handler.Handle(new GetApplicationByIdQuery(region1LicenseAppId), CancellationToken.None);
        directRegion1Res.Succeeded.Should().BeFalse();
        directRegion1Res.Message.Should().Contain("403 Forbidden");

        // 2. Reading Region 7's renewal application succeeds and exposes ONLY minimal PriorLicenseSummary
        var renewalRes = await handler.Handle(new GetApplicationByIdQuery(region7RenewalAppId), CancellationToken.None);
        renewalRes.Succeeded.Should().BeTrue();
        renewalRes.Data!.PriorLicenseSummary.Should().NotBeNull();
        renewalRes.Data.PriorLicenseSummary!.IssuingRegionName.Should().Be("NTC Region I");
        renewalRes.Data.PriorLicenseSummary.LicenseNumber.Should().Be("NTC-R1-2023-001");
        renewalRes.Data.PriorLicenseSummary.CallSign.Should().Be("DU1ABC");
        renewalRes.Data.PriorLicenseSummary.ExpiryDate.Should().Be(new DateTime(2025, 7, 16, 0, 0, 0, DateTimeKind.Utc));
    }

    [Fact]
    public async Task GetTenantClients_And_GetApplicationsByApplicant_ShouldEnforceRegionIsolation()
    {
        var region1TenantId = Guid.NewGuid();
        var region7TenantId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();

        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantContextMock.Setup(t => t.IsUserActiveMemberAsync(region1TenantId, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantContextMock.Setup(t => t.GetUserActiveTenantIdsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(new List<Guid> { region7TenantId });

        // Region 7 staff querying Region 1 clients gets 0 rows (never hits repo)
        var tenantRepoMock = new Mock<ITenantRepository>();
        var clientsHandler = new GetTenantClientsQueryHandler(tenantRepoMock.Object, tenantContextService: tenantContextMock.Object);
        var clientsRes = await clientsHandler.Handle(new GetTenantClientsQuery(region1TenantId, null, 1, 10), CancellationToken.None);
        clientsRes.TotalCount.Should().Be(0);
        tenantRepoMock.Verify(r => r.GetTenantClientsAsync(It.IsAny<Guid>(), It.IsAny<string?>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()), Times.Never);

        // Region 7 staff querying an applicant's applications only sees Region 7 apps (Region 1 accreditation/permit filtered out)
        var appRepoMock = new Mock<IApplicationFullRepository>();
        var applicantRepoMock = new Mock<IApplicantRepository>();
        applicantRepoMock.Setup(r => r.GetApplicantWithDetailsByIdAsync(applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Domain.Entities.Applicant { Id = applicantId });
        appRepoMock.Setup(r => r.GetByApplicantIdAsync(applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Domain.Entities.Application>
            {
                new() { Id = Guid.NewGuid(), TenantId = region1TenantId, ReferenceNumber = "R1-ACCRED-001", Status = ApplicationStatus.Completed },
                new() { Id = Guid.NewGuid(), TenantId = region7TenantId, ReferenceNumber = "R7-REN-001", Status = ApplicationStatus.Evaluating }
            });

        var byApplicantHandler = new GetApplicationsByApplicantQueryHandler(
            appRepoMock.Object,
            applicantRepoMock.Object,
            tenantContextService: tenantContextMock.Object);

        var byAppRes = await byApplicantHandler.Handle(new GetApplicationsByApplicantQuery(applicantId), CancellationToken.None);
        byAppRes.Succeeded.Should().BeTrue();
        byAppRes.Data.Should().HaveCount(1);
        byAppRes.Data![0].ReferenceNumber.Should().Be("R7-REN-001");
    }
}
