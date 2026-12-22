using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using QuestPDF.Fluent;
using Xunit;

namespace EDGE.Application.UnitTests.Printing;

public class SignatoryOfficialDesignationTests
{
    public SignatoryOfficialDesignationTests()
    {
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;
    }

    private static string ExtractAllNormalizedText(byte[] pdfBytes)
    {
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        var full = string.Empty;
        for (int i = 1; i <= pdfDoc.GetNumberOfPages(); i++)
        {
            full += " " + PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(i));
        }
        return Regex.Replace(full, @"\s+", " ").Trim();
    }

    [Fact]
    public void OfficialReceipt_ReflectsConfiguredOfficialDesignation_AcrossMapperQuestPdfAndTemplates()
    {
        var receipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            OfficialReceiptNumber = "OR-2026-551100",
            PayorName = "ACME TELECOM CORP.",
            Amount = 1250m,
            PaymentMethod = PaymentMethod.Cash,
            IssuedAt = new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc),
            IssuedByUser = new User { FirstName = "Elena", LastName = "Bautista" },
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "LF", Description = "Radio Station License Fee", Amount = 1250m }
            }
        };

        var configured = new ReportSignatoriesDto
        {
            CollectingOfficerName = "Elena Bautista",
            CollectingOfficerTitle = "Special Collecting Officer II"
        };

        var portraitModel = OfficialReceiptPrintMapper.MapToPrintModel(
            receipt: receipt,
            template: "portrait",
            configuredSignatories: configured);

        Assert.Equal("Elena Bautista", portraitModel.CollectingOfficer);
        Assert.Equal("Special Collecting Officer II", portraitModel.CollectingOfficerTitle);

        // 1. QuestPDF Portrait & Landscape fallback reports render configured designation
        var questPortraitText = ExtractAllNormalizedText(new OfficialReceiptReport(portraitModel).GeneratePdf());
        Assert.Contains("Elena Bautista", questPortraitText);
        Assert.Contains("Special Collecting Officer II", questPortraitText);

        var landscapeModel = OfficialReceiptPrintMapper.MapToPrintModel(
            receipt: receipt,
            template: "landscape",
            configuredSignatories: configured);
        var questLandscapeText = ExtractAllNormalizedText(new OfficialReceiptReport(landscapeModel).GeneratePdf());
        Assert.Contains("Special Collecting Officer II", questLandscapeText);

        // 2. Official PDF templates (Portrait AcroForm & Landscape Overlay) render configured designation
        var printingService = new FormPrintingService();
        var templatePortraitText = ExtractAllNormalizedText(printingService.PrintOfficialReceipt(portraitModel));
        Assert.Contains("Elena Bautista", templatePortraitText);
        Assert.Contains("Special Collecting Officer II", templatePortraitText);

        var templateLandscapeText = ExtractAllNormalizedText(printingService.PrintOfficialReceipt(landscapeModel));
        Assert.Contains("Elena Bautista", templateLandscapeText);
        Assert.Contains("Special Collecting Officer II", templateLandscapeText);
    }

    [Fact]
    public void OrderOfPayment_ReflectsConfiguredAccountantDesignation_OnPdfTemplate()
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ReferenceNumber = "REF-OP-DESIG-01",
            Office = "Regional Office VII"
        };
        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            OpNumber = "OP-2026-8801",
            AmountDue = 600m,
            Status = OpStatus.Billed
        };

        var configured = new ReportSignatoriesDto
        {
            RegionalAccountantName = "CPA ANA MARIE GARCIA",
            RegionalAccountantTitle = "Chief, Finance & Administrative Division"
        };

        var model = OrderOfPaymentPrintMapper.MapToPrintModel(
            op: op,
            app: app,
            configuredSignatories: configured);

        Assert.Equal("CPA ANA MARIE GARCIA", model.CollectingOfficer);
        Assert.Equal("Chief, Finance & Administrative Division", model.CollectingOfficerPosition);

        var printingService = new FormPrintingService();
        var pdfText = ExtractAllNormalizedText(printingService.PrintOrderOfPayment(model));
        Assert.Contains("CPA ANA MARIE GARCIA", pdfText);
        Assert.Contains("Chief, Finance & Administrative Division", pdfText);
    }

    [Fact]
    public void IssuedDocument_PairsActualSignatoryDesignation_AndStampsBelowNameOnPdfTemplates()
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-LIC-DESIG-01",
            ReferenceNumber = "REF-LIC-DESIG-01",
            Office = "Regional Office VII",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Service = new Service
                        {
                            Code = "NTC_FLM_LICENSES",
                            Name = "Radio Station License",
                            ServiceCategory = new ServiceCategory { Name = "Licenses" }
                        },
                        ServiceVariant = new ServiceVariant { Description = "New" },
                        ApplicantDetail = new ApplicantDetail { FirstName = "Juan", LastName = "Dela Cruz", Address = "Cebu City" }
                    }
                }
            }
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "LIC-2026-7711",
            LicenseNumber = "LIC-2026-7711",
            IssueDate = new DateTime(2026, 12, 20),
            ExpiryDate = new DateTime(2029, 12, 20)
        };

        // Case 1: Configured Regional Director with custom Official Title / Designation
        var configuredRd = new ReportSignatoriesDto
        {
            RegionalDirectorName = "ENGR. CARLOS M. REYES",
            RegionalDirectorTitle = "OIC - Regional Director"
        };
        var liveSignatories = new RegionalSignatoriesDto
        {
            RegionalDirectorName = "Old Live Director",
            RegionalDirectorTitle = "Regional Director"
        };

        var rdModel = IssuedDocumentPrintMapper.MapToPrintModel(doc, app, liveSignatories, configuredRd);
        Assert.Equal("ENGR. CARLOS M. REYES", rdModel.SignatoryName);
        Assert.Equal("OIC - Regional Director", rdModel.SignatoryTitle);

        var printingService = new FormPrintingService();
        var licensePdfText = ExtractAllNormalizedText(printingService.PrintIssuedDocument(rdModel));
        Assert.Contains("ENGR. CARLOS M. REYES", licensePdfText);
        Assert.Contains("OIC - Regional Director", licensePdfText);

        // Case 2: Fallback to Chief of EOD uses ChiefEodTitle (never mismatched RegionalDirectorTitle)
        var chiefOnlySignatories = new RegionalSignatoriesDto
        {
            RegionalDirectorName = null,
            RegionalDirectorTitle = "Regional Director",
            ChiefEodName = "ENGR. MARIA L. SANTOS",
            ChiefEodTitle = "Officer-in-Charge, EOD"
        };
        var chiefModel = IssuedDocumentPrintMapper.MapToPrintModel(doc, app, chiefOnlySignatories, configuredSignatories: null);
        Assert.Equal("ENGR. MARIA L. SANTOS", chiefModel.SignatoryName);
        Assert.Equal("Officer-in-Charge, EOD", chiefModel.SignatoryTitle);
    }

    [Fact]
    public void StatementOfAccount_UsesConfiguredDesignationForMatchedApprover_AndActualEvaluatorDesignation()
    {
        var approverId = Guid.NewGuid();
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-DESIG-01",
            Status = SoaStatus.Approved,
            ApprovedByUserId = approverId,
            ApprovedAt = DateTime.UtcNow
        };
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Office = "NTC Region VII",
            Histories = new List<ApplicationHistory>
            {
                new()
                {
                    StaffName = "Engr. Marco Villanueva",
                    StaffRole = "Evaluator",
                    Action = "Evaluation Completed",
                    ToStatus = ApplicationStatus.ForAccountant,
                    Timestamp = DateTime.UtcNow.AddHours(-2)
                }
            }
        };

        var regionalConfig = new RegionalConfigurationDto
        {
            SoaApprovalSignatoryMode = SoaApprovalSignatoryModes.ApprovingOfficer,
            ReportSignatories = new ReportSignatoriesDto
            {
                ChiefEodName = "ENGR. ROBERTO D. CRUZ",
                ChiefEodTitle = "Chief, Enforcement & Operations Division (Designate)"
            }
        };

        var actualApprover = new ResolvedSoaApprovingOfficer(
            UserId: approverId,
            FullName: "ENGR. ROBERTO D. CRUZ",
            Title: "Engineer IV",
            RoleName: "Chief of EOD",
            ESignature: null);

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            app: app,
            regionalConfig: regionalConfig,
            actualApprovingOfficer: actualApprover,
            actualEvaluatorTitle: "Engineer II - Licensing");

        Assert.Equal("Engr. Marco Villanueva", model.PreparedByName);
        Assert.Equal("Engineer II - Licensing", model.PreparedByTitle);
        Assert.Equal("ENGR. ROBERTO D. CRUZ", model.ApprovedByName);
        Assert.Equal("Chief, Enforcement & Operations Division (Designate)", model.ApprovedByTitle);
    }

    [Fact]
    public void StatutoryDailyCollectionReport_RendersActualOfficialDesignation_WithoutPlaceholderSuffix()
    {
        var reportModel = new StatutoryReportModel
        {
            Code = "NTC-COA-APP26-D",
            Title = "Daily Collection Report",
            Period = "December 20, 2026",
            TenantName = "NTC Region VII",
            GeneratedAt = new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc),
            Signatories = new ReportSignatoriesDto
            {
                CollectingOfficerName = "MARIA TERESA REYES",
                CollectingOfficerTitle = "Cashier III / Special Collecting Officer"
            }
        };

        var pdfBytes = new StatutoryReportDocument(reportModel).GeneratePdf();
        var text = ExtractAllNormalizedText(pdfBytes);

        Assert.Contains("MARIA TERESA REYES", text);
        Assert.Contains("Cashier III / Special Collecting Officer", text);
        Assert.DoesNotContain("(Official Designation)", text);
    }

    [Fact]
    public void AdmissionSlip_CombinesSignatoryTitleWithRegionDirectlyUnderDirector_WithoutOverlappingOrPushButtonIcons()
    {
        var model = new IssuedDocumentModel
        {
            DocumentType = "Admission Slip",
            TemplateName = "Service-1-Admission-Slip.pdf",
            ServiceName = "Admission Slip for Radio Operator Examination",
            LicenseeName = "Jerome Velasquez",
            RegionalOffice = "NTC Central Office",
            SignatoryName = "RD. Mike Cruz",
            SignatoryTitle = "Regional Director",
            EvaluatorName = "CEOD Kyle Moirato",
            ExamVenue = "UTP Gymnasium",
            ExamDate = "12/12/2026",
            ExamTime = "8:00 AM",
            ExamElements = "Class D - Element 2",
            AmountPaid = 50m,
            IssueDate = new DateTime(2026, 12, 22)
        };

        var printingService = new FormPrintingService();
        var pdfBytes = printingService.PrintIssuedDocument(model);
        var text = ExtractAllNormalizedText(pdfBytes);

        Assert.Contains("RD. Mike Cruz", text);
        Assert.Contains("Regional Director, NTC Central Office", text);

        // Ensure no unflattened push-button placeholder widgets remain in the output PDF
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        var acroForm = iText.Forms.PdfAcroForm.GetAcroForm(pdfDoc, false);
        Assert.True(acroForm == null || acroForm.GetAllFormFields().Count == 0);
    }

    [Fact]
    public void IssuedDocument_MapsConfiguredCommissionerSignatory_AndRendersAcrossAllCommissionerTemplates()
    {
        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            DocumentType = "License",
            FormNumber = "LIC-2026-COMM-01",
            LicenseNumber = "LIC-2026-COMM-01",
            IssueDate = new DateTime(2026, 12, 22),
            ExpiryDate = new DateTime(2029, 12, 22)
        };

        var configured = new ReportSignatoriesDto
        {
            CommissionerName = "ELLA BLANCA B. LOPEZ",
            CommissionerTitle = "Commissioner",
            RegionalDirectorName = "ENGR. CARLOS M. REYES",
            RegionalDirectorTitle = "Regional Director"
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app: null, regionalSignatories: null, configuredSignatories: configured);
        Assert.Equal("ELLA BLANCA B. LOPEZ", mapped.CommissionerName);
        Assert.Equal("Commissioner", mapped.CommissionerTitle);

        var asm = typeof(FormPrintingService).Assembly;
        var resourcePrefix = "EDGE.Infrastructure.Printing.Templates.";
        var serviceTemplates = System.Linq.Enumerable.Where(
            asm.GetManifestResourceNames(),
            r => r.StartsWith(resourcePrefix + "Service-", StringComparison.OrdinalIgnoreCase) &&
                 r.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            .OrderBy(r => r, StringComparer.OrdinalIgnoreCase)
            .ToList();

        Assert.NotEmpty(serviceTemplates);

        var commissionerTemplatesChecked = 0;
        var missingCommissionerInOutput = new List<string>();
        var leftoverPlaceholderWhenBlank = new List<string>();

        foreach (var resourceName in serviceTemplates)
        {
            using var stream = asm.GetManifestResourceStream(resourceName);
            if (stream == null) continue;
            using var ms = new MemoryStream();
            stream.CopyTo(ms);
            var templateBytes = ms.ToArray();
            var fileName = resourceName[resourcePrefix.Length..];

            bool hasCommissionerField;
            bool hasStandaloneCommissionerCaption = false;
            using (var probeMs = new MemoryStream(templateBytes))
            using (var probeReader = new PdfReader(probeMs))
            using (var probeDoc = new PdfDocument(probeReader))
            {
                var probeForm = iText.Forms.PdfAcroForm.GetAcroForm(probeDoc, false);
                var allFieldKeys = probeForm?.GetAllFormFields()?.Keys.ToList() ?? new List<string>();
                hasCommissionerField = allFieldKeys.Any(k =>
                    k.Contains("commissioner", StringComparison.OrdinalIgnoreCase) ||
                    k.Contains("commisioner", StringComparison.OrdinalIgnoreCase));

                for (int p = 1; p <= probeDoc.GetNumberOfPages(); p++)
                {
                    var pageText = PdfTextExtractor.GetTextFromPage(probeDoc.GetPage(p)) ?? string.Empty;
                    foreach (var rawLine in pageText.Split('\n'))
                    {
                        var trimmedLine = Regex.Replace(rawLine.Trim(), @"\s+", " ");
                        if (string.Equals(trimmedLine, "Commissioner", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(trimmedLine, "NTC Commissioner", StringComparison.OrdinalIgnoreCase))
                        {
                            hasStandaloneCommissionerCaption = true;
                            break;
                        }
                    }
                    if (hasStandaloneCommissionerCaption) break;
                }
            }

            if (!hasCommissionerField && !hasStandaloneCommissionerCaption)
            {
                continue;
            }

            commissionerTemplatesChecked++;

            var filledWithComm = EDGE.Infrastructure.Printing.Services.AcroForm.IssuedDocumentAcroFormFiller.Fill(
                templateBytes,
                new IssuedDocumentModel
                {
                    TemplateName = fileName,
                    LicenseeName = "Juan Dela Cruz",
                    RegionalOffice = "NTC Central Office",
                    SignatoryName = "ENGR. CARLOS M. REYES",
                    SignatoryTitle = "Regional Director",
                    CommissionerName = "ELLA BLANCA B. LOPEZ",
                    CommissionerTitle = "Acting Commissioner",
                    IssueDate = new DateTime(2026, 12, 22)
                });
            var textWithComm = ExtractAllNormalizedText(filledWithComm);
            if (!textWithComm.Contains("ELLA BLANCA B. LOPEZ", StringComparison.Ordinal))
            {
                missingCommissionerInOutput.Add($"{fileName} (hasField={hasCommissionerField}, hasStandaloneCaption={hasStandaloneCommissionerCaption})");
            }
            if (!textWithComm.Contains("Acting Commissioner", StringComparison.Ordinal))
            {
                missingCommissionerInOutput.Add($"{fileName} (missing custom CommissionerTitle)");
            }

            var filledBlankComm = EDGE.Infrastructure.Printing.Services.AcroForm.IssuedDocumentAcroFormFiller.Fill(
                templateBytes,
                new IssuedDocumentModel
                {
                    TemplateName = fileName,
                    LicenseeName = "Juan Dela Cruz",
                    RegionalOffice = "NTC Central Office",
                    SignatoryName = "ENGR. CARLOS M. REYES",
                    SignatoryTitle = "Regional Director",
                    CommissionerName = null,
                    CommissionerTitle = "Commissioner",
                    IssueDate = new DateTime(2026, 12, 22)
                });
            var textBlankComm = ExtractAllNormalizedText(filledBlankComm);
            // Verify we didn't inject a duplicate "COMMISSIONER" placeholder beyond any static template wording
            var rawTemplateText = ExtractAllNormalizedText(templateBytes);
            var rawCommCount = Regex.Matches(rawTemplateText, @"\bCOMMISSIONER\b").Count;
            var blankCommCount = Regex.Matches(textBlankComm, @"\bCOMMISSIONER\b").Count;
            if (blankCommCount > rawCommCount)
            {
                leftoverPlaceholderWhenBlank.Add($"{fileName} (template={rawCommCount}, blankOut={blankCommCount})");
            }
        }

        Assert.True(commissionerTemplatesChecked >= 10, $"Expected Commissioner signatory blocks across issued templates, found {commissionerTemplatesChecked}.");
        Assert.True(
            missingCommissionerInOutput.Count == 0,
            "Templates with Commissioner missing configured CommissionerName:\n" + string.Join("\n", missingCommissionerInOutput));
        Assert.True(
            leftoverPlaceholderWhenBlank.Count == 0,
            "Templates printing literal COMMISSIONER when blank:\n" + string.Join("\n", leftoverPlaceholderWhenBlank));
    }
}
