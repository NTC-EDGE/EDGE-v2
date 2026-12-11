using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SystemConfigs.Commands.ResetReportLogo;
using EDGE.Application.SystemConfigs.Commands.UploadReportLogo;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using FluentAssertions;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using QuestPDF.Fluent;
using SkiaSharp;

namespace EDGE.Application.UnitTests.Printing;

public sealed class ReportLogoConfigurationTests
{
    private static byte[] CreateValidPngBytes(int width = 64, int height = 64, SKColor? color = null)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(color ?? new SKColor(0, 56, 168, 255));
        }

        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    private static (ReportLogoProvider Provider, List<SystemConfig> Store, string TempDir) CreateTestProvider(
        Mock<IStorageService>? storageMock = null)
    {
        var store = new List<SystemConfig>();
        var configRepo = new Mock<ISystemConfigRepository>();

        configRepo
            .Setup(r => r.GetByCategoryAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string cat, CancellationToken _) =>
                store.Where(c => string.Equals(c.Category, cat, StringComparison.OrdinalIgnoreCase)).ToList());

        configRepo
            .Setup(r => r.GetByKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string key, CancellationToken _) =>
                store.FirstOrDefault(c => string.Equals(c.Key, key, StringComparison.OrdinalIgnoreCase)));

        configRepo
            .Setup(r => r.AddAsync(It.IsAny<SystemConfig>(), It.IsAny<CancellationToken>()))
            .Returns((SystemConfig cfg, CancellationToken _) =>
            {
                store.Add(cfg);
                return Task.CompletedTask;
            });

        configRepo.Setup(r => r.Update(It.IsAny<SystemConfig>()));

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var services = new ServiceCollection();
        services.AddSingleton(configRepo.Object);
        services.AddSingleton(uow.Object);
        if (storageMock != null)
        {
            services.AddSingleton(storageMock.Object);
        }

        var sp = services.BuildServiceProvider();
        var scopeFactory = sp.GetRequiredService<IServiceScopeFactory>();
        var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var tempDir = Path.Combine(Path.GetTempPath(), "edge-report-logo-tests", Guid.NewGuid().ToString("N"));

        var provider = new ReportLogoProvider(
            scopeFactory,
            memoryCache,
            NullLogger<ReportLogoProvider>.Instance,
            tempDir);

        return (provider, store, tempDir);
    }

    [Fact]
    public async Task UploadValidator_AcceptsValidPngForLeftAndAgencySlots()
    {
        var validator = new UploadReportLogoCommandValidator();
        var pngBytes = CreateValidPngBytes();

        var leftResult = await validator.ValidateAsync(
            new UploadReportLogoCommand(ReportLogoSlots.LeftSealKey, "bagong-pilipinas.png", "image/png", pngBytes));
        var agencyResult = await validator.ValidateAsync(
            new UploadReportLogoCommand(ReportLogoSlots.AgencySealKey, "ntc-seal-v2.png", "image/png", pngBytes));

        leftResult.IsValid.Should().BeTrue();
        agencyResult.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task UploadValidator_RejectsInvalidSlot_OversizedFile_AndSpoofedBytes()
    {
        var validator = new UploadReportLogoCommandValidator();
        var validPng = CreateValidPngBytes();

        var badSlot = await validator.ValidateAsync(
            new UploadReportLogoCommand("secondary_logo", "seal.png", "image/png", validPng));
        badSlot.IsValid.Should().BeFalse();

        var fakeExeBytes = Encoding.ASCII.GetBytes("MZ_THIS_IS_NOT_A_PNG_IMAGE_PAYLOAD");
        var spoofed = await validator.ValidateAsync(
            new UploadReportLogoCommand(ReportLogoSlots.LeftSealKey, "bagong.png", "image/png", fakeExeBytes));
        spoofed.IsValid.Should().BeFalse();

        var oversized = new byte[UploadReportLogoCommandValidator.MaxFileSizeBytes + 16];
        Array.Copy(validPng, oversized, Math.Min(validPng.Length, oversized.Length));
        var tooLarge = await validator.ValidateAsync(
            new UploadReportLogoCommand(ReportLogoSlots.LeftSealKey, "huge.png", "image/png", oversized));
        tooLarge.IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task ResetValidator_RejectsUnsupportedSlot()
    {
        var validator = new ResetReportLogoCommandValidator();

        (await validator.ValidateAsync(new ResetReportLogoCommand(ReportLogoSlots.LeftSealKey))).IsValid.Should().BeTrue();
        (await validator.ValidateAsync(new ResetReportLogoCommand(ReportLogoSlots.AgencySealKey))).IsValid.Should().BeTrue();
        (await validator.ValidateAsync(new ResetReportLogoCommand("unknown_slot"))).IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task ReportLogoProvider_ServesBundledDefaults_SavesCustomBagongPilipinas_AndResetsCleanly()
    {
        var (provider, _, tempDir) = CreateTestProvider();
        try
        {
            // 1. Default state returns bundled seals
            var initial = await provider.GetLogosAsync();
            initial.LeftSeal.IsCustom.Should().BeFalse();
            initial.LeftSeal.Bytes.Length.Should().BeGreaterThan(100);
            initial.AgencySeal.IsCustom.Should().BeFalse();
            initial.AgencySeal.Bytes.Length.Should().BeGreaterThan(100);
            initial.ApplyToEmails.Should().BeTrue();

            // 2. Upload custom Bagong Pilipinas PNG to Left Seal
            var customPng = CreateValidPngBytes(96, 96, new SKColor(206, 17, 38, 255));
            var savedMeta = await provider.SaveCustomLogoAsync(
                ReportLogoSlot.LeftSeal,
                customPng,
                "bagong-pilipinas.png",
                "image/png");

            savedMeta.Slot.Should().Be(ReportLogoSlots.LeftSealKey);
            savedMeta.IsCustom.Should().BeTrue();
            savedMeta.FileName.Should().Be("bagong-pilipinas.png");
            savedMeta.Url.Should().Contain("/api/v2/system-config/report-logos/left_seal?v=");

            var afterUpload = await provider.GetLogosAsync();
            afterUpload.LeftSeal.IsCustom.Should().BeTrue();
            afterUpload.LeftSeal.Bytes.Should().Equal(customPng);
            afterUpload.AgencySeal.IsCustom.Should().BeFalse();

            // 3. Reset Left Seal back to built-in default
            var resetMeta = await provider.ResetLogoAsync(ReportLogoSlot.LeftSeal);
            resetMeta.IsCustom.Should().BeFalse();

            var afterReset = await provider.GetLogosAsync();
            afterReset.LeftSeal.IsCustom.Should().BeFalse();
            afterReset.LeftSeal.Bytes.Should().Equal(initial.LeftSeal.Bytes);
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                Directory.Delete(tempDir, recursive: true);
            }
        }
    }

    [Fact]
    public async Task ReportLogoProvider_FallsBackToBundledDefault_WhenCloudStorageDownloadFails()
    {
        var storageMock = new Mock<IStorageService>();
        storageMock
            .Setup(s => s.DownloadFileAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new IOException("Simulated R2 outage"));

        var (provider, store, tempDir) = CreateTestProvider(storageMock);
        try
        {
            store.Add(new SystemConfig
            {
                Category = ReportLogoConfigKeys.Category,
                Key = ReportLogoConfigKeys.LeftStorageKey,
                Value = "system/branding/report-logos/left_seal-12345.png",
                IsPublic = false
            });

            var bundle = await provider.GetLogosAsync();
            bundle.LeftSeal.IsCustom.Should().BeFalse();
            bundle.LeftSeal.Bytes.Length.Should().BeGreaterThan(100);
        }
        finally
        {
            if (Directory.Exists(tempDir))
            {
                Directory.Delete(tempDir, recursive: true);
            }
        }
    }

    [Fact]
    public void FormPrintingService_GeneratesAllCoreReportsWithCustomConfiguredLogos()
    {
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;

        var customLeft = CreateValidPngBytes(80, 80, new SKColor(206, 17, 38, 255));
        var customAgency = CreateValidPngBytes(80, 80, new SKColor(0, 56, 168, 255));

        var customBundle = new ReportLogoBundle(
            new ReportLogoAsset(ReportLogoSlot.LeftSeal, ReportLogoSlots.LeftSealKey, customLeft, "image/png", "v2", true, "bagong-pilipinas.png", DateTime.UtcNow),
            new ReportLogoAsset(ReportLogoSlot.AgencySeal, ReportLogoSlots.AgencySealKey, customAgency, "image/png", "v2", true, "ntc-custom.png", DateTime.UtcNow),
            ApplyToEmails: true);

        var logoProviderMock = new Mock<IReportLogoProvider>();
        logoProviderMock.Setup(p => p.GetLogos()).Returns(customBundle);

        var printingService = new FormPrintingService(reportLogoProvider: logoProviderMock.Object);

        // 1. Statutory Report PDF
        var statutoryPdf = printingService.PrintStatutoryReport(new StatutoryReportModel
        {
            Code = "NTC-MIS-OPS",
            Title = "MIS Operations Accomplishment Report",
            TenantName = "NTC Region VII",
            Period = "December 2026"
        });
        AssertValidPdf(statutoryPdf);

        // 2. Statement of Account (AcroForm over-stamp path + QuestPDF fallback)
        var soaPdf = printingService.PrintStatementOfAccount(new StatementOfAccountModel
        {
            AccountNo = "R07-2026-12-0001",
            PayorName = "JUAN DELA CRUZ",
            Date = "December 8, 2026"
        });
        AssertValidPdf(soaPdf);

        var soaQuestPdf = new StatementOfAccountReport(new StatementOfAccountModel
        {
            AccountNo = "R07-2026-12-0001",
            PayorName = "JUAN DELA CRUZ",
            Date = "December 8, 2026"
        }, customBundle).GeneratePdf();
        AssertValidPdf(soaQuestPdf);

        // 3. Order of Payment (AcroForm + QuestPDF)
        var opPdf = printingService.PrintOrderOfPayment(new OrderOfPaymentModel
        {
            SerialNo = "OP-2026-0001",
            PayorName = "JUAN DELA CRUZ",
            Amount = 1500m,
            TotalAmount = 1500m
        });
        AssertValidPdf(opPdf);

        var opQuestPdf = new OrderOfPaymentReport(new OrderOfPaymentModel
        {
            SerialNo = "OP-2026-0001",
            PayorName = "JUAN DELA CRUZ",
            Amount = 1500m
        }, customBundle).GeneratePdf();
        AssertValidPdf(opQuestPdf);

        // 4. Official Receipt (Landscape & Portrait QuestPDF)
        var orLandscapePdf = new OfficialReceiptReport(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Landscape,
            ReceiptNo = "OR-0000123",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1500m
        }, customBundle).GeneratePdf();
        AssertValidPdf(orLandscapePdf);

        var orPortraitPdf = new OfficialReceiptReport(new OfficialReceiptModel
        {
            Orientation = ReceiptOrientation.Portrait,
            ReceiptNo = "OR-0000124",
            Payor = "JUAN DELA CRUZ",
            TotalAmount = 1500m
        }, customBundle).GeneratePdf();
        AssertValidPdf(orPortraitPdf);

        // 5. Issued Document (QuestPDF)
        var issuedPdf = printingService.PrintIssuedDocument(new IssuedDocumentModel
        {
            DocumentTitle = "RADIO STATION LICENSE",
            LicenseeName = "JUAN DELA CRUZ",
            LicenseNumber = "RSL-2026-0001"
        });
        AssertValidPdf(issuedPdf);
    }

    private static void AssertValidPdf(byte[] bytes)
    {
        bytes.Should().NotBeNull();
        bytes.Length.Should().BeGreaterThan(500);
        Encoding.ASCII.GetString(bytes, 0, 5).Should().Be("%PDF-");
    }
}
