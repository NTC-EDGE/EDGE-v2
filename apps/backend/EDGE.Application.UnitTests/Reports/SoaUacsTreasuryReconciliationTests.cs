using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Receipts.Helpers;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using FluentAssertions;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace EDGE.Application.UnitTests.Reports;

public sealed class SoaUacsTreasuryReconciliationTests
{
    public SoaUacsTreasuryReconciliationTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    private static string ExtractPdfText(byte[] pdfBytes)
    {
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdf = new PdfDocument(reader);
        var sb = new StringBuilder();
        for (int i = 1; i <= pdf.GetNumberOfPages(); i++)
        {
            sb.AppendLine(PdfTextExtractor.GetTextFromPage(pdf.GetPage(i)));
        }
        return sb.ToString();
    }

    [Theory]
    [InlineData("PUR", "Permit to Purchase", "4-02-01-010")]
    [InlineData("POS", "Permit to Possess/Storage", "4-02-01-010")]
    [InlineData("CPF", "Construction Permit Fee", "4-02-01-010")]
    [InlineData("PF", "Permit Fee", "4-02-01-010")]
    [InlineData("IMP", "Permit to Import", "4-02-01-010")]
    [InlineData("REG", "Registration Fee", "4-02-01-020")]
    [InlineData("EXAM", "Examination Fee", "4-02-01-030")]
    [InlineData("DUP", "Duplicate Copy Fee", "4-02-01-040")]
    [InlineData("FC", "Verification & Authentication", "4-02-01-040")]
    [InlineData("LF", "Radio Station License", "4-02-01-060")]
    [InlineData("ROC", "Radio Operator's Cert.", "4-02-01-060")]
    [InlineData("MOD", "Modification Fee", "4-02-01-060")]
    [InlineData("SRF", "Supervision & Regulation Fee", "4-02-01-070")]
    [InlineData("SUF", "Spectrum User's Fee (SUF)", "4-02-01-080")]
    [InlineData("IF", "Inspection Fee", "4-02-01-100")]
    [InlineData("FF", "Filing Fee", "4-02-01-130")]
    [InlineData("AF", "Application Fee", "4-02-01-130")]
    [InlineData("SUR", "Surcharge", "4-02-01-140")]
    [InlineData("SUR_SUF", "SUF Surcharge", "4-02-01-140")]
    [InlineData("SEM", "Seminar Fee", "4-02-02-040")]
    [InlineData("DST", "Documentary Stamp Tax (DST)", "2-02-01-050")]
    [InlineData("4-01-04-010", "Documentary Stamp Tax (DST)", "2-02-01-050")]
    [InlineData("4-02-01-060", "Radio Station License", "4-02-01-060")]
    [InlineData("4-02-01-080", "Spectrum User's Fee (SUF)", "4-02-01-080")]
    [InlineData("4-02-01-100", "Inspection Fee", "4-02-01-100")]
    [InlineData("4-02-02-100", "Inspection Fee (legacy code)", "4-02-01-100")]
    [InlineData("4-02-01-130", "Filling Fee", "4-02-01-130")]
    [InlineData("4-02-01-140", "Fines/Penalties/Surcharges", "4-02-01-140")]
    [InlineData("4-02-02-040", "Seminar Fee", "4-02-02-040")]
    public void ResolveUacsAccountCode_ShouldMapAllSoaAndCanonicalCodesAccurately(
        string feeCode,
        string description,
        string expectedUacs)
    {
        SoaUacsAccountMapper.ResolveUacsAccountCode(feeCode, description).Should().Be(expectedUacs);
    }

