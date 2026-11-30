using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.Initialization;
using EDGE.Infrastructure.Printing.Services.Renderers;
using FluentAssertions;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using Microsoft.Extensions.Logging;
using PdfSharp.Fonts;
using QuestPDF.Infrastructure;
using Xunit;

namespace EDGE.Application.UnitTests.Printing;

public class CrossPlatformPdfOverlayTextTests
{
    public CrossPlatformPdfOverlayTextTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    [Theory]
    [InlineData("Arial", false, false, CrossPlatformPdfFontResolver.FaceRegular)]
    [InlineData("Arial", true, false, CrossPlatformPdfFontResolver.FaceBold)]
    [InlineData("Arial", false, true, CrossPlatformPdfFontResolver.FaceItalic)]
    [InlineData("Arial", true, true, CrossPlatformPdfFontResolver.FaceBoldItalic)]
    [InlineData("Helvetica", false, false, CrossPlatformPdfFontResolver.FaceRegular)]
    public void CrossPlatformPdfFontResolver_ResolvesValidTrueTypeBytes_WithoutWindowsSystemFonts(
        string familyName,
        bool isBold,
        bool isItalic,
        string expectedFaceName)
    {
        // Simulate a Linux Docker container where C:\Windows\Fonts does not exist
        var resolver = new CrossPlatformPdfFontResolver(skipWindowsSystemFonts: true);

        var info = resolver.ResolveTypeface(familyName, isBold, isItalic);
        info.Should().NotBeNull();
        info!.FaceName.Should().Be(expectedFaceName);

        var fontBytes = resolver.GetFont(info.FaceName);
        fontBytes.Should().NotBeNull("bundled LatoFont or Linux Liberation Sans TrueType fonts must always resolve");
        fontBytes!.Length.Should().BeGreaterThan(10_000);

        // Verify valid TrueType (00 01 00 00) or OpenType ('OTTO') signature
        bool isTrueType = fontBytes[0] == 0x00 && fontBytes[1] == 0x01 && fontBytes[2] == 0x00 && fontBytes[3] == 0x00;
        bool isOpenType = fontBytes[0] == (byte)'O' && fontBytes[1] == (byte)'T' && fontBytes[2] == (byte)'T' && fontBytes[3] == (byte)'O';
        (isTrueType || isOpenType).Should().BeTrue("resolved font bytes must be a valid TTF/OTF binary");

        resolver.DescribeResolvedSource(info.FaceName).Should().NotBe("Unresolved");
    }

    [Fact]
    public void PdfSharpFontLibraryInitializer_RegistersResolverIdempotently()
    {
        var initializer = new PdfSharpFontLibraryInitializer();
        initializer.Initialize();
        initializer.Initialize();

        initializer.IsInitialized.Should().BeTrue();
        GlobalFontSettings.FontResolver.Should().NotBeNull();
    }

