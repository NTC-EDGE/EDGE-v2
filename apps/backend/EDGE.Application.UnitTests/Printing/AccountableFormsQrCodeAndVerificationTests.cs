using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Verification.Queries.VerifyDocumentByCode;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.AcroForm;
using FluentAssertions;
using iText.Kernel.Pdf;
using Microsoft.EntityFrameworkCore;
using Moq;
using QuestPDF.Fluent;

namespace EDGE.Application.UnitTests.Printing;

public sealed class AccountableFormsQrCodeAndVerificationTests
{
    [Fact]
    public void All80ServiceIssuedDocumentTemplates_StampScannableQrCode_IncludingService19()
    {
        var infraAsm = typeof(FormPrintingService).Assembly;
        var serviceTemplates = infraAsm.GetManifestResourceNames()
            .Where(name =>
                name.Contains(".Printing.Templates.Service-", StringComparison.OrdinalIgnoreCase) &&
                name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            .OrderBy(n => n)
            .ToList();

        serviceTemplates.Count.Should().BeGreaterThanOrEqualTo(79);
        serviceTemplates.Should().Contain(n => n.EndsWith("Service-19-TVRO-Certificate-of-Registration.pdf", StringComparison.OrdinalIgnoreCase));

        foreach (var resourceName in serviceTemplates)
        {
            using var stream = infraAsm.GetManifestResourceStream(resourceName);
            stream.Should().NotBeNull($"Embedded template {resourceName} must be readable");
            using var ms = new MemoryStream();
            stream!.CopyTo(ms);
            var templateBytes = ms.ToArray();

            var docType = resourceName.Contains("Admission-Slip", StringComparison.OrdinalIgnoreCase)
                ? "Admission Slip"
                : "Certificate";

            var model = new IssuedDocumentModel
            {
                DocumentType = docType,
                FormNumber = "NTC-R07-2026-0001",
                LicenseNumber = "LIC-2026-0001",
                LicenseeName = "JUAN DELA CRUZ",
                QrVerificationCode = "NTC-VERIFY-123456ABCDEF"
            };

            var outputBytes = IssuedDocumentAcroFormFiller.Fill(
                templateBytes,
                model,
                "https://edge.ntc.gov.ph");

            outputBytes.Length.Should().BeGreaterThan(500, $"Template {resourceName} should produce a valid PDF");
            Encoding.ASCII.GetString(outputBytes, 0, 5).Should().Be("%PDF-");

            // Verify at least one Form XObject (stamped vector QR) exists on page 1
            using var reader = new PdfReader(new MemoryStream(outputBytes));
            using var pdfDoc = new PdfDocument(reader);
            var page = pdfDoc.GetFirstPage();
            var xObjects = page.GetResources().GetResource(PdfName.XObject);
            xObjects.Should().NotBeNull($"Template {resourceName} must contain stamped QR XObject");
            xObjects!.Size().Should().BeGreaterThan(0, $"Template {resourceName} must stamp a QR XObject");
        }
    }

    [Fact]
    public void QrCodeRenderHelper_GeneratesValidPng_AndQuestPdfFallbacksRenderCleanly()
    {
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;

        var payload = QrCodeRenderHelper.BuildPayload("NTC-VERIFY-AABBCCDDEEFF", "https://edge.ntc.gov.ph/");
        payload.Should().Be("https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-AABBCCDDEEFF");

        var pngBytes = QrCodeRenderHelper.GenerateQrPngBytes(payload, 220);
        pngBytes.Length.Should().BeGreaterThan(200);
        // PNG magic header
        pngBytes[0].Should().Be(0x89);
        pngBytes[1].Should().Be(0x50);
        pngBytes[2].Should().Be(0x4E);
        pngBytes[3].Should().Be(0x47);

        var urlResolverMock = new Mock<IVerificationUrlResolver>();
        urlResolverMock.Setup(r => r.GetClientPortalBaseUrl()).Returns("https://edge.ntc.gov.ph");

        var printingService = new FormPrintingService(verificationUrlResolver: urlResolverMock.Object);

        AssertValidPdf(printingService.PrintOfficialReceipt(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Portrait,
            ReceiptNo = "OR-2026-0001",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1500m
        }));

        AssertValidPdf(printingService.PrintOfficialReceipt(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Landscape,
            ReceiptNo = "OR-2026-0002",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1500m
        }));

