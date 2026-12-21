using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.DTOs;
using EDGE.Application.Reports.Queries.GenerateStatutoryReportPdf;
using EDGE.Application.Reports.Queries.GetOpReport;
using EDGE.Application.Reports.Queries.GetSoaReport;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using FeedbackEntity = EDGE.Domain.Entities.Feedback;

namespace EDGE.Application.UnitTests.Reports;

public class SoaOpReportTests
{
    [Fact]
    public void SoaValidator_EndDateBeforeStartDate_FailsValidation()
    {
        var validator = new GetSoaReportQueryValidator();
        var result = validator.Validate(new GetSoaReportQuery(
            StartDate: new DateTime(2026, 5, 10),
            EndDate: new DateTime(2026, 5, 1)));

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.ErrorMessage.Contains("EndDate"));
    }

    [Fact]
    public void SoaValidator_InvalidStatusOrIntent_FailsValidation()
    {
        var validator = new GetSoaReportQueryValidator();
        var badStatus = validator.Validate(new GetSoaReportQuery(SoaStatus: "InvalidStatus"));
        var badIntent = validator.Validate(new GetSoaReportQuery(FilingIntent: "UnknownIntent"));

        badStatus.IsValid.Should().BeFalse();
        badIntent.IsValid.Should().BeFalse();
    }

    [Fact]
    public void SoaValidator_ValidFilters_PassesValidation()
    {
        var validator = new GetSoaReportQueryValidator();
        var result = validator.Validate(new GetSoaReportQuery(
            TenantId: Guid.NewGuid(),
            StartDate: new DateTime(2026, 5, 1),
            EndDate: new DateTime(2026, 5, 31),
            SoaStatus: "Approved",
            FilingIntent: "AssessmentOnly",
            ServiceName: "Amateur Radio Station License"));

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public void OpValidator_InvalidStatusOrMethod_FailsValidation()
    {
        var validator = new GetOpReportQueryValidator();
        var badStatus = validator.Validate(new GetOpReportQuery(OpStatus: "Cancelled"));
        var badMethod = validator.Validate(new GetOpReportQuery(PaymentMethod: "Crypto"));

        badStatus.IsValid.Should().BeFalse();
        badMethod.IsValid.Should().BeFalse();
    }

    [Fact]
    public void OpValidator_ValidFilters_PassesValidation()
    {
        var validator = new GetOpReportQueryValidator();
        var result = validator.Validate(new GetOpReportQuery(
            TenantId: Guid.NewGuid(),
            StartDate: new DateTime(2026, 5, 1),
            EndDate: new DateTime(2026, 5, 31),
            OpStatus: "Paid",
            PaymentMethod: "Cash",
            ServiceName: "Radio Station License"));

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task GetSoaReportHandler_NonMember_ReturnsForbidden()
    {
        var tenantId = Guid.NewGuid();
        var repo = new Mock<ISoaOpReportRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        var handler = new GetSoaReportQueryHandler(repo.Object, tenantCtx.Object);
        var res = await handler.Handle(new GetSoaReportQuery(TenantId: tenantId), CancellationToken.None);

        res.Succeeded.Should().BeFalse();
        res.Message.Should().StartWith("403");
    }

    [Fact]
    public async Task GetSoaReportHandler_ActiveMember_ReturnsReportAndPassesFilters()
    {
        var tenantId = Guid.NewGuid();
        var repo = new Mock<ISoaOpReportRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var expected = new SoaReportDto
        {
            TenantDisplayName = "NTC Region VII",
            TotalSoaCount = 3,
            TotalAssessedAmount = 4500m,
            ApprovedCount = 2,
            ApprovedAmount = 3000m,
            AssessmentOnlyCount = 1,
            RegularCount = 2,
        };

        repo.Setup(r => r.GetSoaReportAsync(
                tenantId,
                It.IsAny<DateTime?>(),
                It.IsAny<DateTime?>(),
                It.Is<IReadOnlyCollection<string>?>(f => f != null && f.Count == 1),
                "Approved",
                "Regular",
                "Ship Station License",
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(expected);

        var handler = new GetSoaReportQueryHandler(repo.Object, tenantCtx.Object);
        var res = await handler.Handle(new GetSoaReportQuery(
            TenantId: tenantId,
            StartDate: new DateTime(2026, 6, 1),
            EndDate: new DateTime(2026, 6, 30),
            FieldOffices: "Cebu Field Office",
            SoaStatus: "Approved",
            FilingIntent: "Regular",
            ServiceName: "Ship Station License"), CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        res.Data.Should().NotBeNull();
        res.Data!.TotalSoaCount.Should().Be(3);
        res.Data.TotalAssessedAmount.Should().Be(4500m);
    }

    [Fact]
    public async Task GetOpReportHandler_RestrictedSuperAdmin_ReturnsForbidden()
    {
        var tenantId = Guid.NewGuid();
        var repo = new Mock<ISoaOpReportRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var visibility = new Mock<ITenantDataVisibilityService>();

        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);
        visibility.Setup(v => v.CanCurrentUserViewTenantOperationalDataAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var handler = new GetOpReportQueryHandler(repo.Object, tenantCtx.Object, visibility.Object);
        var res = await handler.Handle(new GetOpReportQuery(TenantId: tenantId), CancellationToken.None);

        res.Succeeded.Should().BeFalse();
        res.Message.Should().StartWith("403");
    }

    [Fact]
    public async Task GetOpReportHandler_ActiveMember_ReturnsReportData()
    {
        var tenantId = Guid.NewGuid();
        var repo = new Mock<ISoaOpReportRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var expected = new OpReportDto
        {
            TenantDisplayName = "NTC NCR",
            TotalOpCount = 5,
            TotalAmountDue = 10000m,
            TotalAmountReceived = 7500m,
            TotalOutstandingBalance = 2500m,
            CollectionRatePercent = 75.0,
            PaidCount = 4,
            BilledCount = 1,
        };

        repo.Setup(r => r.GetOpReportAsync(
                tenantId,
                It.IsAny<DateTime?>(),
                It.IsAny<DateTime?>(),
                It.IsAny<IReadOnlyCollection<string>?>(),
                "Paid",
                "Cash",
                null,
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(expected);

        var handler = new GetOpReportQueryHandler(repo.Object, tenantCtx.Object);
        var res = await handler.Handle(new GetOpReportQuery(
            TenantId: tenantId,
            StartDate: new DateTime(2026, 6, 1),
            EndDate: new DateTime(2026, 6, 30),
            OpStatus: "Paid",
            PaymentMethod: "Cash"), CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        res.Data!.TotalAmountReceived.Should().Be(7500m);
        res.Data.CollectionRatePercent.Should().Be(75.0);
    }

    [Theory]
    [InlineData("NTC-SOA-REG", "standard")]
    [InlineData("NTC-SOA-REG", "ntc-sheet")]
    [InlineData("NTC-OP-REG", "standard")]
    [InlineData("NTC-OP-REG", "ntc-sheet")]
    public async Task GenerateStatutoryReportPdf_SoaAndOpReports_DispatchesToRepositoryAndPdfGenerator(
        string reportCode,
        string format)
    {
        var tenantId = Guid.NewGuid();
        var mockAppRepo = new Mock<IApplicationFullRepository>();
        var mockTenantRepo = new Mock<ITenantRepository>();
        var mockOfficeRepo = new Mock<IFieldOfficeRepository>();
        var mockReceiptRepo = new Mock<IOfficialReceiptRepository>();
        var mockDepositRepo = new Mock<IBankDepositRepository>();
        var mockFeedbackRepo = new Mock<IFeedbackRepository>();
        var mockTenantCtx = new Mock<ITenantContextService>();
        var mockCurrentUser = new Mock<ICurrentUserService>();
        var mockUserRepo = new Mock<IUserRepository>();
        var mockMemberRepo = new Mock<ITenantMemberRepository>();
        var mockRegConfig = new Mock<IRegionalConfigurationService>();
        var mockPdfGen = new Mock<IStatutoryReportPdfGenerator>();
        var mockSoaOpRepo = new Mock<ISoaOpReportRepository>();

        mockCurrentUser.Setup(u => u.UserId).Returns(Guid.NewGuid().ToString());
        mockTenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        mockTenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        mockTenantRepo.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Tenant { Id = tenantId, Name = "NTC Region VII" });
        mockRegConfig.Setup(r => r.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto());
        mockAppRepo.Setup(a => a.GetPagedApplicationSummaryDtosAsync(
                null, null, null, null, null,
                It.IsAny<int>(), It.IsAny<int>(),
                null, null, tenantId, null, null, null, null,
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(new PagedApplicationListDto
            {
                Items = new List<ApplicationSummaryDto>(),
                TotalCount = 0,
                PageNumber = 1,
                PageSize = 1000
            });
        mockTenantRepo.Setup(t => t.GetTenantTransactionsAsync(
                tenantId, null, It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((new List<TenantTransactionDto>(), 0));
        mockReceiptRepo.Setup(r => r.GetByTenantAsync(
                tenantId, null, null, It.IsAny<DateTime?>(), It.IsAny<DateTime?>(), null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OfficialReceipt>());
        mockDepositRepo.Setup(d => d.GetByTenantAsync(
                tenantId, null, null, It.IsAny<DateTime?>(), It.IsAny<DateTime?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<BankDeposit>());
        mockFeedbackRepo.Setup(f => f.GetByTenantAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FeedbackEntity>());
        mockOfficeRepo.Setup(o => o.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FieldOffice>());

        mockSoaOpRepo.Setup(r => r.GetSoaReportAsync(
                tenantId,
                It.IsAny<DateTime?>(),
                It.IsAny<DateTime?>(),
                It.IsAny<IReadOnlyCollection<string>?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SoaReportDto { TenantDisplayName = "NTC Region VII", TotalSoaCount = 2, TotalAssessedAmount = 1500m });

        mockSoaOpRepo.Setup(r => r.GetOpReportAsync(
                tenantId,
                It.IsAny<DateTime?>(),
                It.IsAny<DateTime?>(),
                It.IsAny<IReadOnlyCollection<string>?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(new OpReportDto { TenantDisplayName = "NTC Region VII", TotalOpCount = 2, TotalAmountDue = 1500m, TotalAmountReceived = 1500m });

        StatutoryReportDocumentData? capturedDoc = null;
        mockPdfGen.Setup(g => g.GeneratePdf(It.IsAny<StatutoryReportDocumentData>()))
            .Callback<StatutoryReportDocumentData>(d => capturedDoc = d)
            .Returns(new byte[] { 0x25, 0x50, 0x44, 0x46 });

        var handler = new GenerateStatutoryReportPdfQueryHandler(
            mockAppRepo.Object,
            mockTenantRepo.Object,
            mockOfficeRepo.Object,
            mockReceiptRepo.Object,
            mockDepositRepo.Object,
            mockFeedbackRepo.Object,
            mockTenantCtx.Object,
            mockCurrentUser.Object,
            mockUserRepo.Object,
            mockMemberRepo.Object,
            mockRegConfig.Object,
            mockPdfGen.Object,
            soaOpReportRepository: mockSoaOpRepo.Object);

        var result = await handler.Handle(new GenerateStatutoryReportPdfQuery(
            Code: reportCode,
            TenantId: tenantId,
            StartDate: new DateTime(2026, 6, 1),
            EndDate: new DateTime(2026, 6, 30),
            Format: format,
            BillingStatus: reportCode == ReportConstants.SoaRegister.Code ? "Approved" : "Paid",
            FilingIntent: reportCode == ReportConstants.SoaRegister.Code ? "Regular" : null,
            PaymentMethod: reportCode == ReportConstants.OpRegister.Code ? "Cash" : null), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.FileName.Should().Contain(reportCode);
        capturedDoc.Should().NotBeNull();
        capturedDoc!.Code.Should().Be(reportCode);
        capturedDoc.Format.Should().Be(format);

        if (reportCode == ReportConstants.SoaRegister.Code)
        {
            capturedDoc.SoaReport.Should().NotBeNull();
            capturedDoc.SoaReport!.TotalSoaCount.Should().Be(2);
            capturedDoc.OpReport.Should().BeNull();
        }
        else
        {
            capturedDoc.OpReport.Should().NotBeNull();
            capturedDoc.OpReport!.TotalOpCount.Should().Be(2);
            capturedDoc.SoaReport.Should().BeNull();
        }
    }
}
