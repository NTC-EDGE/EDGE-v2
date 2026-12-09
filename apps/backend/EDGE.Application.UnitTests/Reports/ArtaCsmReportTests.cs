using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Xml.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.DTOs;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Reports.Queries.GenerateStatutoryReportExcel;
using EDGE.Application.Tenants.DTOs;
using FeedbackEntity = EDGE.Domain.Entities.Feedback;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using FluentAssertions;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace EDGE.Application.UnitTests.Reports;

public sealed class ArtaCsmReportTests
{
    public ArtaCsmReportTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    private static FeedbackEntity CreateCsmFeedback(
        string? serviceName,
        string? age,
        string sex,
        string clientType,
        int cc1,
        int cc2,
        int cc3,
        int sqd0,
        object sqd5,
        string message,
        string channel = "Online",
        bool isAnonymous = false)
    {
        string ageJson = age == null ? "null" : $"\"{age}\"";
        string sqd5Json = sqd5 is string s ? $"\"{s}\"" : sqd5.ToString()!;
        string json = $$"""
        {
          "clientType": "{{clientType}}",
          "sex": "{{sex}}",
          "age": {{ageJson}},
          "cc1": {{cc1}},
          "cc2": {{cc2}},
          "cc3": {{cc3}},
          "sqd0": {{sqd0}},
          "sqd1": 5,
          "sqd2": 4,
          "sqd3": 5,
          "sqd4": 4,
          "sqd5": {{sqd5Json}},
          "sqd6": 5,
          "sqd7": 5,
          "sqd8": 3,
          "channel": "{{channel}}"
        }
        """;

        return new FeedbackEntity
        {
            Id = Guid.NewGuid(),
            FeedbackContext = "PreRelease",
            ServiceName = serviceName,
            SenderName = isAnonymous ? string.Empty : "Juan Dela Cruz",
            SenderEmail = isAnonymous ? string.Empty : "juan@example.ph",
            Subject = "NTC CSM Pre-Release Feedback",
            Message = message,
            Rating = sqd0,
            SurveyRatingsJson = json,
            IsAnonymous = isAnonymous,
            CreatedAt = new DateTime(2026, 1, 15, 10, 0, 0, DateTimeKind.Utc)
        };
    }

    [Fact]
    public void Aggregate_ShouldClassifyAgeBoundariesSexAndCustomerTypesAccurately()
    {
        var items = new List<FeedbackEntity>
        {
            CreateCsmFeedback("Radio Operator Examination", "19", "Male", "Citizen", 1, 1, 1, 5, 5, "Fast exam slip!"),
            CreateCsmFeedback("Amateur Radio Station License", "20", "Female", "Citizen", 1, 1, 1, 5, "NA", "Client completed NTC / ARTA CSM Pre-Release Survey (Overall Satisfaction SQD0: 5/5)."),
            CreateCsmFeedback("Ship Station License", "34", "PreferNotToSay", "Business", 2, 2, 2, 4, 4, "Smooth maritime renewal."),
            CreateCsmFeedback("TVRO Registration Certificate (Commercial)", "35", "", "Business", 3, 1, 1, 5, 5, "Helpful staff."),
            CreateCsmFeedback("RSL Renewal Fixed and LMS", "64", "Male", "Government", 1, 1, 1, 5, 5, "Age 64 must be in 50-64 only."),
            CreateCsmFeedback("Handling of Requests/Complaints", "65", "Female", "Citizen", 4, 5, 4, 4, "NA", "Age 65 in 65 or higher."),
            CreateCsmFeedback("Order of Payment", null, "", "Citizen", 1, 1, 1, 5, 5, ""),
        };

        var result = ArtaCsmReportAggregator.Aggregate(items);

        result.TotalRespondents.Should().Be(7);
        result.StructuredSurveyCount.Should().Be(7);

        // Age brackets: <=19 (1), 20-34 (2), 35-49 (1), 50-64 (1), >=65 (1), Did not specify (1)
        result.AgeBreakdown.Select(r => r.Count).Should().Equal(1, 2, 1, 1, 1, 1);

        // Sex: Male (2), Female (2), Did not specify (3: PreferNotToSay + 2 empty)
        result.SexBreakdown.Select(r => r.Count).Should().Equal(2, 2, 3);

        // Customer Type: Citizen (4), Business (2), Government (1), Did not specify (0)
        result.CustomerTypeBreakdown.Select(r => r.Count).Should().Equal(4, 2, 1, 0);

        // Auto-generated boilerplate & blank comments must be excluded (leaving 5 real comments)
        result.Comments.Should().HaveCount(5);
        result.Comments.Should().NotContain(c => c.Comment.StartsWith("Client completed NTC / ARTA CSM"));
    }