    [Theory]
    [InlineData("NTC_1_01", "Admission Slip for Radio Operator Examination", "Exams", "Radiotelegraphy")]
    [InlineData("NTC_1_02", "RADIO OPERATOR CERTIFICATES (ROC) EXCLUDING AMATEUR ROC", "Certificates", "Commercial Radio Operator Certificate")]
    [InlineData("NTC_1_09", "PERMITS TO FIXED AND LAND MOBILE STATIONS", "Permits", "Permit to Purchase (Private)")]
    [InlineData("NTC_1_11", "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE", "Licenses", "Radio Station License")]
    public void PrintApplicationForm_PhysicallyWritesApplicantDetailsIntoPdfTextStream(
        string serviceCode,
        string serviceName,
        string categoryName,
        string variantDescription)
    {
        CrossPlatformPdfFontResolver.EnsureRegistered();
        var printingService = new FormPrintingService();

        var uniqueLastName = "SANTOSVERIFIED";
        var uniqueEmail = "officertest.verified@ntc.gov.ph";
        var uniqueCity = "MANDALUYONG";

        var applicantId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = $"APP-VERIFY-{serviceCode}",
            ReferenceNumber = $"REF-VERIFY-{serviceCode}",
            SubmissionMode = SubmissionMode.Single,
            CreatedAt = new DateTime(2026, 11, 30, 8, 0, 0, DateTimeKind.Utc),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicantId = applicantId,
                    SequenceOrder = 1,
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Id = applicantId,
                        Service = new Service
                        {
                            Code = serviceCode,
                            Name = serviceName,
                            ServiceCategory = new ServiceCategory { Name = categoryName }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.New,
                            Description = variantDescription
                        },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "MARIA",
                            MiddleName = "CRUZ",
                            LastName = uniqueLastName,
                            Address = $"88 SHAW BLVD, {uniqueCity}",
                            ContactNumber = "09178889999",
                            EmailAddress = uniqueEmail
                        },
                        FormSubmission = new FormSubmission
                        {
                            FieldValues = new List<FormFieldValue>
                            {
                                new() { CustomLabel = "Applicant Name", Value = $"MARIA CRUZ {uniqueLastName}" },
                                new() { CustomLabel = "Last Name", Value = uniqueLastName },
                                new() { CustomLabel = "First Name", Value = "MARIA" },
                                new() { CustomLabel = "Email Address", Value = uniqueEmail },
                                new() { CustomLabel = "City / Municipality", Value = uniqueCity },
                                new() { CustomLabel = "Contact Number", Value = "09178889999" },
                                new() { CustomLabel = "School Attended", Value = "MAPUA UNIVERSITY" },
                                new() { CustomLabel = "Course / Degree", Value = "BS ECE" },
                                new() { CustomLabel = "Dealer Name", Value = "RADIOTECH CORP" },
                                new() { CustomLabel = "Make / Type / Model", Value = "ICOM IC-V86" }
                            }
                        }
                    }
                }
            }
        };

        var (pdfBytes, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app, printingService, applicantId);

        pdfBytes.Should().NotBeNull();
        var extractedText = ExtractAllTextFromPdf(pdfBytes);

        extractedText.Should().Contain(uniqueLastName,
            $"applicant surname must actually be drawn onto the {serviceCode} PDF template (not silently dropped due to missing fonts)");
        extractedText.Should().Contain(uniqueEmail,
            $"applicant email must actually be drawn onto the {serviceCode} PDF template");
    }

    [Fact]
    public void PdfFieldRenderer_LogsErrorsInsteadOfSilentlySwallowingFailures()
    {
        var capturedLogs = new List<(LogLevel Level, string Message, Exception? Exception)>();
        var logger = new ListLogger<PdfFieldRenderer>(capturedLogs);
        var throwingRenderer = new ThrowingOverlayRenderer();
        var fieldRenderer = new PdfFieldRenderer(new[] { throwingRenderer }, logger);

        using var doc = new PdfSharp.Pdf.PdfDocument();
        var page = doc.AddPage();
        using var gfx = PdfSharp.Drawing.XGraphics.FromPdfPage(page);
        var context = new PdfRenderingContext(gfx, new OverlayDebugOptions { Enabled = false });

        var field = new PdfField("ApplicantName", 100, 100, 8);
        fieldRenderer.RenderOverlays(context, new FieldOverlay[] { new TextFieldOverlay(field, "TEST VALUE") });

        capturedLogs.Should().Contain(l => l.Level == LogLevel.Error && l.Message.Contains("ApplicantName"));
        capturedLogs.Should().Contain(l => l.Level == LogLevel.Warning && l.Message.Contains("1 failed overlay"));
    }

    private static string ExtractAllTextFromPdf(byte[] pdfBytes)
    {
        var sb = new StringBuilder();
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        for (int p = 1; p <= pdfDoc.GetNumberOfPages(); p++)
        {
            sb.AppendLine(PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(p)));
        }
        return sb.ToString();
    }

    private sealed class ThrowingOverlayRenderer : IFieldTypeRenderer
    {
        public bool CanRender(FieldOverlay overlay) => true;

        public void Render(PdfRenderingContext context, FieldOverlay overlay)
        {
            throw new InvalidOperationException("Simulated Linux font error");
        }
    }

    private sealed class ListLogger<T> : ILogger<T>
    {
        private readonly List<(LogLevel Level, string Message, Exception? Exception)> _entries;

        public ListLogger(List<(LogLevel Level, string Message, Exception? Exception)> entries)
        {
            _entries = entries;
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            _entries.Add((logLevel, formatter(state, exception), exception));
        }
    }
}