    [Fact]
    public void ClassifyReceiptOrFallback_MultiLineOr_ShouldSplitEveryFeeIntoExactUacsAndDailySubColumns()
    {
        var receipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            OfficialReceiptNumber = "OR-2026-8801",
            Amount = 5550m,
            Status = ReceiptStatus.Deposited,
            IssuedAt = new DateTime(2026, 4, 15, 9, 0, 0, DateTimeKind.Utc),
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "PUR", Description = "Permit to Purchase", Amount = 180m },
                new() { FeeCode = "CPF", Description = "Construction Permit Fee", Amount = 360m },
                new() { FeeCode = "FF", Description = "Filing Fee", Amount = 180m },
                new() { FeeCode = "LF", Description = "Radio Station License", Amount = 1200m },
                new() { FeeCode = "IF", Description = "Inspection Fee", Amount = 600m },
                new() { FeeCode = "SUF", Description = "Spectrum User's Fee (SUF)", Amount = 2400m },
                new() { FeeCode = "SUR", Description = "Late Renewal Surcharge", Amount = 600m },
                new() { FeeCode = "4-01-04-010", Description = "Documentary Stamp Tax (DST)", Amount = 30m }
            }
        };

        var result = SoaUacsAccountMapper.ClassifyReceiptOrFallback(receipt, receipt.Amount, "Private Radio Station License");

        result.HasExplicitLineItems.Should().BeTrue();
        result.Total.Should().Be(5550m);
        result.PermitFees.Should().Be(540m); // 180 PUR + 360 CPF
        result.ProcessingFilingFees.Should().Be(180m);
        result.LicenseFees.Should().Be(1200m);
        result.InspectionFees.Should().Be(600m);
        result.SpectrumSuf.Should().Be(2400m);
        result.FinesPenalties.Should().Be(600m);
        result.Dst.Should().Be(30m);
        result.OtherIncome.Should().Be(0m);
        result.PrimaryNonDstNgCode.Should().Be(SoaUacsAccountMapper.CodeSpectrumSuf);

        // Daily sub-columns split Permit vs CP and Insp vs App accurately on the same OR
        result.Daily.Total.Should().Be(5550m);
        result.Daily.PermitPp.Should().Be(180m);
        result.Daily.ConstCp.Should().Be(360m);
        result.Daily.AppAf.Should().Be(180m);
        result.Daily.RslLf.Should().Be(1200m);
        result.Daily.RocCf.Should().Be(0m);
        result.Daily.InspIf.Should().Be(600m);
        result.Daily.Suf.Should().Be(2400m);
        result.Daily.SurFines.Should().Be(600m);
        result.Daily.Dst.Should().Be(30m);
    }

    [Fact]
    public void ClassifyReceiptOrFallback_HistoricalGenericPaymentOr_ShouldRecoverLinkedSoaLineItemsIncludingPartialScaling()
    {
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            TotalAmount = 1000m,
            LineItems = new List<SoaLineItem>
            {
                new() { ItemCode = "4-02-01-060", Particular = "Radio Station License", Amount = 600m },
                new() { ItemCode = "4-02-01-130", Particular = "Filing Fee", Amount = 200m },
                new() { ItemCode = "4-02-01-100", Particular = "Inspection Fee", Amount = 200m }
            }
        };

        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            OpNumber = "OP-2026-001",
            AmountDue = 1000m,
            StatementOfAccount = soa
        };

        var partialOr = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            OfficialReceiptNumber = "OR-2026-8802",
            Amount = 500m, // 50% partial payment
            OrderOfPayment = op,
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "PAYMENT", Description = "Payment for OP #OP-2026-001", Amount = 500m }
            }
        };

        var result = SoaUacsAccountMapper.ClassifyReceiptOrFallback(partialOr, 500m, "RSL");

        result.HasExplicitLineItems.Should().BeTrue();
        result.Total.Should().Be(500m);
        result.LicenseFees.Should().Be(300m);
        result.ProcessingFilingFees.Should().Be(100m);
        result.InspectionFees.Should().Be(100m);
        result.Dst.Should().Be(0m);
    }

    [Fact]
    public void NgcdsClassifier_ShouldRecognizeDashedUacsCodesForDstAndSuf()
    {
        NgcdsFeeBucketClassifier.Classify("4-01-04-010", "Custom Stamp Label").Should().Be(NgcdsFeeBucket.Dst);
        NgcdsFeeBucketClassifier.Classify("2-02-01-050", "Due to BIR").Should().Be(NgcdsFeeBucket.Dst);
        NgcdsFeeBucketClassifier.Classify("4-02-01-080", "Custom Spectrum Line").Should().Be(NgcdsFeeBucket.Suf);
        NgcdsFeeBucketClassifier.Classify("4-02-01-060", "Radio Station License").Should().Be(NgcdsFeeBucket.OtherFees);
    }

    [Fact]
    public void TreasuryPdfReports_ShouldAllocateMultiLineOrAcrossExactUacsRowsWithoutLumping()
    {
        var orId = Guid.NewGuid();
        var receipt = new OfficialReceipt
        {
            Id = orId,
            OfficialReceiptNumber = "OR-2026-9100",
            PayorName = "Acme Telecom Corp",
            Amount = 5550m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Deposited,
            IssuedAt = new DateTime(2026, 4, 20, 10, 0, 0, DateTimeKind.Utc),
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "PUR", Description = "Permit to Purchase", Amount = 180m },
                new() { FeeCode = "CPF", Description = "Construction Permit Fee", Amount = 360m },
                new() { FeeCode = "FF", Description = "Filing Fee", Amount = 180m },
                new() { FeeCode = "LF", Description = "Radio Station License", Amount = 1200m },
                new() { FeeCode = "IF", Description = "Inspection Fee", Amount = 600m },
                new() { FeeCode = "SUF", Description = "Spectrum User's Fee (SUF)", Amount = 2400m },
                new() { FeeCode = "SUR", Description = "Late Renewal Surcharge", Amount = 600m },
                new() { FeeCode = "4-01-04-010", Description = "Documentary Stamp Tax (DST)", Amount = 30m }
            }
        };

        var tx = new TenantTransactionDto(
            Id: orId,
            RefNo: "OR-2026-9100",
            ApplicantName: "Acme Telecom Corp",
            ServiceType: "Private Radio Station License",
            Amount: 5550m,
            PaymentStatus: "Paid",
            Date: receipt.IssuedAt);

        StatutoryReportModel BuildModel(string code, string format) => new()
        {
            Code = code,
            Format = format,
            Title = code,
            TenantName = "NTC Region I",
            Period = "April 2026",
            StartDate = "2026-04-01",
            EndDate = "2026-04-30",
            PaidTransactions = new[] { tx },
            YtdPaidTransactions = new[] { tx },
            OfficialReceipts = new[] { receipt },
            YtdOfficialReceipts = new[] { receipt }
        };

        // 1. BTr Income Report — NTC Sheet Format (14 NG accounts, split across exact accounts!)
        var btrSheetBytes = new StatutoryReportDocument(BuildModel("NTC-BTR-INC-01", ReportConstants.FormatNtcSheet)).GeneratePdf();
        Encoding.ASCII.GetString(btrSheetBytes.Take(5).ToArray()).Should().Be("%PDF-");
        var btrSheetText = ExtractPdfText(btrSheetBytes);
        btrSheetText.Should().Contain("Permit Fees 4-02-01-010 540.00");
        btrSheetText.Should().Contain("Registration Fees 4-02-01-020 — — — — — — —");
        btrSheetText.Should().Contain("Examination Fees 4-02-01-030 — — — — — — —");
        btrSheetText.Should().Contain("Licensing Fees 4-02-01-060 1,200.00");
        btrSheetText.Should().Contain("Spectrum Usage Fees (SUF) 4-02-01-080 2,400.00 30.00 30.00 2,400.00");
        btrSheetText.Should().Contain("Inspection Fees 4-02-01-100 600.00");
        btrSheetText.Should().Contain("Processing / Filing Fees 4-02-01-130 180.00");
        btrSheetText.Should().Contain("Fines and Penalties - Service Income 4-02-01-140 600.00");
        btrSheetText.Should().Contain("Seminar / Training Fees 4-02-02-040 — — — — — — —");
        btrSheetText.Should().Contain("TOTAL 5,520.00 30.00 30.00 5,520.00 5,520.00 5,520.00 0.00");

        // 2. BTr Income Report — Standard Format (updated titles & BTr clearing accounts)
        var btrStdBytes = new StatutoryReportDocument(BuildModel("NTC-BTR-INC-01", ReportConstants.FormatStandard)).GeneratePdf();
        Encoding.ASCII.GetString(btrStdBytes.Take(5).ToArray()).Should().Be("%PDF-");
        var btrStdText = ExtractPdfText(btrStdBytes);
        btrStdText.Should().Contain("4-02-01-080 Spectrum Usage Fees (SUF)");
        btrStdText.Should().Contain("BTr-NTC DICT-SAGF 2,400.00 2,400.00 0.00");
        btrStdText.Should().Contain("4-02-01-100 Inspection Fees");
        btrStdText.Should().Contain("4-02-01-130 Processing / Filing Fees");
        btrStdText.Should().Contain("4-02-02-040 Seminar / Training Fees");
        btrStdText.Should().Contain("Due to BIR — Documentary Stamp Tax (SOA 4-01-04-010");
        btrStdText.Should().Contain("GRAND TOTAL NATIONAL TREASURY COLLECTIONS & DEPOSITS PHP 5,550.00 PHP 5,550.00 PHP 0.00");

        // 3. Daily Collection Report — NTC Sheet Format (non-bold sub-columns split cleanly on single OR!)
        var dailySheetBytes = new StatutoryReportDocument(BuildModel("NTC-COA-APP26-D", ReportConstants.FormatNtcSheet)).GeneratePdf();
        Encoding.ASCII.GetString(dailySheetBytes.Take(5).ToArray()).Should().Be("%PDF-");
        var dailySheetText = ExtractPdfText(dailySheetBytes);
        dailySheetText.Should().Contain("30.00"); // DST
        dailySheetText.Should().Contain("1,200.00"); // RSL (LF)
        dailySheetText.Should().Contain("600.00"); // Fines & Insp
        dailySheetText.Should().Contain("180.00"); // Permit PUR & Filing APP
        dailySheetText.Should().Contain("360.00"); // Const Permit CP
        dailySheetText.Should().Contain("2,400.00"); // SUF

        // 4. COA Appendix 26 Monthly Standard — non-bold cell values verify exact UACS columns
        var coaStdBytes = new StatutoryReportDocument(BuildModel("NTC-COA-APP26-M", ReportConstants.FormatStandard)).GeneratePdf();
        Encoding.ASCII.GetString(coaStdBytes.Take(5).ToArray()).Should().Be("%PDF-");
        var coaStdText = ExtractPdfText(coaStdBytes);
        coaStdText.Should().Contain("540.00"); // Permit (180 + 360)
        coaStdText.Should().Contain("1,200.00"); // License
        coaStdText.Should().Contain("2,400.00"); // SUF
        coaStdText.Should().Contain("780.00"); // Insp (600) + Filing (180)
        coaStdText.Should().Contain("600.00"); // Fines
        coaStdText.Should().Contain("30.00"); // DST
    }
}