    [Fact]
    public void Aggregate_ShouldApplyOfficialArtaSqdFormulaExcludingNaResponses()
    {
        // 1 respondent: SQD1=5, SQD2=4, SQD3=5, SQD4=4, SQD5=NA, SQD6=5, SQD7=5, SQD8=3
        // Across SQD1-8: 6 positive (SA+A), 1 neutral (3), 1 N/A -> Valid = 7 -> Overall = 6/7 = 85.71%
        var items = new List<FeedbackEntity>
        {
            CreateCsmFeedback("RSL Renewal Fixed and LMS", "30", "Male", "Citizen", 1, 1, 1, 5, "NA", "Good service")
        };

        var result = ArtaCsmReportAggregator.Aggregate(items);

        result.Sqd0.StronglyAgree.Should().Be(1);
        result.Sqd0.OverallPercent.Should().Be(100.0);

        var sqd5 = result.SqdDimensions.Single(d => d.Code == "SQD5");
        sqd5.NotApplicable.Should().Be(1);
        sqd5.TotalResponses.Should().Be(1);
        sqd5.ValidResponses.Should().Be(0);
        sqd5.OverallPercent.Should().BeNull(); // Renders as "N/A"

        var sqd8 = result.SqdDimensions.Single(d => d.Code == "SQD8");
        sqd8.Neither.Should().Be(1);
        sqd8.OverallPercent.Should().Be(0.0);

        result.SqdOverall.StronglyAgree.Should().Be(4);
        result.SqdOverall.Agree.Should().Be(2);
        result.SqdOverall.Neither.Should().Be(1);
        result.SqdOverall.NotApplicable.Should().Be(1);
        result.SqdOverall.TotalResponses.Should().Be(8);
        result.SqdOverall.ValidResponses.Should().Be(7);
        result.SqdOverall.OverallPercent.Should().Be(85.71);
    }

    [Fact]
    public void Aggregate_ShouldSupportScopeFilteringForCsmOnlyOnlineAndWalkIn()
    {
        var items = new List<FeedbackEntity>
        {
            CreateCsmFeedback("Radio Operator Examination", "25", "Male", "Citizen", 1, 1, 1, 5, 5, "Online survey", channel: "Online"),
            CreateCsmFeedback("Amateur Radio Station License", "40", "Female", "Citizen", 1, 1, 1, 4, 4, "Walk-in survey", channel: "WalkIn"),
            new FeedbackEntity
            {
                Id = Guid.NewGuid(),
                FeedbackContext = "General",
                ServiceName = "General Inquiry",
                Message = "General feedback without survey JSON",
                Rating = 4,
                SurveyRatingsJson = null,
                CreatedAt = new DateTime(2026, 1, 16, 10, 0, 0, DateTimeKind.Utc)
            }
        };

        ArtaCsmReportAggregator.Aggregate(items, scopeFilter: ArtaCsmReportAggregator.ScopeAll).TotalRespondents.Should().Be(3);
        ArtaCsmReportAggregator.Aggregate(items, scopeFilter: ArtaCsmReportAggregator.ScopeCsmOnly).TotalRespondents.Should().Be(2);
        ArtaCsmReportAggregator.Aggregate(items, scopeFilter: ArtaCsmReportAggregator.ScopeOnline).TotalRespondents.Should().Be(1);
        ArtaCsmReportAggregator.Aggregate(items, scopeFilter: ArtaCsmReportAggregator.ScopeWalkIn).TotalRespondents.Should().Be(1);
    }

    [Theory]
    [InlineData("Radio Operator Examination Admission Slip", "EXT_01")]
    [InlineData("Commercial Radio Operator Certificate (1RTG)", "EXT_02")]
    [InlineData("Amateur Radio Station License", "EXT_03")]
    [InlineData("Aeronautical Station License", "EXT_04")]
    [InlineData("Ship Station License", "EXT_05")]
    [InlineData("Public Coastal Station License (New)", "EXT_06")]
    [InlineData("Public Coastal Station License (Renewal)", "EXT_07")]
    [InlineData("Permit to Transport / Sell / Transfer", "EXT_14")]
    [InlineData("Dealer Permit MPDP / RCE", "EXT_15")]
    [InlineData("TVRO Registration Certificate (Non-Commercial)", "EXT_18")]
    [InlineData("Handling of Requests/Complaints", "EXT_22")]
    [InlineData("Order of Payment", "EXT_23")]
    [InlineData("Official Receipt", "EXT_24")]
    [InlineData("Completely Unrelated Custom Service", "OTHER_EXTERNAL")]
    public void CharterServiceMapper_ShouldResolveOfficialExternalServices(string serviceName, string expectedKey)
    {
        var mapped = NtcCharterServiceMapper.Resolve(serviceName);
        mapped.Key.Should().Be(expectedKey);
    }

