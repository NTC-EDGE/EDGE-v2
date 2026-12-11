using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.AcroForm;
using FluentAssertions;
using iText.Kernel.Pdf;
using Moq;
using SkiaSharp;

namespace EDGE.Application.UnitTests.Printing;

public sealed class AccountableFormsLogoOverStampTests
{
    private static byte[] CreateCustomSealPng(SKColor color)
    {
        using var bitmap = new SKBitmap(96, 96);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.Transparent);
            using var paint = new SKPaint { Color = color, IsAntialias = true };
            canvas.DrawCircle(48, 48, 44, paint);
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    private static ReportLogoBundle CreateCustomBundle()
    {
        var bagongPilipinasPng = CreateCustomSealPng(new SKColor(206, 17, 38, 255));
        var ntcCustomPng = CreateCustomSealPng(new SKColor(0, 56, 168, 255));

        return new ReportLogoBundle(
            new ReportLogoAsset(
                ReportLogoSlot.LeftSeal,
                ReportLogoSlots.LeftSealKey,
                bagongPilipinasPng,
                "image/png",
                "bagong-v1",
                IsCustom: true,
                "bagong-pilipinas.png",
                DateTime.UtcNow),
            new ReportLogoAsset(
                ReportLogoSlot.AgencySeal,
                ReportLogoSlots.AgencySealKey,
                ntcCustomPng,
                "image/png",
                "ntc-v1",
                IsCustom: true,
                "ntc-seal.png",
                DateTime.UtcNow),
            ApplyToEmails: true);
    }

    [Fact]
    public void All80ServiceIssuedDocumentTemplates_DetectHeaderLogosAndStampCustomBagongPilipinasCleanly()
    {
        var infraAsm = typeof(FormPrintingService).Assembly;
        var serviceTemplates = infraAsm.GetManifestResourceNames()
            .Where(name =>
                name.Contains(".Printing.Templates.Service-", StringComparison.OrdinalIgnoreCase) &&
                name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            .OrderBy(n => n)
            .ToList();

        serviceTemplates.Count.Should().BeGreaterThanOrEqualTo(80);

        var customBundle = CreateCustomBundle();
        int detectedAnyLogoCount = 0;

        foreach (var resourceName in serviceTemplates)
        {
            using var stream = infraAsm.GetManifestResourceStream(resourceName);
            stream.Should().NotBeNull();
            using var ms = new MemoryStream();
            stream!.CopyTo(ms);
            var templateBytes = ms.ToArray();

            using (var probeReader = new PdfReader(new MemoryStream(templateBytes)))
            using (var probeDoc = new PdfDocument(probeReader))
            {
                var slots = PdfHeaderLogoOverStamper.DetectHeaderLogoSlots(probeDoc.GetFirstPage());
                if (slots.LeftSealRect != null || slots.AgencySealRect != null)
                {
                    detectedAnyLogoCount++;
                }
            }

            var docType = resourceName.Contains("Admission-Slip", StringComparison.OrdinalIgnoreCase)
                ? "Admission Slip"
                : "Certificate";

            var model = new IssuedDocumentModel
            {
                DocumentType = docType,
                FormNumber = "NTC-R07-2026-0099",
                LicenseNumber = "RSL-2026-0099",
                LicenseeName = "JUAN DELA CRUZ",
                QrVerificationCode = "NTC-VERIFY-BAGONG123456"
            };

            var rendered = IssuedDocumentAcroFormFiller.Fill(
                templateBytes,
                model,
                "https://edge.ntc.gov.ph",
                customBundle);

            rendered.Length.Should().BeGreaterThan(500, $"Template {resourceName} must render cleanly with custom logos");
            Encoding.ASCII.GetString(rendered, 0, 5).Should().Be("%PDF-");
        }

        // At least 95% of all 80 issued templates should detect standalone header logo Image XObjects
        detectedAnyLogoCount.Should().BeGreaterThanOrEqualTo(76);
    }

    [Fact]
    public void OfficialReceiptsAndAll13NtcApplicationForms_StampCustomLogosCleanly()
    {
        var customBundle = CreateCustomBundle();
        var logoProviderMock = new Mock<IReportLogoProvider>();
        logoProviderMock.Setup(p => p.GetLogos()).Returns(customBundle);

        var printingService = new FormPrintingService(reportLogoProvider: logoProviderMock.Object);

        // Portrait & Landscape Official Receipts (AF-51)
        var portraitOr = printingService.PrintOfficialReceipt(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Portrait,
            ReceiptNo = "OR-2026-9001",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1200m
        });
        AssertValidPdf(portraitOr);

        var landscapeOr = printingService.PrintOfficialReceipt(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Landscape,
            ReceiptNo = "OR-2026-9002",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1200m
        });
        AssertValidPdf(landscapeOr);

        // All 13 NTC 1-xx Flat Application Form Templates
        var infraAsm = typeof(FormPrintingService).Assembly;
        var ntcForms = infraAsm.GetManifestResourceNames()
            .Where(name =>
                (name.Contains(".Printing.Templates.ntc-1-", StringComparison.OrdinalIgnoreCase) ||
                 name.Contains(".Printing.Templates.NTC1-", StringComparison.OrdinalIgnoreCase)) &&
                name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            .OrderBy(n => n)
            .ToList();

        ntcForms.Count.Should().Be(13);

        foreach (var resourceName in ntcForms)
        {
            using var stream = infraAsm.GetManifestResourceStream(resourceName);
            using var ms = new MemoryStream();
            stream!.CopyTo(ms);
            var rawBytes = ms.ToArray();

            var stamped = PdfHeaderLogoOverStamper.ApplyToPdfBytes(rawBytes, customBundle);
            AssertValidPdf(stamped);
        }
    }

    [Fact]
    public void PdfHeaderLogoOverStamper_IsNoOp_WhenNoCustomLogosAreConfigured()
    {
        var defaultBundle = new ReportLogoBundle(
            new ReportLogoAsset(ReportLogoSlot.LeftSeal, ReportLogoSlots.LeftSealKey, new byte[] { 1, 2, 3 }, "image/png", "default", IsCustom: false, "ph-seal.png", null),
            new ReportLogoAsset(ReportLogoSlot.AgencySeal, ReportLogoSlots.AgencySealKey, new byte[] { 4, 5, 6 }, "image/png", "default", IsCustom: false, "ntc-Logo.png", null),
            ApplyToEmails: true);

        var sampleBytes = new byte[] { 0x25, 0x50, 0x44, 0x46, 0x2D };
        var result = PdfHeaderLogoOverStamper.ApplyToPdfBytes(sampleBytes, defaultBundle);

        ReferenceEquals(sampleBytes, result).Should().BeTrue();
    }

    private static void AssertValidPdf(byte[] bytes)
    {
        bytes.Should().NotBeNull();
        bytes.Length.Should().BeGreaterThan(500);
        Encoding.ASCII.GetString(bytes, 0, 5).Should().Be("%PDF-");
    }
}
