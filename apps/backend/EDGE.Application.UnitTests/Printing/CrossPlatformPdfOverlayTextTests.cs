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
using EDGE.Infrastructure.Printing.Services.Rendering;
using FluentAssertions;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Kernel.Pdf.Canvas.Parser;
using iText.Kernel.Pdf.Canvas.Parser.Data;
using iText.Kernel.Pdf.Canvas.Parser.Listener;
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
    [InlineData("NTC_1_03", "CERTIFICATES IN THE AMATEUR SERVICE", "Certificates", "Amateur Radio Operator Certificate")]
    [InlineData("NTC_1_04", "LICENSE IN THE MARITIME SERVICE", "Licenses", "Ship Station License Domestic Trade")]
    [InlineData("NTC_1_09", "PERMITS TO FIXED AND LAND MOBILE STATIONS", "Permits", "Permit to Purchase (Private)")]
    [InlineData("NTC_1_11", "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE", "Licenses", "Radio Station License")]
    [InlineData("NTC_1_18", "Customer Premises Equipment Supplier Accreditation", "Accreditations", "MOBILE PHONES")]
    [InlineData("NTC_1_19", "CERTIFICATE OF REGISTRATION FOR RFID, SRD, WDN, DEVICES- INDOOR", "Certificates", "For Dealers")]
    [InlineData("NTC_1_20", "CERTIFICATE OF REGISTRATION AS A VALUE-ADDED SERVICE (VAS) PROVIDER", "Certificates", "Certificate of Registration as a Value-Added Service (VAS) Provider")]
    [InlineData("NTC_1_21", "COPY OF CERTIFICATES", "Certificates", "Certified True Copy")]
    [InlineData("NTC_1_22", "TVRO REGISTRATION CERTIFICATE", "Certificates", "TVRO Registration Certificate (Commercial)")]
    [InlineData("NTC_1_24", "Requests for Blocking and Unblocking of IMEI and SIM", "Requests and Complaints", "Requests for Blocking of IMEI and SIM of Lost/Stolen Mobile Phone")]
    [InlineData("NTC_1_25", "Complaints of Consumers/Subscribers and Tape Preservation", "Requests and Complaints", "Complaints on Text Spam, Text Scam, or Illegal/Obscene/Threat/Other Similar Text Messages")]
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
        Encoding.ASCII.GetString(pdfBytes).Should().NotContain("QuestPDF",
            $"{serviceCode} must render on the official NTC template PDF via iText7 overlay, not fall back to QuestPDF");
        var extractedText = ExtractAllTextFromPdf(pdfBytes);

        extractedText.Should().Contain(uniqueLastName,
            $"applicant surname must actually be drawn onto the {serviceCode} PDF template via zero-OS-font iText7 overlay");

        // Verify the drawn surname is upright (not mirrored/flipped by any template CTM transform)
        var surnameMatrices = ExtractTextMatricesForToken(pdfBytes, uniqueLastName);
        surnameMatrices.Should().NotBeEmpty($"surname matrix must exist on {serviceCode}");
        foreach (var matrix in surnameMatrices)
        {
            matrix.Get(Matrix.I11).Should().BeGreaterThan(0, $"{serviceCode} overlay text must not be horizontally mirrored");
            matrix.Get(Matrix.I22).Should().BeGreaterThan(0, $"{serviceCode} overlay text must not be vertically mirrored/flipped");
        }

        if (serviceCode == "NTC_1_24")
        {
            extractedText.Should().Contain("AFFIDAVIT",
                "NTC 1-24 official template text must remain intact after AcroForm flattening");
        }

        // All forms except NTC 1-24 (Affidavit of Loss has Name/Address/Tel/IMEI, no Email box) display email
        if (serviceCode != "NTC_1_24")
        {
            extractedText.Should().Contain(uniqueEmail,
                $"applicant email must actually be drawn onto the {serviceCode} PDF template");
        }
    }

    [Fact]
    public void ApplicationFormPrintMapper_UnwrapsRepeatableSectionInstances_DynamicRepeaters_DraftPlaceholders_AndCompositeAddress()
    {
        var printingService = new FormPrintingService();
        var applicantId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-DYNAMIC-109",
            ReferenceNumber = "REF-DYNAMIC-109",
            SubmissionMode = SubmissionMode.Single,
            CreatedAt = new DateTime(2026, 12, 1, 8, 0, 0, DateTimeKind.Utc),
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
                            Code = "NTC_1_09",
                            Name = "PERMITS TO FIXED AND LAND MOBILE STATIONS",
                            ServiceCategory = new ServiceCategory { Name = "Permits" }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.New,
                            Description = "Permit to Purchase (Private)"
                        },
                        ApplicantDetail = new ApplicantDetail
                        {
                            // Simulate leftover draft placeholders that must NOT shadow real FormFieldValues
                            FirstName = "Draft",
                            LastName = "Applicant",
                            EmailAddress = "draft@example.com",
                            Address = "123 Rizal St, Brgy. San Jose, Calamba, Laguna",
                            ContactNumber = "09171234567"
                        },
                        FormSubmission = new FormSubmission
                        {
                            FieldValues = new List<FormFieldValue>
                            {
                                new() { CustomLabel = "Full Legal Name", Value = "ROBERTO MENDOZA" },
                                new() { CustomLabel = "Email Address", Value = "roberto.mendoza@ntc-client.ph" },
                                // Repeatable section wrapper for Dealer Name
                                new() { CustomLabel = "Name of Dealer", Value = "{\"__sectionInstances\":true,\"instances\":[\"APEX RADIO SUPPLY\"]}" },
                                // Custom-labeled dropdown-option-branch repeater carrying equipment rows
                                new()
                                {
                                    CustomLabel = "Selected Radio Units",
                                    Value = "[{\"make\":\"MOTOROLA\",\"model\":\"CP200D\",\"serialNumber\":\"SN-889900\",\"powerOutput\":\"5W\"}]"
                                }
                            }
                        }
                    }
                }
            }
        };

        var mapped = ApplicationFormPrintMapper.MapToNtc109(app, applicantId);
        mapped.Applicant.Name.Should().Be("ROBERTO MENDOZA");
        mapped.Applicant.Email.Should().Be("roberto.mendoza@ntc-client.ph");
        mapped.Applicant.Address.Street.Should().Be("123 Rizal St");
        mapped.Applicant.Address.Barangay.Should().Be("Brgy. San Jose");
        mapped.Applicant.Address.CityMunicipality.Should().Be("Calamba");
        mapped.Applicant.Address.Province.Should().Be("Laguna");
        mapped.SourceOfEquipment.NameOfDealer.Should().Be("APEX RADIO SUPPLY");
        mapped.Equipment.Should().ContainSingle(e => e.Make == "MOTOROLA" && e.SerialNumber == "SN-889900");

        var (pdfBytes, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app, printingService, applicantId);
        var extracted = ExtractAllTextFromPdf(pdfBytes);
        extracted.Should().Contain("ROBERTO MENDOZA");
        extracted.Should().Contain("roberto.mendoza@ntc-client.ph");
        extracted.Should().Contain("APEX RADIO SUPPLY");
        extracted.Should().Contain("SN-889900");
    }

    [Fact]
    public void ITextOverlayFieldDrawer_RendersUprightNonMirroredText_EvenWhenTemplateLeavesFlippedCtmOpen()
    {
        // Build a template PDF whose content stream leaves an unbalanced Y-flip CTM (1 0 0 -1 0 792 cm)
        // on the graphics state stack (simulating Word/Adobe/Skia-exported NTC templates).
        byte[] flippedTemplateBytes;
        using (var ms = new MemoryStream())
        {
            using (var writer = new PdfWriter(ms))
            using (var doc = new PdfDocument(writer))
            {
                var page = doc.AddNewPage(PageSize.LETTER);
                var rawCanvas = new PdfCanvas(page);
                rawCanvas.ConcatMatrix(1, 0, 0, -1, 0, 792); // Intentionally unbalanced Y-flip!
            }
            flippedTemplateBytes = ms.ToArray();
        }

        using var input = new MemoryStream(flippedTemplateBytes);
        var overlays = new FieldOverlay[]
        {
            new TextFieldOverlay(new PdfField("Applicant.Name", 120, 150, FontSize: 9.0), "UPRIGHTTEXT")
        };

        var outputBytes = ITextOverlayFieldDrawer.RenderOverlays(input, overlays);
        var matrices = ExtractTextMatricesForToken(outputBytes, "UPRIGHTTEXT");

        matrices.Should().NotBeEmpty("overlay text must be drawn into the PDF");
        foreach (var m in matrices)
        {
            // Effective CTM * TextMatrix must have positive horizontal & vertical scale (never mirrored!)
            m.Get(Matrix.I11).Should().BeGreaterThan(0, "text must not be horizontally mirrored");
            m.Get(Matrix.I22).Should().BeGreaterThan(0, "text must not be vertically mirrored/upside-down");
            // Top-left Y=150 on 792pt page => PDF bottom-left baseline Y=642
            m.Get(Matrix.I32).Should().BeApproximately(642f, 2.0f, "text baseline Y must sit at exact upright coordinate");
        }
    }

    [Fact]
    public void PrintApplicationForm_RendersOfficialReceiptBox_FromOfficialReceiptsEvenWithNewerUnpaidOp()
    {
        var printingService = new FormPrintingService();
        var applicantId = Guid.NewGuid();
        var paidOpId = Guid.NewGuid();
        var soaId = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-OR-VERIFY-109",
            ReferenceNumber = "REF-OR-VERIFY-109",
            SubmissionMode = SubmissionMode.Single,
            CreatedAt = new DateTime(2026, 12, 1, 8, 0, 0, DateTimeKind.Utc),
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
                            Code = "NTC_1_09",
                            Name = "PERMITS TO FIXED AND LAND MOBILE STATIONS",
                            ServiceCategory = new ServiceCategory { Name = "Permits" }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.New,
                            Description = "Permit to Purchase (Private)"
                        },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "CLARA",
                            LastName = "VILLANUEVA",
                            Address = "Quezon City",
                            ContactNumber = "09175551234",
                            EmailAddress = "clara@example.com"
                        }
                    }
                }
            },
            StatementsOfAccount = new List<StatementOfAccount>
            {
                new() { Id = soaId, ApplicantId = null, TotalAmount = 1480m }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                // Older paid OP without OfficialReceiptNumber stamped directly on OP
                new()
                {
                    Id = paidOpId,
                    StatementOfAccountId = soaId,
                    Status = OpStatus.Paid,
                    AmountDue = 1480m,
                    AmountReceived = 1480m,
                    PaidAt = new DateTime(2026, 12, 1, 9, 0, 0, DateTimeKind.Utc),
                    CreatedAt = new DateTime(2026, 12, 1, 8, 30, 0, DateTimeKind.Utc)
                },
                // Newer unpaid OP that previously shadowed the paid OP and caused BuildPayment to return null
                new()
                {
                    Id = Guid.NewGuid(),
                    StatementOfAccountId = soaId,
                    Status = OpStatus.Billed,
                    AmountDue = 500m,
                    CreatedAt = new DateTime(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc)
                }
            }
        };

        var officialReceipts = new List<OfficialReceipt>
        {
            new()
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                OrderOfPaymentId = paidOpId,
                OfficialReceiptNumber = "OR-2026-998877",
                Amount = 1480m,
                Status = ReceiptStatus.Issued,
                IssuedAt = new DateTime(2026, 12, 1, 9, 5, 0, DateTimeKind.Utc),
                IssuedByUser = new User { FirstName = "ELENA", LastName = "CASHIER" }
            }
        };

        var (pdfBytes, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app, printingService, applicantId, officialReceipts);
        var extracted = ExtractAllTextFromPdf(pdfBytes);

        extracted.Should().Contain("OR-2026-998877", "Official Receipt number must appear in the OR section");
        extracted.Should().Contain("1,480.00", "Official Receipt amount must appear in the OR section");
        extracted.Should().Contain("ELENA CASHIER", "Collecting officer name must appear in the OR section");
    }

    [Fact]
    public void ApplicationFormPrintMapper_ResolvesOptionLabels_UnwrapsJsonArrays_AndHumanizesTokens()
    {
        var applicantId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-HUMAN-111",
            ReferenceNumber = "REF-HUMAN-111",
            SubmissionMode = SubmissionMode.Single,
            CreatedAt = new DateTime(2026, 12, 1, 8, 0, 0, DateTimeKind.Utc),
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
                            Code = "NTC_1_11",
                            Name = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS",
                            ServiceCategory = new ServiceCategory { Name = "Licenses" }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Type = ServiceVariantType.Modification,
                            Description = "Radio Station License Modification"
                        },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "MARCO",
                            LastName = "REYES",
                            Address = "Makati City",
                            ContactNumber = "09170001111",
                            EmailAddress = "marco@example.com"
                        },
                        FormSubmission = new FormSubmission
                        {
                            FieldValues = new List<FormFieldValue>
                            {
                                // Dropdown whose stored value is a machine key mapped to a human label in ValidationRules
                                new()
                                {
                                    CustomLabel = "Modification Reason",
                                    Value = "change_station_loc",
                                    Field = new Field
                                    {
                                        FieldType = "dropdown",
                                        Label = "Modification Reason",
                                        ValidationRules = "{\"options\":[{\"value\":\"change_station_loc\",\"label\":\"Change of Station Location\"}]}"
                                    }
                                },
                                // Multi-select JSON array stored in serviceArea
                                new()
                                {
                                    CustomLabel = "Points of Comm / Service Area",
                                    Value = "[\"Metro Manila\",\"Region IV-A\"]",
                                    Field = new Field { FieldType = "checkbox_group", Label = "Service Area" }
                                },
                                // File upload whose label happens to contain "location" — must NOT be selected as text
                                new()
                                {
                                    CustomLabel = "Station Location Sketch",
                                    Value = "/api/v2/storage/files/11111111-1111-1111-1111-111111111111",
                                    Field = new Field { FieldType = "file", Label = "Station Location Sketch" }
                                }
                            }
                        }
                    }
                }
            }
        };

        var mapped = ApplicationFormPrintMapper.MapToNtc111(app, applicantId);
        mapped.ModificationReason.Should().Be("Change of Station Location");
        mapped.Stations.Should().NotBeEmpty();
        mapped.Stations[0].PointsOfCommServiceArea.Should().Be("Metro Manila, Region IV-A");
        mapped.Stations[0].ExactLocation.Should().NotContain("/api/v2/storage/files/");
    }

    private static List<Matrix> ExtractTextMatricesForToken(byte[] pdfBytes, string token)
    {
        var listener = new TokenMatrixListener(token);
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        var processor = new PdfCanvasProcessor(listener);
        processor.ProcessPageContent(pdfDoc.GetPage(1));
        return listener.Matrices;
    }

    private sealed class TokenMatrixListener : IEventListener
    {
        private readonly string _token;
        public List<Matrix> Matrices { get; } = new();

        public TokenMatrixListener(string token)
        {
            _token = token;
        }

        public void EventOccurred(IEventData data, EventType type)
        {
            if (type == EventType.RENDER_TEXT && data is TextRenderInfo textInfo)
            {
                var text = textInfo.GetText();
                if (!string.IsNullOrEmpty(text) && text.Contains(_token, StringComparison.OrdinalIgnoreCase))
                {
                    Matrices.Add(textInfo.GetTextMatrix());
                }
            }
        }

        public ICollection<EventType> GetSupportedEvents() => new[] { EventType.RENDER_TEXT };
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