    [Fact]
    public void PdfAndExcelGenerators_ShouldProduceValidArtaCsmOutputs()
    {
        var feedback = new List<FeedbackEntity>
        {
            CreateCsmFeedback("RSL Renewal Fixed and LMS", "28", "Male", "Business", 1, 1, 1, 5, 5, "Very fast release of license!")
        };
        var csmData = ArtaCsmReportAggregator.Aggregate(feedback);

        var docData = new StatutoryReportDocumentData
        {
            Code = ReportConstants.ArtaCsmExt.Code,
            Title = ReportConstants.ArtaCsmExt.Title,
            Agency = ReportConstants.ArtaCsmExt.Agency,
            Frequency = ReportConstants.ArtaCsmExt.Frequency,
            LegalBasis = ReportConstants.ArtaCsmExt.LegalBasis,
            TenantName = "NTC Region I",
            Period = "January 1-31, 2026",
            StartDate = "2026-01-01",
            EndDate = "2026-01-31",
            GeneratedBy = "Maria Rosanna San Pedro",
            GeneratedByTitle = "Chief Admin. Officer",
            Signatories = new ReportSignatoriesDto
            {
                MisOfficerName = "MARIA ROSANNA S. SAN PEDRO",
                MisOfficerTitle = "Chief Admin. Officer",
                ChiefEodName = "REYNALDO C. QUITALIG",
                ChiefEodTitle = "Engineer V",
                RegionalDirectorName = "ENGR. FERDINAND F. MORTERA, PECE",
                RegionalDirectorTitle = "Regional Director"
            },
            FeedbackCount = csmData.TotalRespondents,
            AverageCsat = 5.0,
            ArtaCsmData = csmData
        };

        // 1. Verify QuestPDF generation
        var pdfModel = new StatutoryReportModel
        {
            Code = docData.Code,
            Title = docData.Title,
            Agency = docData.Agency,
            Frequency = docData.Frequency,
            LegalBasis = docData.LegalBasis,
            TenantName = docData.TenantName,
            Period = docData.Period,
            StartDate = docData.StartDate,
            EndDate = docData.EndDate,
            GeneratedBy = docData.GeneratedBy,
            GeneratedByTitle = docData.GeneratedByTitle,
            Signatories = docData.Signatories,
            FeedbackCount = docData.FeedbackCount,
            AverageCsat = docData.AverageCsat,
            ArtaCsmData = docData.ArtaCsmData
        };
        byte[] pdfBytes = new StatutoryReportDocument(pdfModel).GeneratePdf();
        pdfBytes.Length.Should().BeGreaterThan(2000);
        // PDF header signature "%PDF-"
        pdfBytes[0].Should().Be((byte)'%');
        pdfBytes[1].Should().Be((byte)'P');
        pdfBytes[2].Should().Be((byte)'D');
        pdfBytes[3].Should().Be((byte)'F');

        // 2. Verify OOXML Excel (.xlsx) generation
        var excelGen = new ArtaCsmExcelGenerator();
        byte[] xlsxBytes = excelGen.GenerateExcel(docData);
        xlsxBytes.Length.Should().BeGreaterThan(1000);

        using var ms = new MemoryStream(xlsxBytes);
        using var zip = new ZipArchive(ms, ZipArchiveMode.Read);
        zip.GetEntry("[Content_Types].xml").Should().NotBeNull();
        zip.GetEntry("xl/workbook.xml").Should().NotBeNull();
        zip.GetEntry("xl/styles.xml").Should().NotBeNull();
        var sheetEntry = zip.GetEntry("xl/worksheets/sheet1.xml");
        sheetEntry.Should().NotBeNull();

        using var reader = new StreamReader(sheetEntry!.Open());
        string sheetXml = reader.ReadToEnd();
        sheetXml.Should().Contain("CLIENT SATISFACTION SURVEY");
        sheetXml.Should().Contain("NTC Region I");
        sheetXml.Should().Contain("Demographic Profile");
        sheetXml.Should().Contain("External Services Availed");
        sheetXml.Should().Contain("Citizen's Charter Answers");
        sheetXml.Should().Contain("Service Quality Dimensions");
        sheetXml.Should().Contain("Overall Score per Service");
        sheetXml.Should().Contain("Comments and Suggestions Received from Clients");
        sheetXml.Should().Contain("Very fast release of license!");
        sheetXml.Should().Contain("MARIA ROSANNA S. SAN PEDRO");
        sheetXml.Should().Contain("ENGR. FERDINAND F. MORTERA, PECE");
        sheetXml.Should().Contain("SUM(");

        // Ensure worksheet XML is strictly well-formed
        var parsedDoc = XDocument.Parse(sheetXml);
        parsedDoc.Root.Should().NotBeNull();
    }

    [Fact]
    public void ExcelQueryValidator_ShouldRejectUnsupportedCodeAndInvalidDateRange()
    {
        var validator = new GenerateStatutoryReportExcelQueryValidator();

        validator.Validate(new GenerateStatutoryReportExcelQuery("ARTA-CSM-EXT", null, "Jan 2026", new DateTime(2026, 1, 1), new DateTime(2026, 1, 31)))
            .IsValid.Should().BeTrue();

        validator.Validate(new GenerateStatutoryReportExcelQuery("NTC-MIS-OPS", null, "Jan 2026", new DateTime(2026, 1, 1), new DateTime(2026, 1, 31)))
            .IsValid.Should().BeFalse();

        validator.Validate(new GenerateStatutoryReportExcelQuery("ARTA-CSM-EXT", null, "Jan 2026", new DateTime(2026, 2, 1), new DateTime(2026, 1, 1)))
            .IsValid.Should().BeFalse();
    }
}