        AssertValidPdf(printingService.PrintStatementOfAccount(new StatementOfAccountModel
        {
            AccountNo = "R07-2026-12-0001",
            PayorName = "JUAN DELA CRUZ",
            Date = "December 8, 2026"
        }));

        AssertValidPdf(printingService.PrintOrderOfPayment(new OrderOfPaymentModel
        {
            SerialNo = "OP-2026-0001",
            PayorName = "JUAN DELA CRUZ",
            Amount = 1500m,
            TotalAmount = 1500m
        }));

        // QuestPDF fallbacks
        AssertValidPdf(new IssuedDocumentReport(new IssuedDocumentModel
        {
            DocumentTitle = "RADIO STATION LICENSE",
            LicenseeName = "JUAN DELA CRUZ",
            LicenseNumber = "RSL-2026-0001",
            QrVerificationCode = "NTC-VERIFY-AABBCCDDEEFF"
        }, verificationPortalBaseUrl: "https://edge.ntc.gov.ph").GeneratePdf());

        AssertValidPdf(new OfficialReceiptReport(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Portrait,
            ReceiptNo = "OR-2026-0003",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 950m
        }, verificationPortalBaseUrl: "https://edge.ntc.gov.ph").GeneratePdf());

        AssertValidPdf(new StatementOfAccountReport(new StatementOfAccountModel
        {
            AccountNo = "R07-2026-12-0002",
            PayorName = "JUAN DELA CRUZ"
        }, verificationPortalBaseUrl: "https://edge.ntc.gov.ph").GeneratePdf());

        AssertValidPdf(new OrderOfPaymentReport(new OrderOfPaymentModel
        {
            SerialNo = "OP-2026-0002",
            PayorName = "JUAN DELA CRUZ",
            Amount = 950m
        }, verificationPortalBaseUrl: "https://edge.ntc.gov.ph").GeneratePdf());
    }

    [Theory]
    [InlineData("NTC-VERIFY-123456ABCDEF", "NTC-VERIFY-123456ABCDEF")]
    [InlineData("https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-123456ABCDEF", "NTC-VERIFY-123456ABCDEF")]
    [InlineData("https://edge.ntc.gov.ph/verify/NTC-VERIFY-123456ABCDEF", "NTC-VERIFY-123456ABCDEF")]
    [InlineData("https://edge.ntc.gov.ph/verify?code=NTC-OR-0001234", "NTC-OR-0001234")]
    public void VerificationCodeParser_ExtractsCodeFromRawAndUrlPayloads(string input, string expected)
    {
        VerificationCodeParser.ExtractNormalizedCode(input).Should().Be(expected);
    }

    [Fact]
    public async Task DocumentVerificationRepository_VerifiesLicenses_Expired_OR_SOA_OP_AndNotFound()
    {
        var dbOptions = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"VerifyDocsDb_{Guid.NewGuid():N}")
            .Options;

        await using var db = new ApplicationDbContext(dbOptions);

        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "NTC Regional Office VII", Code = "R07" };
        db.Tenants.Add(tenant);

        var appId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ReferenceNumber = "REF-2026-001",
            Office = "NTC Regional Office VII",
            Status = ApplicationStatus.Completed
        };
        db.Applications.Add(app);

        var activeDoc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            DocumentType = "Radio Station License",
            FormNumber = "NTC-R07-001",
            LicenseNumber = "RSL-2026-001",
            CallSign = "DU7ABC",
            IssueDate = DateTime.UtcNow.AddDays(-5),
            ExpiryDate = DateTime.UtcNow.AddYears(3),
            QrVerificationCode = "NTC-VERIFY-VALID1234567"
        };
        var expiredDoc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            DocumentType = "Amateur Radio Operator Certificate",
            FormNumber = "NTC-R07-002",
            LicenseNumber = "AROC-2022-001",
            IssueDate = DateTime.UtcNow.AddYears(-4),
            ExpiryDate = DateTime.UtcNow.AddDays(-10),
            QrVerificationCode = "NTC-VERIFY-EXPIRED12345"
        };
        db.IssuedDocumentDetails.AddRange(activeDoc, expiredDoc);

        var validReceipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            OfficialReceiptNumber = "OR-2026-8881",
            PayorName = "JUAN DELA CRUZ",
            Amount = 1250m,
            Status = ReceiptStatus.Issued,
            IssuedAt = DateTime.UtcNow
        };
        var cancelledReceipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            OfficialReceiptNumber = "OR-2026-8882",
            PayorName = "MARIA SANTOS",
            Amount = 500m,
            Status = ReceiptStatus.Cancelled,
            IssuedAt = DateTime.UtcNow
        };
        db.OfficialReceipts.AddRange(validReceipt, cancelledReceipt);

        var soaId = Guid.NewGuid();
        db.StatementsOfAccount.Add(new StatementOfAccount
        {
            Id = soaId,
            ApplicationId = appId,
            SoaNumber = "R07-2026-12-0055",
            IssuedToName = "JUAN DELA CRUZ",
            TotalAmount = 1250m,
            Status = SoaStatus.Approved,
            DueDate = DateTime.UtcNow.AddDays(15)
        });

        db.OrdersOfPayment.Add(new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            StatementOfAccountId = soaId,
            OpNumber = "OP-2026-0055",
            AmountDue = 1250m,
            Status = OpStatus.Billed
        });

        await db.SaveChangesAsync();

        var repo = new DocumentVerificationRepository(db);
        var handler = new VerifyDocumentByCodeQueryHandler(repo);

        // 1. Valid Issued License via full URL
        var validRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("https://edge.ntc.gov.ph/verify?code=NTC-VERIFY-VALID1234567"),
            CancellationToken.None);
        validRes.Data!.IsValid.Should().BeTrue();
        validRes.Data.Status.Should().Be("Valid");
        validRes.Data.CallSign.Should().Be("DU7ABC");
        validRes.Data.IssuingOffice.Should().Be("NTC Regional Office VII");

        // 2. Expired Certificate
        var expiredRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-VERIFY-EXPIRED12345"),
            CancellationToken.None);
        expiredRes.Data!.IsValid.Should().BeFalse();
        expiredRes.Data.Status.Should().Be("Expired");

        // 3. Valid Official Receipt
        var validOrRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-OR-OR-2026-8881"),
            CancellationToken.None);
        validOrRes.Data!.IsValid.Should().BeTrue();
        validOrRes.Data.Status.Should().Be("Valid");
        validOrRes.Data.Amount.Should().Be(1250m);

        // 4. Cancelled Official Receipt
        var cancelledOrRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-OR-OR-2026-8882"),
            CancellationToken.None);
        cancelledOrRes.Data!.IsValid.Should().BeFalse();
        cancelledOrRes.Data.Status.Should().Be("Cancelled");

        // 5. Valid SOA
        var soaRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-SOA-R07-2026-12-0055"),
            CancellationToken.None);
        soaRes.Data!.IsValid.Should().BeTrue();
        soaRes.Data.DocumentCategory.Should().Be("StatementOfAccount");

        // 6. Pending OP
        var opRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-OP-OP-2026-0055"),
            CancellationToken.None);
        opRes.Data!.IsValid.Should().BeTrue();
        opRes.Data.Status.Should().Be("Pending");

        // 7. Unknown code
        var notFoundRes = await handler.Handle(
            new VerifyDocumentByCodeQuery("NTC-VERIFY-DOESNOTEXIST"),
            CancellationToken.None);
        notFoundRes.Data!.IsValid.Should().BeFalse();
        notFoundRes.Data.Status.Should().Be("NotFound");
    }

    private static void AssertValidPdf(byte[] bytes)
    {
        bytes.Should().NotBeNull();
        bytes.Length.Should().BeGreaterThan(500);
        Encoding.ASCII.GetString(bytes, 0, 5).Should().Be("%PDF-");
    }
}
