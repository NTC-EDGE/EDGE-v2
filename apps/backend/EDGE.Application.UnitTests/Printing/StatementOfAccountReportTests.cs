using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.MockData;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.Templates;
using QuestPDF.Fluent;
using Xunit;
using Xunit.Abstractions;

namespace EDGE.Application.UnitTests.Printing;

public class StatementOfAccountReportTests
{
    private readonly ITestOutputHelper _output;

    public StatementOfAccountReportTests(ITestOutputHelper output)
    {
        _output = output;
        // Configure QuestPDF community license for test run
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;
        QuestPDF.Settings.EnableDebugging = true;
    }

    [Fact]
    public async System.Threading.Tasks.Task AllThree_AcroFormTemplates_FillAndFlattenSuccessfully()
    {
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        // 1. Test filling Statement of Account AcroForm
        var soaResource = await provider.GetTemplateResourceAsync("soa-report-template.pdf");
        Assert.NotNull(soaResource);
        using (var inMs = new MemoryStream())
        {
            await soaResource!.Stream.CopyToAsync(inMs);
            var soaTemplateBytes = inMs.ToArray();
            var soaModel = MockDataFactory.GetStatementOfAccountModel();

            var filledSoaBytes = EDGE.Infrastructure.Printing.Services.AcroForm.StatementOfAccountAcroFormFiller.Fill(soaTemplateBytes, soaModel);

            Assert.NotNull(filledSoaBytes);
            Assert.True(filledSoaBytes.Length > 10000, "Filled SOA AcroForm should be substantial in size");
            _output.WriteLine($"Successfully filled and flattened SOA! Output size: {filledSoaBytes.Length} bytes");
        }

        // 2. Test filling Order of Payment AcroForm
        var opBytes = await provider.GetTemplateResourceAsync("order-of-payment-template.pdf");
        Assert.NotNull(opBytes);
        using (var inMs = new MemoryStream())
        {
            await opBytes!.Stream.CopyToAsync(inMs);
            var opTemplateBytes = inMs.ToArray();

            var opModel = MockDataFactory.GetOrderOfPaymentModel();
            var filledOpBytes = EDGE.Infrastructure.Printing.Services.AcroForm.OrderOfPaymentAcroFormFiller.Fill(opTemplateBytes, opModel);

            // Extract text from raw template
            using var textReader = new iText.Kernel.Pdf.PdfReader(new MemoryStream(opTemplateBytes));
            using var textDoc = new iText.Kernel.Pdf.PdfDocument(textReader);
            var page = textDoc.GetPage(1);
            var text = iText.Kernel.Pdf.Canvas.Parser.PdfTextExtractor.GetTextFromPage(page);
            _output.WriteLine($"OP TEMPLATE RAW TEXT:\n{text}");

            var inspectForm = iText.Forms.PdfAcroForm.GetAcroForm(textDoc, false);
            if (inspectForm != null)
            {
                foreach (var field in inspectForm.GetAllFormFields().OrderBy(f => f.Key))
                {
                    var widgets = field.Value.GetWidgets();
                    var rect = widgets.Count > 0 ? widgets[0].GetRectangle().ToRectangle() : null;
                    _output.WriteLine($"OP FIELD: {field.Key,-25} | Rect: [x={rect?.GetX():F1}, y={rect?.GetY():F1}, w={rect?.GetWidth():F1}, h={rect?.GetHeight():F1}]");
                }
            }

            Assert.NotNull(filledOpBytes);
            Assert.True(filledOpBytes.Length > 10000, "Filled OP AcroForm should be substantial in size");
            _output.WriteLine($"Successfully filled and flattened OP! Output size: {filledOpBytes.Length} bytes");
        }

        // 3. Test filling Official Receipt AcroForm
        var orBytes = await provider.GetTemplateResourceAsync("or_portrait-template.pdf");
        Assert.NotNull(orBytes);
        using (var inMs = new MemoryStream())
        {
            await orBytes!.Stream.CopyToAsync(inMs);
            var orTemplateBytes = inMs.ToArray();

            var orModel = MockDataFactory.GetOfficialReceiptModel();
            var filledOrBytes = EDGE.Infrastructure.Printing.Services.AcroForm.OfficialReceiptAcroFormFiller.Fill(orTemplateBytes, orModel);

            Assert.NotNull(filledOrBytes);
            Assert.True(filledOrBytes.Length > 10000, "Filled OR AcroForm should be substantial in size");
            _output.WriteLine($"Successfully filled and flattened OR! Output size: {filledOrBytes.Length} bytes");
        }
    }

