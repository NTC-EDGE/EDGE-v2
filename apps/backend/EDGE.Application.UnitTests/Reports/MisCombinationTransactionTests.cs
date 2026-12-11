using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using Moq;
using Xunit;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Reports.Queries.GetOperationalReportStatistics;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using FeedbackEntity = EDGE.Domain.Entities.Feedback;

namespace EDGE.Application.UnitTests.Reports;

public class MisCombinationTransactionTests
{
    private readonly FormPrintingService _printingService = new();

    [Fact]
    public void ExpandTransactions_ShouldExpandRenewalPlusModification_IntoTwoSeparateTransactions()
    {
        var app = BuildCombinedRslApp(
            primaryVariantType: "Renewal",
            includeModification: true,
            includeDuplicate: false,
            combinationLabel: "Renewal + Modification");

        var expanded = MisTransactionExpander.ExpandTransactions(app);

        expanded.Should().HaveCount(2);
        expanded.Select(x => x.ActionKind).Should().Equal(MisActionKind.Renewal, MisActionKind.Modification);
        MisTransactionExpander.FormatFilingTypeShortCode(app).Should().Be("REN + MOD");
        MisTransactionExpander.FormatFilingTypeDisplayLabel(app).Should().Be("Renewal + Modification");
        MisTransactionExpander.MatchesServiceTypeFilter(app, "Renewal").Should().BeTrue();
        MisTransactionExpander.MatchesServiceTypeFilter(app, "Modification").Should().BeTrue();
        MisTransactionExpander.MatchesServiceTypeFilter(app, "MOD").Should().BeTrue();
        MisTransactionExpander.MatchesServiceTypeFilter(app, "Duplicate").Should().BeFalse();
    }

    [Fact]
    public void ExpandTransactions_ShouldExpandRenewalPlusModificationPlusDuplicate_IntoThreeSeparateTransactions()
    {
        var app = BuildCombinedRslApp(
            primaryVariantType: "Renewal",
            includeModification: true,
            includeDuplicate: true,
            combinationLabel: "Renewal + Modification + Duplicate");

        var expanded = MisTransactionExpander.ExpandTransactions(app);

        expanded.Should().HaveCount(3);
        expanded.Select(x => x.ActionKind).Should().Equal(
            MisActionKind.Renewal,
            MisActionKind.Modification,
            MisActionKind.Duplicate);
        MisTransactionExpander.FormatFilingTypeShortCode(app).Should().Be("REN + MOD + DUP");
        MisTransactionExpander.MatchesServiceTypeFilter(app, "Duplicate").Should().BeTrue();
    }

    [Fact]
    public void ExpandTransactions_ShouldCountStandaloneModification_AsOneTransaction()
    {
        var app = BuildCombinedRslApp(
            primaryVariantType: "Modification",
            includeModification: true,
            includeDuplicate: false,
            combinationLabel: "Modification");

        var expanded = MisTransactionExpander.ExpandTransactions(app);

        expanded.Should().HaveCount(1);
        expanded[0].ActionKind.Should().Be(MisActionKind.Modification);
        MisTransactionExpander.FormatFilingTypeShortCode(app).Should().Be("MOD");
    }