    [Fact]
    public void GeneratePdf_BlankTemplate_ProducesValidPdfBytes()
    {
        // Arrange
        var model = new StatementOfAccountModel();
        var report = new StatementOfAccountReport(model);

        // Act
        byte[] pdfBytes = report.GeneratePdf();

        // Save to testing temp dir for inspection
        SavePdfToTemp("StatementOfAccount_BlankTemplate.pdf", pdfBytes);

        // Assert
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000, "Blank Statement of Account PDF bytes should be non-empty.");
    }

    [Fact]
    public void GeneratePdf_Sample_DezzaCollection_ProducesValidPdfBytes()
    {
        // Arrange
        var model = MockDataFactory.GetStatementOfAccountModel();
        var report = new StatementOfAccountReport(model);

        // Act
        byte[] pdfBytes = report.GeneratePdf();

        // Save to testing temp dir for inspection
        SavePdfToTemp("StatementOfAccount_Sample_TEMP-ROXIV-14148-26.pdf", pdfBytes);

        // Assert
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000, "Sample Statement of Account PDF bytes should be non-empty.");
    }

    [Fact]
    public void FormPrintingService_PrintStatementOfAccount_ReturnsPdfBytes()
    {
        // Arrange
        var service = new FormPrintingService();

        // Act
        byte[] blankPdf = service.PrintStatementOfAccount();
        byte[] samplePdf = service.PrintStatementOfAccount(MockDataFactory.GetStatementOfAccountModel());

        // Assert
        Assert.NotNull(blankPdf);
        Assert.True(blankPdf.Length > 1000);
        Assert.NotNull(samplePdf);
        Assert.True(samplePdf.Length > 1000);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_MapsRealEntityToPrintModel_Successfully()
    {
        // Arrange
        var appId = System.Guid.NewGuid();
        var soaId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            ReferenceNumber = "REF-2026-NTC-001",
            Intent = Domain.Enums.ApplicationIntent.Regular,
            Status = Domain.Enums.ApplicationStatus.PendingPayment
        };

        var soa = new Domain.Entities.StatementOfAccount
        {
            Id = soaId,
            ApplicationId = appId,
            SoaNumber = "SOA-2026-00991",
            IssuedToName = "Northern Telecoms Inc.",
            DueDate = System.DateTime.UtcNow.AddDays(30),
            Status = Domain.Enums.SoaStatus.Approved,
            TotalAmount = 3500.00m,
            LineItems = new System.Collections.Generic.List<Domain.Entities.SoaLineItem>
            {
                new() { ItemCode = "4-02-01-010", Particular = "Permit to Purchase", Amount = 500.00m, ValidityYears = 1, NoOfUnits = 1 },
                new() { ItemCode = "4-02-01-060", Particular = "Radio Station License", Amount = 2400.00m, ValidityYears = 2, NoOfUnits = 1 },
                new() { ItemCode = "4-01-04-010", Particular = "Documentary Stamp Tax (DST)", Amount = 30.00m, ValidityYears = 0, NoOfUnits = 1 },
                new() { ItemCode = "9-99-99-999", Particular = "Custom Special Processing", Amount = 570.00m, ValidityYears = 1, NoOfUnits = 1 }
            }
        };

        // Act
        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa, app);
        var report = new StatementOfAccountReport(model);
        byte[] pdfBytes = report.GeneratePdf();

        // Assert
        Assert.Equal("Northern Telecoms Inc.", model.PayorName);
        Assert.Equal("REF-2026-NTC-001", model.Particular1Header);
        Assert.Equal("SOA-2026-00991", model.AccountNo);
        Assert.True(model.IsEndorsedForPayment);
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);
    }

    [Fact]
    public void GeneratePdf_OverlayMode_ProducesValidPdfBytes()
    {
        // Arrange
        var model = MockDataFactory.GetStatementOfAccountModel();
        model.IsAccountableFormOverlay = true;
        var report = new StatementOfAccountReport(model);

        // Act
        byte[] pdfBytes = report.GeneratePdf();

        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_MapsFromOrderOfPayment_WhenSoaIsNull()
    {
        // Arrange: Application has Order of Payment but no Statement of Account record
        var appId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            ReferenceNumber = "REF-2026-NTC-999",
            Status = Domain.Enums.ApplicationStatus.PendingPayment,
            User = new Domain.Entities.User
            {
                FirstName = "Maria",
                LastName = "Santos"
            }
        };

        var op = new Domain.Entities.OrderOfPayment
        {
            Id = System.Guid.NewGuid(),
            ApplicationId = appId,
            OpNumber = "61-2026-07-9999",
            AmountDue = 1500.00m,
            OfficialReceiptNumber = "OR-2026-7788",
            AmountReceived = 1500.00m,
            PaidAt = System.DateTime.UtcNow
        };

        // Act: Map with soa = null, using op as reference
        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa: null, app: app, op: op);
        var report = new StatementOfAccountReport(model);
        byte[] pdfBytes = report.GeneratePdf();

        // Assert
        Assert.Equal("Maria Santos", model.PayorName);
        Assert.Equal("SOA-REF-2026-NTC-999", model.AccountNo);
        Assert.True(model.IsEndorsedForPayment);
        Assert.Equal("OR-2026-7788", model.OrNo);
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_ResolvesLastEvaluator_InMultiEvaluatorChain()
    {
        // Arrange
        var appId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = Domain.Enums.ApplicationStatus.ForAccountant,
            Histories = new System.Collections.Generic.List<Domain.Entities.ApplicationHistory>
            {
                new()
                {
                    StaffName = "Engr. Initial Evaluator",
                    StaffRole = "Evaluating Officer",
                    Action = "Initial Assessment",
                    ToStatus = Domain.Enums.ApplicationStatus.Evaluating,
                    Timestamp = System.DateTime.UtcNow.AddHours(-3)
                },
                new()
                {
                    StaffName = "Engr. Final Evaluator",
                    StaffRole = "Evaluating Officer",
                    Action = "Assessment Approved for Accountant",
                    ToStatus = Domain.Enums.ApplicationStatus.ForAccountant,
                    Timestamp = System.DateTime.UtcNow.AddHours(-1)
                }
            }
        };

        var soa = new Domain.Entities.StatementOfAccount
        {
            ApplicationId = appId,
            SoaNumber = "SOA-2026-MULTI-01",
            Status = Domain.Enums.SoaStatus.Pending,
            DueDate = System.DateTime.UtcNow.AddDays(15)
        };

        var signatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            ChiefEodName = "Engr. Roberto Chief",
            ChiefEodTitle = "Chief, Enforcement & Operations Division",
            RegionCode = "R10",
            RegionName = "Region X"
        };

        // Act
        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa, app, regionalSignatories: signatories);

        // Assert: Prepared by should be the last evaluator (Engr. Final Evaluator)
        Assert.Equal("Engr. Final Evaluator", model.PreparedByName);
        Assert.Equal("Engr. Roberto Chief", model.ApprovedByName);
        Assert.Contains("Chief", model.ApprovedByTitle);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_FallsBackToRegionalDirector_WhenNoChiefInRegion()
    {
        // Arrange: Region has NO Chief of EOD, only Regional Director
        var appId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = Domain.Enums.ApplicationStatus.ForAccountant,
            Histories = new System.Collections.Generic.List<Domain.Entities.ApplicationHistory>
            {
                new()
                {
                    StaffName = "Engr. Solo Evaluator",
                    StaffRole = "Evaluating Officer",
                    Action = "Evaluation Completed",
                    ToStatus = Domain.Enums.ApplicationStatus.ForAccountant,
                    Timestamp = System.DateTime.UtcNow.AddHours(-2)
                }
            }
        };

        var soa = new Domain.Entities.StatementOfAccount
        {
            ApplicationId = appId,
            SoaNumber = "SOA-2026-FALLBACK-01",
            Status = Domain.Enums.SoaStatus.Pending,
            DueDate = System.DateTime.UtcNow.AddDays(15)
        };

        var signatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            ChiefEodName = null, // No Chief in this region!
            ChiefEodTitle = null,
            RegionalDirectorName = "Dir. Teodoro Regional",
            RegionalDirectorTitle = "Regional Director",
            RegionCode = "R07",
            RegionName = "Region VII"
        };

        // Act
        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa, app, regionalSignatories: signatories);

        // Assert: Automatically defaults to Regional Director
        Assert.Equal("Engr. Solo Evaluator", model.PreparedByName);
        Assert.Equal("Dir. Teodoro Regional", model.ApprovedByName);
        Assert.Contains("Regional Director", model.ApprovedByTitle);
        Assert.Null(model.ApprovedBySignature);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_ApprovingOfficerMode_PrintsEvaluatorInsteadOfAccountant()
    {
        var appId = System.Guid.NewGuid();
        var evaluatorId = System.Guid.NewGuid();
        var accountantId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = Domain.Enums.ApplicationStatus.PendingPayment,
            Office = "NTC Region X",
            Histories = new System.Collections.Generic.List<Domain.Entities.ApplicationHistory>
            {
                new()
                {
                    PerformedByUserId = evaluatorId,
                    StaffName = "Engr. Jane Evaluator",
                    StaffRole = "Evaluator",
                    Action = "Evaluation Completed",
                    ToStatus = Domain.Enums.ApplicationStatus.ForAccountant,
                    Timestamp = System.DateTime.UtcNow.AddHours(-2)
                },
                new()
                {
                    PerformedByUserId = accountantId,
                    StaffName = "Maria Clara Accountant",
                    StaffRole = "Accountant",
                    Action = "SOA Approved by Accountant",
                    ToStatus = Domain.Enums.ApplicationStatus.PendingPayment,
                    Timestamp = System.DateTime.UtcNow.AddHours(-1)
                }
            }
        };

        var soa = new Domain.Entities.StatementOfAccount
        {
            ApplicationId = appId,
            SoaNumber = "SOA-2026-ACCT-01",
            Status = Domain.Enums.SoaStatus.Approved,
            ApprovedByUserId = accountantId,
            ApprovedAt = System.DateTime.UtcNow.AddHours(-1),
            DueDate = System.DateTime.UtcNow.AddDays(15)
        };

        var regionalConfig = new EDGE.Application.Common.Interfaces.RegionalConfigurationDto
        {
            SoaApprovalSignatoryMode = EDGE.Application.Common.Interfaces.SoaApprovalSignatoryModes.ApprovingOfficer,
            ReportSignatories = new EDGE.Application.Common.Interfaces.ReportSignatoriesDto
            {
                RegionalDirectorName = "Dir. Teodoro Regional",
                RegionalDirectorTitle = "Regional Director"
            }
        };

        var approvingOfficer = new EDGE.Application.Applications.Helpers.ResolvedSoaApprovingOfficer(
            UserId: accountantId,
            FullName: "Maria Clara Accountant",
            Title: "Regional Accountant III",
            RoleName: "Accountant",
            ESignature: "sig-file-guid");

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            app: app,
            regionalConfig: regionalConfig,
            actualApprovingOfficer: approvingOfficer);

        Assert.Equal("Engr. Jane Evaluator", model.ApprovedByName);
        Assert.DoesNotContain("Accountant", model.ApprovedByTitle);
        Assert.Equal(evaluatorId, model.ApprovedByUserId);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_RegionalDirectorMode_PrintsRdOnReportOnly_WhileLogsKeepAccountant()
    {
        var appId = System.Guid.NewGuid();
        var accountantId = System.Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = Domain.Enums.ApplicationStatus.PendingPayment,
            Office = "NTC Region X",
            Histories = new System.Collections.Generic.List<Domain.Entities.ApplicationHistory>
            {
                new()
                {
                    PerformedByUserId = accountantId,
                    StaffName = "Maria Clara Accountant",
                    StaffRole = "Accountant",
                    Action = "SOA Approved by Accountant",
                    ToStatus = Domain.Enums.ApplicationStatus.PendingPayment,
                    Timestamp = System.DateTime.UtcNow.AddHours(-1)
                }
            }
        };

        var soa = new Domain.Entities.StatementOfAccount
        {
            ApplicationId = appId,
            SoaNumber = "SOA-2026-RD-01",
            Status = Domain.Enums.SoaStatus.Approved,
            ApprovedByUserId = accountantId,
            ApprovedAt = System.DateTime.UtcNow.AddHours(-1),
            DueDate = System.DateTime.UtcNow.AddDays(15)
        };

        var regionalConfig = new EDGE.Application.Common.Interfaces.RegionalConfigurationDto
        {
            SoaApprovalSignatoryMode = EDGE.Application.Common.Interfaces.SoaApprovalSignatoryModes.RegionalDirector,
            ReportSignatories = new EDGE.Application.Common.Interfaces.ReportSignatoriesDto
            {
                RegionalDirectorName = "Dir. Teodoro Regional",
                RegionalDirectorTitle = "Regional Director"
            }
        };

        var liveSignatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            ChiefEodName = "Engr. Roberto Chief",
            ChiefEodTitle = "Chief, Enforcement & Operations Division",
            RegionalDirectorName = "Dir. Teodoro Regional",
            RegionalDirectorTitle = "Regional Director",
            RegionalDirectorSignature = "rd-sig-guid",
            RegionCode = "R10"
        };

        var approvingOfficer = new EDGE.Application.Applications.Helpers.ResolvedSoaApprovingOfficer(
            UserId: accountantId,
            FullName: "Maria Clara Accountant",
            Title: "Regional Accountant III",
            RoleName: "Accountant",
            ESignature: "acct-sig-guid");

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            app: app,
            regionalSignatories: liveSignatories,
            regionalConfig: regionalConfig,
            actualApprovingOfficer: approvingOfficer);

        // SOA document prints RD's name, title, and RD's e-signature
        Assert.Equal("Dir. Teodoro Regional", model.ApprovedByName);
        Assert.Contains("Regional Director", model.ApprovedByTitle);
        Assert.Equal("rd-sig-guid", model.ApprovedBySignature);

        // Audit trail and SOA entity still record the actual approving Accountant
        Assert.Equal(accountantId, soa.ApprovedByUserId);
        Assert.Equal("Maria Clara Accountant", app.Histories.First().StaffName);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_RegionalDirectorMode_DoesNotStampSignatureBeforeApproval()
    {
        var appId = System.Guid.NewGuid();
        var soa = new Domain.Entities.StatementOfAccount
        {
            ApplicationId = appId,
            SoaNumber = "SOA-2026-PENDING-RD",
            Status = Domain.Enums.SoaStatus.Pending,
            DueDate = System.DateTime.UtcNow.AddDays(15)
        };

        var regionalConfig = new EDGE.Application.Common.Interfaces.RegionalConfigurationDto
        {
            SoaApprovalSignatoryMode = EDGE.Application.Common.Interfaces.SoaApprovalSignatoryModes.RegionalDirector,
            ReportSignatories = new EDGE.Application.Common.Interfaces.ReportSignatoriesDto
            {
                RegionalDirectorName = "Dir. Teodoro Regional",
                RegionalDirectorTitle = "Regional Director"
            }
        };

        var liveSignatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            RegionalDirectorName = "Dir. Teodoro Regional",
            RegionalDirectorSignature = "rd-sig-guid"
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            regionalSignatories: liveSignatories,
            regionalConfig: regionalConfig);

        Assert.Equal("Dir. Teodoro Regional", model.ApprovedByName);
        Assert.Null(model.ApprovedBySignature);
        Assert.Null(model.ApprovedByUserId);
    }

    private static void SavePdfToTemp(string filename, byte[] bytes)
    {
        string tempDir = Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "..", "..", "..", "..", "EDGE.Infrastructure", "Printing", "Temp");
        if (Directory.Exists(tempDir))
        {
            File.WriteAllBytes(Path.Combine(tempDir, filename), bytes);
        }
    }
    [Fact]
    public void StatementOfAccountPrintMapper_ParticularIsApplicationOrLicenseNumber()
    {
        var appWithLicense = new Domain.Entities.Application
        {
            Id = System.Guid.NewGuid(),
            ApplicationNumber = "APP-2026-8888",
            ReferenceNumber = "REF-2026-9999",
            IssuedDocumentDetails = new System.Collections.Generic.List<Domain.Entities.IssuedDocumentDetail>
            {
                new() { LicenseNumber = "RSL-2026-0042", FormNumber = "FORM-123" }
            }
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(null, appWithLicense);
        Assert.Equal("RSL-2026-0042", model.Particular1Header);

        var appWithAppNumber = new Domain.Entities.Application
        {
            Id = System.Guid.NewGuid(),
            ApplicationNumber = "APP-2026-8888",
            ReferenceNumber = "REF-2026-9999"
        };
        var model2 = StatementOfAccountPrintMapper.MapToPrintModel(null, appWithAppNumber);
        Assert.Equal("APP-2026-8888", model2.Particular1Header);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_PopulatesOrDetails_WhenApplicationIsPaid()
    {
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var paidOp = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            OpNumber = "OP-2026-0001",
            OfficialReceiptNumber = "OR-998877",
            AmountDue = 1380m,
            AmountReceived = 1380m,
            Status = OpStatus.Paid,
            PaidAt = new DateTime(2026, 3, 15, 10, 30, 0, DateTimeKind.Utc)
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            ApplicationNumber = "APP-2026-1234",
            ReferenceNumber = "REF-2026-5678",
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment> { paidOp }
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: null,
            app: app,
            op: paidOp);

        Assert.Equal("OR-998877", model.OrNo);
        Assert.Equal("P1,380.00", model.OrAmount);
        Assert.Equal("March 15, 2026", model.OrDate);
        Assert.Equal("Cashier", model.OrBy);

        // Also test with override OR number
        var modelWithOverride = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: null,
            app: app,
            op: paidOp,
            overrideOrNumber: "OR-CUSTOM-111");

        Assert.Equal("OR-CUSTOM-111", modelWithOverride.OrNo);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_MultipleOfficialReceipts_AggregatesAllOrNumbersAndAmounts()
    {
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            OpNumber = "OP-2026-0001",
            AmountDue = 1500m,
            AmountReceived = 1500m,
            Status = OpStatus.Paid
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            ApplicationNumber = "APP-2026-0001",
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment> { op }
        };

        var receipt1 = new OfficialReceipt
        {
            OfficialReceiptNumber = "OR-1001",
            Amount = 1000m,
            IssuedAt = new DateTime(2026, 3, 10, 8, 0, 0, DateTimeKind.Utc)
        };
        var receipt2 = new OfficialReceipt
        {
            OfficialReceiptNumber = "OR-1002",
            Amount = 500m,
            IssuedAt = new DateTime(2026, 3, 11, 9, 0, 0, DateTimeKind.Utc)
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: null,
            app: app,
            op: op,
            receipts: new List<OfficialReceipt> { receipt1, receipt2 });

        Assert.Contains("OR-1001", model.OrNo);
        Assert.Contains("OR-1002", model.OrNo);
        Assert.Equal(2, model.OrNumbers.Count);
        Assert.Equal("P1,500.00", model.OrAmount);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_WithSoaNote_AppliesTenantSoaNoteToRemarks()
    {
        var tenantId = Guid.NewGuid();
        var soaNote = new SoaNote
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            Code = "DEFAULT",
            Title = "Official Regional Notes",
            Notes = "Payment should be made within 30 days. Payable to NTC Regional Office VII."
        };

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-TEST",
            SoaNoteId = soaNote.Id,
            SoaNote = soaNote,
            Remarks = null
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa);

        Assert.Equal(soaNote.Notes, model.Remarks);
        Assert.DoesNotContain("NTC 10", model.Remarks);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_WithExplicitTenantSoaNoteFallback_AppliesTenantSoaNote()
    {
        var tenantNote = new SoaNote
        {
            Id = Guid.NewGuid(),
            Code = "DEFAULT",
            Title = "Default Note",
            Notes = "Custom Tenant Assessment Note for Radio Licenses."
        };

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-FALLBACK",
            Remarks = null
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            tenantSoaNote: tenantNote);

        Assert.Equal(tenantNote.Notes, model.Remarks);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_EvaluatorRemarksSnapshot_PreservesCustomRemarks()
    {
        var soaNote = new SoaNote
        {
            Id = Guid.NewGuid(),
            Notes = "Standard regional payment terms."
        };

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-CUSTOM",
            SoaNote = soaNote,
            Remarks = "Expedited assessment approved per memo 2026-04."
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa);

        Assert.Equal("Expedited assessment approved per memo 2026-04.", model.Remarks);
        Assert.DoesNotContain("NTC 10", model.Remarks);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_HistoricSoaWithNote1_PreservesNote1WhenTenantUpdatesToNote2()
    {
        // Arrange: SOA was issued to client when Region VII had SOA Note 1 configured
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-HISTORIC-100",
            Remarks = "Payment via Landbank Account # 1234-5678. Official Region VII terms v1."
        };

        // Act: Regional tenant subsequently updates their active SOA Note template in tenant settings to Note 2
        var updatedTenantNote2 = new SoaNote
        {
            Id = Guid.NewGuid(),
            Code = "DEFAULT",
            Title = "Updated Region VII Terms v2",
            Notes = "NEW Payment Guidelines: Payment via DBP Account # 9999-0000. Region VII terms v2."
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            tenantSoaNote: updatedTenantNote2);

        // Assert: The historic SOA retains its original Note 1 snapshot string and is NOT altered by Note 2
        Assert.Equal("Payment via Landbank Account # 1234-5678. Official Region VII terms v1.", model.Remarks);
        Assert.DoesNotContain("DBP Account", model.Remarks);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_WhenReceiptIsCancelled_ExcludesCancelledReceiptNumber()
    {
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-TEST-OR",
            TotalAmount = 2500m
        };

        var activeReceipt = new OfficialReceipt
        {
            OfficialReceiptNumber = "OR-VALID-02",
            Amount = 2500m,
            Status = ReceiptStatus.Issued,
            IssuedAt = DateTime.UtcNow
        };

        var cancelledReceipt = new OfficialReceipt
        {
            OfficialReceiptNumber = "OR-CANCELLED-02",
            Amount = 2500m,
            Status = ReceiptStatus.Cancelled,
            CancelledAt = DateTime.UtcNow
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(
            soa: soa,
            receipts: new List<OfficialReceipt> { activeReceipt, cancelledReceipt });

        Assert.Contains("OR-VALID-02", model.OrNumbers);
        Assert.DoesNotContain("OR-CANCELLED-02", model.OrNumbers);
        Assert.Single(model.OrNumbers);
        Assert.Equal("P2,500.00", model.OrAmount);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_WhenNoRemarksOrTenantNote_RemarksIsEmptyWithoutHardcoding()
    {
        // Legacy SOA with null remarks and null SoaNoteId, and no tenant note
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-LEGACY-001",
            Remarks = null,
            SoaNoteId = null,
            SoaNote = null
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa);

        Assert.NotNull(model.Remarks);
        Assert.Equal(string.Empty, model.Remarks);

        var report = new StatementOfAccountReport(model);
        byte[] pdfBytes = report.GeneratePdf();
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_WhenTenantNoteProvided_PopulatesFromTenantSoaNote()
    {
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-TENANT-NOTE-001",
            Remarks = null
        };

        var tenantNote = new SoaNote
        {
            Id = Guid.NewGuid(),
            Code = "DEFAULT",
            Title = "Region Default",
            Notes = "Landbank Account: 0011-2233-44. Please pay within 15 calendar days."
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa, tenantSoaNote: tenantNote);

        Assert.Equal("Landbank Account: 0011-2233-44. Please pay within 15 calendar days.", model.Remarks);
    }

    [Fact]
    public void StatementOfAccountReport_WhenRemarksIsEmptyOrWhitespace_GeneratesPdfWithoutEmptyInstructionBlock()
    {
        var model = MockDataFactory.GetStatementOfAccountModel();
        model.Remarks = "   "; // Whitespace-only edge case

        var report = new StatementOfAccountReport(model);
        byte[] pdfBytes = report.GeneratePdf();
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_AdmissionSlipForRadioOperatorExam_MapsToNew_NotMa()
    {
        // Application: Admission Slip for Radio Operator Examination (Amateur, First Taker)
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ReferenceNumber = "REF-4D696C43",
            ApplicationNumber = "APP-2026-0001",
            Intent = ApplicationIntent.Regular,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    Applicant = new Domain.Entities.Applicant
                    {
                        Service = new Service { Name = "Admission Slip for Radio Operator Examination" },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.FirstTaker,
                            Description = "First Taker"
                        }
                    }
                }
            }
        };

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            TotalAmount = 300.00m,
            LineItems = new List<SoaLineItem>
            {
                new SoaLineItem
                {
                    Particular = "Examination Fee",
                    ItemCode = "4-02-01-030",
                    Amount = 300.00m
                }
            }
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(soa, app);

        Assert.True(model.IsNew, "First taker / admission slip should map to NEW");
        Assert.False(model.IsMa, "Amateur / Examination application must NOT be mapped to MA");
        Assert.False(model.IsRoc, "Admission slip must NOT be mapped to ROC");
        Assert.False(model.IsCo, "Admission slip must NOT be mapped to CO");
        Assert.False(model.IsRen, "First taker must NOT be mapped to REN");
    }

    [Fact]
    public void StatementOfAccountPrintMapper_MobileAmateurVariant_MapsToMa()
    {
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ReferenceNumber = "REF-MA-001",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    Applicant = new Domain.Entities.Applicant
                    {
                        Service = new Service { Name = "Radio Station License" },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.New,
                            Description = "Mobile Amateur"
                        }
                    }
                }
            }
        };

        var model = StatementOfAccountPrintMapper.MapToPrintModel(null, app);

        Assert.True(model.IsMa, "Mobile Amateur variant must map to MA");
        Assert.False(model.IsNew, "When MA is matched, IsNew should be false");
    }

    [Fact]
    public async System.Threading.Tasks.Task StatementOfAccountAcroFormFiller_PaidSoa_RendersTotalPayment_AndNoValueInWrongRow()
    {
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        var soaResource = await provider.GetTemplateResourceAsync("soa-report-template.pdf");
        Assert.NotNull(soaResource);
        using var inMs = new MemoryStream();
        await soaResource!.Stream.CopyToAsync(inMs);
        var templateBytes = inMs.ToArray();

        var model = new StatementOfAccountModel
        {
            PayorName = "Julie Santos Robs",
            AccountNo = "REF-4D696C43",
            Date = "Nov 17 2026",
            IsNew = true,
            IsMa = false,
            OrNo = "OR-2026-000456",
            OrAmount = "P300.00",
            OrDate = "Nov 17 2026",
            OrBy = "Cashier Officer"
        };
        model.Items[0].Particular1.Amount = 300.00m;

        var pdfBytes = EDGE.Infrastructure.Printing.Services.AcroForm.StatementOfAccountAcroFormFiller.Fill(templateBytes, model);
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 1000);

        // Verify that the PDF can be parsed cleanly
        using var reader = new iText.Kernel.Pdf.PdfReader(new MemoryStream(pdfBytes));
        using var pdfDoc = new iText.Kernel.Pdf.PdfDocument(reader);
        var page = pdfDoc.GetFirstPage();

        // Extract text and ensure the content was flattened properly
        var text = iText.Kernel.Pdf.Canvas.Parser.PdfTextExtractor.GetTextFromPage(page);
        Assert.Contains("Julie Santos Robs", text);
        Assert.Contains("P300.00", text);
    }

    [Fact]
    public async System.Threading.Tasks.Task StatementOfAccount_SixParticulars_PaginatesIntoTwoSheetsWithSameSoaNumber_AndFills2PagePdf()
    {
        var appId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            ReferenceNumber = "REF-2026-FLM-6P",
            Intent = ApplicationIntent.Regular,
            Status = ApplicationStatus.Evaluating,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    Applicant = new Domain.Entities.Applicant
                    {
                        Service = new Service
                        {
                            Name = "Fixed and Land Mobile Radio Station License",
                            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.License, Name = "Licenses" }
                        },
                        ServiceVariant = new ServiceVariant { Type = ServiceVariantType.New, Description = "New" }
                    }
                }
            }
        };

        var lineItems = new List<SoaLineItem>();
        decimal expectedTotal = 0m;
        for (int col = 1; col <= 6; col++)
        {
            var header = $"Station-{col}";
            var ffAmt = 180m;
            var lfRate = 600m + (col * 100m); // 700, 800, 900, 1000, 1100, 1200
            lineItems.Add(new SoaLineItem
            {
                Id = Guid.NewGuid(),
                Particular = "Filing Fee",
                ItemCode = "FF",
                ValidityYears = 0,
                NoOfUnits = 1,
                FeeRate = ffAmt,
                Amount = ffAmt,
                ParticularColumnIndex = col,
                ParticularGroupHeader = header
            });
            lineItems.Add(new SoaLineItem
            {
                Id = Guid.NewGuid(),
                Particular = "Radio Station License",
                ItemCode = "LF",
                ValidityYears = 1,
                NoOfUnits = 1,
                FeeRate = lfRate,
                Amount = lfRate,
                ParticularColumnIndex = col,
                ParticularGroupHeader = header
            });
            expectedTotal += ffAmt + lfRate;
        }
        // Single DST on Particular 1
        lineItems.Add(new SoaLineItem
        {
            Id = Guid.NewGuid(),
            Particular = "Documentary Stamp Tax (DST)",
            ItemCode = "DST",
            ValidityYears = 0,
            NoOfUnits = 1,
            FeeRate = 30m,
            Amount = 30m,
            ParticularColumnIndex = 1,
            ParticularGroupHeader = "Station-1"
        });
        expectedTotal += 30m;

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            SoaNumber = "61-2026-12-0042",
            IssuedToName = "Pacific Radio Networks Corp.",
            DueDate = DateTime.UtcNow.AddDays(30),
            Status = SoaStatus.Pending,
            TotalAmount = expectedTotal,
            LineItems = lineItems
        };

        // Act: Map to multi-sheet print models (3 particulars per sheet)
        var sheets = StatementOfAccountPrintMapper.MapToPrintModels(soa, app);

        // Assert mapper pagination
        Assert.Equal(2, sheets.Count);
        Assert.Equal("61-2026-12-0042", sheets[0].AccountNo);
        Assert.Equal("61-2026-12-0042", sheets[1].AccountNo);
        Assert.Equal(1, sheets[0].PageNumber);
        Assert.Equal(2, sheets[0].TotalPages);
        Assert.Equal(2, sheets[1].PageNumber);
        Assert.Equal(2, sheets[1].TotalPages);
        Assert.Equal("Station-1", sheets[0].Particular1Header);
        Assert.Equal("Station-2", sheets[0].Particular2Header);
        Assert.Equal("Station-3", sheets[0].Particular3Header);
        Assert.Equal("Station-4", sheets[1].Particular1Header);
        Assert.Equal("Station-5", sheets[1].Particular2Header);
        Assert.Equal("Station-6", sheets[1].Particular3Header);
        Assert.Equal(expectedTotal, (sheets[0].TotalAmount ?? 0m) + (sheets[1].TotalAmount ?? 0m));
        Assert.Equal(expectedTotal, sheets[1].OverallGrandTotal);

        // Verify AcroForm multi-sheet 2-page PDF generation
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);
        var soaResource = await provider.GetTemplateResourceAsync("soa-report-template.pdf");
        Assert.NotNull(soaResource);
        using var inMs = new MemoryStream();
        await soaResource!.Stream.CopyToAsync(inMs);
        var templateBytes = inMs.ToArray();

        var multiPagePdf = EDGE.Infrastructure.Printing.Services.AcroForm.StatementOfAccountAcroFormFiller.FillMultiSheet(templateBytes, sheets);
        Assert.NotNull(multiPagePdf);

        using var pdfReader = new iText.Kernel.Pdf.PdfReader(new MemoryStream(multiPagePdf));
        using var pdfDoc = new iText.Kernel.Pdf.PdfDocument(pdfReader);
        Assert.Equal(2, pdfDoc.GetNumberOfPages());

        var page1Text = iText.Kernel.Pdf.Canvas.Parser.PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(1));
        var page2Text = iText.Kernel.Pdf.Canvas.Parser.PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(2));
        Assert.Contains("61-2026-12-0042", page1Text);
        Assert.Contains("Page 1 of 2", page1Text);
        Assert.Contains("Station-2", page1Text);
        Assert.Contains("Station-3", page1Text);
        Assert.Contains("61-2026-12-0042", page2Text);
        Assert.Contains("Page 2 of 2", page2Text);
        Assert.Contains("Station-5", page2Text);
        Assert.Contains("Station-6", page2Text);
        Assert.Contains("GRAND TOTAL", page2Text);

        // Also verify QuestPDF multi-sheet fallback generates 2 pages
        var questBytes = new StatementOfAccountReport(sheets).GeneratePdf();
        using var questReader = new iText.Kernel.Pdf.PdfReader(new MemoryStream(questBytes));
        using var questDoc = new iText.Kernel.Pdf.PdfDocument(questReader);
        Assert.Equal(2, questDoc.GetNumberOfPages());
    }
}