    [Fact]
    public void ExpandTransactions_ShouldExpandMultiApplicantCombinationFiling()
    {
        var app = new ApplicationSummaryDto
        {
            Id = Guid.NewGuid(),
            Status = "Completed",
            ServiceCategory = "Licenses",
            ServiceName = "Private Portable (P-CV) Radio Station License",
            ServiceVariantType = "Renewal",
            IncludeModification = true,
            CreatedAt = new DateTime(2026, 4, 10, 9, 0, 0, DateTimeKind.Utc),
            Applicants = new List<ApplicantSummaryDto>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    Name = "Unit 1",
                    ServiceName = "Private Portable (P-CV) Radio Station License",
                    ApplicationType = "Renewal",
                    IncludeModification = true
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    Name = "Unit 2",
                    ServiceName = "Private Portable (P-CV) Radio Station License",
                    ApplicationType = "Renewal",
                    IncludeModification = true
                }
            }
        };

        var expanded = MisTransactionExpander.ExpandTransactions(app);

        expanded.Should().HaveCount(4);
        expanded.Count(x => x.ActionKind == MisActionKind.Renewal).Should().Be(2);
        expanded.Count(x => x.ActionKind == MisActionKind.Modification).Should().Be(2);
    }

    [Fact]
    public void PrintStatutoryReport_MisStandardAndNtcSheet_ShouldReflectTwoTransactionsWithoutDoublingRevenue()
    {
        var now = new DateTime(2026, 4, 15, 9, 0, 0, DateTimeKind.Utc);
        var app = BuildCombinedRslApp(
            primaryVariantType: "Renewal",
            includeModification: true,
            includeDuplicate: false,
            combinationLabel: "Renewal + Modification",
            createdAt: now);

        var receipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            OfficialReceiptNumber = "OR-2026-00999",
            PayorName = "Acme Radio Corp",
            Amount = 1530m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Issued,
            IssuedAt = now,
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "LIC", Description = "RSL Renewal Fee", Amount = 1000m },
                new() { FeeCode = "LIC", Description = "RSL Modification Fee", Amount = 500m },
                new() { FeeCode = "DST", Description = "Documentary Stamp Tax", Amount = 30m }
            }
        };

        var tx = new TenantTransactionDto(
            Id: app.Id,
            RefNo: receipt.OfficialReceiptNumber,
            ApplicantName: "Acme Radio Corp",
            ServiceType: app.ServiceName!,
            Amount: 1530m,
            PaymentStatus: "Paid",
            Date: now);

        // 1. Standard MIS PDF: verify Section I Rec REN/MOD = 2, OnTime REN/MOD = 2, Section II Dup/Mod = 0, and exact single-OR financials
        var standardModel = BuildReportModel(ReportConstants.MisOps.Code, ReportConstants.MisOps.Title, ReportConstants.FormatStandard, app, tx, receipt, now);
        var standardPdfBytes = _printingService.PrintStatutoryReport(standardModel);
        string standardText = ExtractPdfText(standardPdfBytes);

        standardText.Should().Contain("Private Portable (P-CV) / Land Mobile (ML-CV) 0 0 2");
        standardText.Should().Contain("Demo Permit (TP) / Storage / Duplicate / Modification / VAS 0 0 0 0 0 0 0 0");
        standardText.Should().Contain("Total Applications Logged (Total Transactions)");
        standardText.Should().Contain("D) Licensing Fees (RSL / ROC) 1,500.00");
        standardText.Should().Contain("Documentary Stamp Tax (DST) Collected / Deposited 30.00 / 0.00");
        standardText.Should().NotContain("3,000.00");
        standardText.Should().NotContain("3,060.00");

        // 2. Standard MIS PDF for Renewal + Duplicate: 1 in Section I Private Portable + 1 in Section II Duplicate/Modification
        var renDupApp = BuildCombinedRslApp(
            primaryVariantType: "Renewal",
            includeModification: false,
            includeDuplicate: true,
            combinationLabel: "Renewal + Duplicate",
            createdAt: now);
        var renDupModel = BuildReportModel(ReportConstants.MisOps.Code, ReportConstants.MisOps.Title, ReportConstants.FormatStandard, renDupApp, tx, receipt, now);
        var renDupPdfBytes = _printingService.PrintStatutoryReport(renDupModel);
        string renDupText = ExtractPdfText(renDupPdfBytes);

        renDupText.Should().Contain("Private Portable (P-CV) / Land Mobile (ML-CV) 0 0 1");
        renDupText.Should().Contain("Demo Permit (TP) / Storage / Duplicate / Modification / VAS 0 1");

        // 3. NTC Sheet MIS PDF generates cleanly
        var sheetModel = BuildReportModel(ReportConstants.MisOps.Code, ReportConstants.MisOps.Title, ReportConstants.FormatNtcSheet, app, tx, receipt, now);
        var sheetPdfBytes = _printingService.PrintStatutoryReport(sheetModel);
        Encoding.ASCII.GetString(sheetPdfBytes.Take(5).ToArray()).Should().Be("%PDF-");
        string sheetText = ExtractPdfText(sheetPdfBytes);
        sheetText.Should().Contain("Private Portable (P-CV)");
        sheetText.Should().Contain("RSL Duplicate / Permit to Duplicate / Permit for Modification 0 0");

        // 4. Application Summary NTC Sheet PDF generates cleanly with expanded SUMMARY entries and single OR amount
        var sumModel = BuildReportModel(ReportConstants.AppSumSvc.Code, ReportConstants.AppSumSvc.Title, ReportConstants.FormatNtcSheet, app, tx, receipt, now);
        var sumPdfBytes = _printingService.PrintStatutoryReport(sumModel);
        Encoding.ASCII.GetString(sumPdfBytes.Take(5).ToArray()).Should().Be("%PDF-");
        string sumText = ExtractPdfText(sumPdfBytes);
        sumText.Should().Contain("(REN)");
        sumText.Should().Contain("(MOD)");
        sumText.Should().NotContain("3,060.00");
    }

    [Fact]
    public async Task OperationalStatisticsQueryHandler_ShouldCountCombinedFilingAsTwoTransactions_AndKeepSingleReceiptRevenue()
    {
        var tenantId = Guid.NewGuid();
        var now = new DateTime(2026, 4, 15, 9, 0, 0, DateTimeKind.Utc);
        var app = BuildCombinedRslApp(
            primaryVariantType: "Renewal",
            includeModification: true,
            includeDuplicate: false,
            combinationLabel: "Renewal + Modification",
            createdAt: now);

        var appRepo = new Mock<IApplicationFullRepository>();
        var tenantRepo = new Mock<ITenantRepository>();
        var feedbackRepo = new Mock<IFeedbackRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var currentUser = new Mock<ICurrentUserService>();

        currentUser.Setup(u => u.UserId).Returns("user-mis-test");
        tenantCtx.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        tenantCtx.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        appRepo
            .Setup(a => a.GetPagedApplicationSummaryDtosAsync(
                null, null, null, null, null, 1, 1000, null, null, tenantId, null, null, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new PagedApplicationListDto
            {
                Items = new List<ApplicationSummaryDto> { app },
                TotalCount = 1,
                PageNumber = 1,
                PageSize = 1000
            });

        var paidTx = new List<TenantTransactionDto>
        {
            new(
                Id: app.Id,
                RefNo: "OR-2026-00999",
                ApplicantName: "Acme Radio Corp",
                ServiceType: app.ServiceName!,
                Amount: 1530m,
                PaymentStatus: "Paid",
                Date: now)
        };

        tenantRepo
            .Setup(t => t.GetTenantTransactionsAsync(tenantId, null, 1, 1000, It.IsAny<CancellationToken>()))
            .ReturnsAsync((paidTx, 1));

        feedbackRepo
            .Setup(f => f.GetByTenantAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FeedbackEntity>());

        var handler = new GetOperationalReportStatisticsQueryHandler(
            appRepo.Object,
            tenantRepo.Object,
            feedbackRepo.Object,
            tenantCtx.Object,
            currentUser.Object);

        var response = await handler.Handle(
            new GetOperationalReportStatisticsQuery(TenantId: tenantId, PeriodMode: "monthly", Year: 2026, Month: 4),
            CancellationToken.None);

        response.Succeeded.Should().BeTrue();
        var data = response.Data!;
        data.Summary.TotalApps.Should().Be(2);
        data.Summary.ApprovedCount.Should().Be(2);
        data.Summary.TotalCollected.Should().Be(1530m);

        var misCard = data.StatutoryReports.Single(r => r.Code == ReportConstants.MisOps.Code);
        misCard.RecordCount.Should().Be(2);
        misCard.TotalAmount.Should().Be(1530m);

        var volCard = data.StatutoryReports.Single(r => r.Code == ReportConstants.AppVol01.Code);
        volCard.RecordCount.Should().Be(2);

        var coaCard = data.StatutoryReports.Single(r => r.Code == ReportConstants.CoaApp26Monthly.Code);
        coaCard.RecordCount.Should().Be(1);
        coaCard.TotalAmount.Should().Be(1530m);

        var dstCard = data.StatutoryReports.Single(r => r.Code == ReportConstants.BirDst01.Code);
        dstCard.RecordCount.Should().Be(1);
        dstCard.TotalAmount.Should().Be(30m);
    }

    private static ApplicationSummaryDto BuildCombinedRslApp(
        string primaryVariantType,
        bool includeModification,
        bool includeDuplicate,
        string combinationLabel,
        DateTime? createdAt = null)
    {
        var ts = createdAt ?? new DateTime(2026, 4, 15, 9, 0, 0, DateTimeKind.Utc);
        return new ApplicationSummaryDto
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-00999",
            ReferenceNumber = "REF-2026-00999",
            Status = "Completed",
            ServiceCategory = "Licenses",
            ServiceName = "Private Portable (P-CV) Radio Station License",
            ServiceVariantType = primaryVariantType,
            ServiceVariantName = primaryVariantType,
            IncludeModification = includeModification,
            IncludeDuplicate = includeDuplicate,
            CombinationLabel = combinationLabel,
            PayorName = "Acme Radio Corp",
            OfficialReceiptNumber = "OR-2026-00999",
            AmountPaid = 1530m,
            TotalAmountDue = 1530m,
            CreatedAt = ts,
            UpdatedAt = ts
        };
    }

    private static StatutoryReportModel BuildReportModel(
        string code,
        string title,
        string format,
        ApplicationSummaryDto app,
        TenantTransactionDto tx,
        OfficialReceipt receipt,
        DateTime now)
    {
        return new StatutoryReportModel
        {
            Code = code,
            Title = title,
            Format = format,
            Agency = "National Telecommunications Commission (NTC)",
            Frequency = "Monthly",
            LegalBasis = "NTC Annual Operating Plan & DBM Target Directives",
            TenantName = "NTC Region X - Northern Mindanao",
            Period = "2026-04-01 to 2026-04-30",
            StartDate = "2026-04-01",
            EndDate = "2026-04-30",
            GeneratedBy = "Engr. Juan Dela Cruz",
            GeneratedAt = now,
            Applications = new List<ApplicationSummaryDto> { app },
            Transactions = new List<TenantTransactionDto> { tx },
            PaidTransactions = new List<TenantTransactionDto> { tx },
            OfficialReceipts = new List<OfficialReceipt> { receipt },
            BankDeposits = new List<BankDeposit>(),
            FeedbackCount = 0,
            AverageCsat = 5.0
        };
    }

    private static string ExtractPdfText(byte[] pdfBytes)
    {
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        var sb = new StringBuilder();
        for (int i = 1; i <= pdfDoc.GetNumberOfPages(); i++)
        {
            sb.AppendLine(PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(i)));
        }
        return sb.ToString();
    }
}
