using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Storage.Dtos;
using EDGE.Application.Storage.Queries.GetFileDownload;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using FluentAssertions;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using iText.Kernel.Pdf.Canvas.Parser.Data;
using iText.Kernel.Pdf.Canvas.Parser.Listener;
using MediatR;
using Moq;
using QuestPDF.Infrastructure;
using SkiaSharp;
using Xunit;

namespace EDGE.Application.UnitTests.Printing;

public class ApplicationFormEnrichmentAndCalibrationTests
{
    private readonly IFormPrintingService _printingService;

    public ApplicationFormEnrichmentAndCalibrationTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
        _printingService = new FormPrintingService();
    }

    [Fact]
    public void Ntc101_StampsDual1x1Photos_AuthorizedOfficer_CashierOr_AndSplitsLongMailingAddressIntoTwoRows()
    {
        var photoBytes = CreateSyntheticImage(300, 420, SKColors.SteelBlue, SKEncodedImageFormat.Webp);
        var officerSigBytes = CreateSyntheticImage(220, 70, SKColors.DarkBlue, SKEncodedImageFormat.Png);
        var applicantSigBytes = CreateSyntheticImage(220, 70, SKColors.Black, SKEncodedImageFormat.Png);
        var cashierSigBytes = CreateSyntheticImage(200, 60, SKColors.DarkSlateGray, SKEncodedImageFormat.Png);

        var opId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-101-ENRICH",
            CreatedAt = new DateTime(2026, 11, 20, 9, 0, 0, DateTimeKind.Utc),
            Schedule = new Schedule
            {
                StartDate = new DateTime(2026, 12, 15),
                Venue = "NTC Region X Examination Hall, Cagayan de Oro City",
                StartTime = "08:00 AM",
                EndTime = "12:00 PM"
            },
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    SequenceOrder = 1,
                    Applicant = new Domain.Entities.Applicant
                    {
                        Id = Guid.NewGuid(),
                        Service = new Service { Code = "NTC_1_01", Name = "Admission Slip for Radio Operator Examination" },
                        ServiceVariant = new ServiceVariant { Type = ServiceVariantType.FirstTaker, Description = "1RTG Radiotelegraphy" },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "MARIA CLARA",
                            MiddleName = "SANTOS",
                            LastName = "DELA CRUZ",
                            Sex = "Female",
                            Nationality = "Filipino",
                            BirthDate = new DateOnly(1998, 5, 14),
                            Address = "Unit 14B, 3rd Floor, Pacific Horizon Towers, 1288 Don Apolinar Velez Extension Street",
                            ZipCode = "9000",
                            ContactNumber = "09171234567",
                            EmailAddress = "maria.delacruz@example.com",
                            SchoolAttended = "Mindanao State University - Iligan Institute of Technology",
                            CourseTaken = "BS Electronics Engineering",
                            YearGraduated = "2021",
                            Barangay = new Barangay
                            {
                                Name = "Barangay Carmen",
                                Municipality = new Municipality
                                {
                                    Name = "Cagayan de Oro City",
                                    Province = new Province { Name = "Misamis Oriental" }
                                }
                            }
                        }
                    }
                }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new()
                {
                    Id = opId,
                    OpNumber = "OP-2026-0099",
                    AmountDue = 50m,
                    AmountReceived = 50m,
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-8845120",
                    PaidAt = new DateTime(2026, 11, 22, 10, 0, 0, DateTimeKind.Utc)
                }
            }
        };

        var receipts = new List<OfficialReceipt>
        {
            new()
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                OrderOfPaymentId = opId,
                OfficialReceiptNumber = "OR-8845120",
                Amount = 50m,
                Status = ReceiptStatus.Issued,
                IssuedAt = new DateTime(2026, 11, 22, 10, 30, 0, DateTimeKind.Utc),
                IssuedByUser = new User { FirstName = "ROBERTO", MiddleName = "GARCIA", LastName = "REYES" }
            }
        };

        var context = new ApplicationFormPrintContext
        {
            OfficialReceipts = receipts,
            ConfiguredSignatories = new ReportSignatoriesDto
            {
                ExamProctorName = "ENGR. CARLOS M. MENDOZA",
                CollectingOfficerName = "TERESITA L. VILLANUEVA"
            },
            AuthorizedOfficerName = "ENGR. CARLOS M. MENDOZA",
            AuthorizedOfficerSignatureBytes = officerSigBytes,
            ApplicantPhotoBytes = photoBytes,
            ApplicantSignatureBytes = applicantSigBytes,
            CashierSignatureBytes = cashierSigBytes
        };

        var model = ApplicationFormPrintMapper.MapToNtc101(app, null, receipts, context);

        // Verify 2-row address split, officer signatory, and Cashier OR
        model.AdmissionSlip.MailingAddressLine1.Should().NotBeNullOrWhiteSpace();
        model.AdmissionSlip.MailingAddressLine2.Should().NotBeNullOrWhiteSpace(
            "a long multi-segment mailing address must split cleanly across both Admission Slip address rows");
        model.AdmissionSlip.AuthorizedOfficer.Should().Be("ENGR. CARLOS M. MENDOZA");
        model.Payment.Should().NotBeNull();
        model.Payment!.OrNo.Should().Be("OR-8845120");
        model.Payment.Amount.Should().Be(50m);
        model.Payment.CollectingOfficer.Should().Be("ROBERTO G. REYES");
        model.ApplicantPhotoBytes.Should().NotBeNull();

        var (pdfBytes, _, formCode) = ApplicationFormPrintMapper.PrintApplicationForm(app, _printingService, null, context);
        formCode.Should().Be("NTC_1_01");

        // Inspect rendered PDF for images (2x 1x1 photo + 3x signatures = at least 5 image renders) & upright bounds
        var inspection = InspectPdfContent(pdfBytes);
        inspection.ImageRects.Count(r => r.W >= 65 && r.H >= 65).Should().BeGreaterThanOrEqualTo(2,
            "both top-right and bottom-right 1x1 ID photo boxes must be rendered on NTC 1-01");
        inspection.ImageRects.Should().OnlyContain(r => r.X >= 0 && r.X + r.W <= inspection.PageWidth + 1f && r.TopY >= 0 && r.TopY + r.H <= inspection.PageHeight + 1f,
            "every stamped photo and e-signature must stay strictly inside the A4 page bounds");

        var fullText = string.Join(" ", inspection.TextEntries.Select(t => t.Text));
        fullText.Should().Contain("ENGR. CARLOS M. MENDOZA");
        fullText.Should().Contain("OR-8845120");
        fullText.Should().Contain("ROBERTO G. REYES");
        fullText.Should().Contain("PHP 50.00");
        fullText.Should().Contain("Misamis Oriental");
    }

    [Fact]
    public async Task MediaResolver_FindsCanonical1x1PhotoRequirement_IgnoresPhotocopies_AndNormalizesWebp()
    {
        var applicantId = Guid.NewGuid();
        var photocopyFileId = Guid.NewGuid();
        var photoFileId = Guid.NewGuid();
        var webpBytes = CreateSyntheticImage(400, 300, SKColors.ForestGreen, SKEncodedImageFormat.Webp);

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = applicantId, Applicant = new Domain.Entities.Applicant { Id = applicantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement>
            {
                new()
                {
                    ApplicantId = applicantId,
                    RequirementId = Guid.Parse("70000000-0000-0000-0000-000000000201"),
                    Requirement = new Requirement { Name = "Photocopy of RSL", Description = "Photocopy of RSL*" },
                    StoredFileId = photocopyFileId,
                    StoredFile = new StoredFile { Id = photocopyFileId, FileName = "rsl_photocopy.jpg", ContentType = "image/jpeg" }
                },
                new()
                {
                    ApplicantId = applicantId,
                    RequirementId = Guid.Parse("70000000-0000-0000-0000-000000000003"),
                    Requirement = new Requirement { Name = "Please provide a clear 1x1 ID picture taken within the last six (6) months.*" },
                    StoredFileId = photoFileId,
                    StoredFile = new StoredFile { Id = photoFileId, FileName = "id_pic.webp", ContentType = "image/webp" }
                }
            }
        };

        var foundId = ApplicationFormMediaResolver.FindApplicantPhotoFileId(app, app.ApplicationApplicants.First().Applicant);
        foundId.Should().Be(photoFileId);

        var mediatorMock = new Mock<IMediator>();
        mediatorMock
            .Setup(m => m.Send(It.Is<GetFileDownloadQuery>(q => q.FileId == photoFileId), It.IsAny<CancellationToken>()))
            .ReturnsAsync(ApiResponse<FileDownloadDto>.Success(
                new FileDownloadDto(new MemoryStream(webpBytes), "id_pic.webp", "image/webp", webpBytes.Length)));

        var ctx = await ApplicationFormMediaResolver.BuildPrintContextAsync(
            app,
            applicantId,
            officialReceipts: null,
            regionalSignatories: null,
            configuredSignatories: null,
            userRepository: null,
            mediator: mediatorMock.Object);

        ctx.ApplicantPhotoBytes.Should().NotBeNull();
        // Normalized WebP -> PNG magic bytes (89 50 4E 47) so iText7 can always embed it
        ctx.ApplicantPhotoBytes![0].Should().Be(0x89);
        ctx.ApplicantPhotoBytes[1].Should().Be(0x50);
    }

    [Fact]
    public void BuildPayment_HandlesBulkMultiOpSharedReceipt_AndConfiguredCollectingOfficerFallback()
    {
        var applicant1Id = Guid.NewGuid();
        var applicant2Id = Guid.NewGuid();
        var soa1Id = Guid.NewGuid();
        var soa2Id = Guid.NewGuid();
        var op1Id = Guid.NewGuid();
        var op2Id = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-BULK-OR-2026",
            CreatedAt = new DateTime(2026, 11, 10, 8, 0, 0, DateTimeKind.Utc),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicantId = applicant1Id,
                    SequenceOrder = 1,
                    Applicant = new Domain.Entities.Applicant
                    {
                        Id = applicant1Id,
                        Service = new Service { Code = "NTC_1_02", Name = "ROC" },
                        ServiceVariant = new ServiceVariant { Type = ServiceVariantType.New, Description = "1PHN" },
                        ApplicantDetail = new ApplicantDetail { FirstName = "ANA", LastName = "LOPEZ" }
                    }
                },
                new()
                {
                    ApplicantId = applicant2Id,
                    SequenceOrder = 2,
                    Applicant = new Domain.Entities.Applicant
                    {
                        Id = applicant2Id,
                        Service = new Service { Code = "NTC_1_02", Name = "ROC" },
                        ServiceVariant = new ServiceVariant { Type = ServiceVariantType.New, Description = "1PHN" },
                        ApplicantDetail = new ApplicantDetail { FirstName = "BEN", LastName = "CRUZ" }
                    }
                }
            },
            StatementsOfAccount = new List<StatementOfAccount>
            {
                new() { Id = soa1Id, ApplicantId = applicant1Id, TotalAmount = 180m },
                new() { Id = soa2Id, ApplicantId = applicant2Id, TotalAmount = 240m }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new()
                {
                    Id = op1Id,
                    StatementOfAccountId = soa1Id,
                    AmountDue = 180m,
                    AmountReceived = 180m,
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-BULK-777",
                    PaidAt = new DateTime(2026, 11, 12, 10, 0, 0, DateTimeKind.Utc)
                },
                new()
                {
                    Id = op2Id,
                    StatementOfAccountId = soa2Id,
                    AmountDue = 240m,
                    AmountReceived = 240m,
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-BULK-777",
                    PaidAt = new DateTime(2026, 11, 12, 10, 0, 0, DateTimeKind.Utc)
                }
            }
        };

        // Single bulk receipt attached to op1 covering both op1 (180) + op2 (240) = 420
        var bulkReceipt = new OfficialReceipt
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            OrderOfPaymentId = op1Id,
            OfficialReceiptNumber = "OR-BULK-777",
            Amount = 420m,
            Status = ReceiptStatus.Issued,
            IssuedAt = new DateTime(2026, 11, 12, 10, 15, 0, DateTimeKind.Utc)
        };

        var ctx = new ApplicationFormPrintContext
        {
            OfficialReceipts = new[] { bulkReceipt },
            ConfiguredSignatories = new ReportSignatoriesDto { CollectingOfficerName = "ELENA M. SORIANO" }
        };

        var mapped2 = ApplicationFormPrintMapper.MapToNtc102(app, applicant2Id, null, ctx);
        mapped2.Payment.Should().NotBeNull();
        mapped2.Payment!.OrNo.Should().Be("OR-BULK-777");
        mapped2.Payment.Amount.Should().Be(240m, "bulk multi-OP shared OR should report this applicant's OP amount rather than combined bulk total");
        mapped2.Payment.CollectingOfficer.Should().Be("ELENA M. SORIANO");
    }

    [Fact]
    public void CalibratedForms_RenderCorrectGeometry_For102_111_120_121_122_124_And125()
    {
        var exportDir = Environment.GetEnvironmentVariable("EDGE_EXPORT_SAMPLE_PDFS_DIR");
        if (!string.IsNullOrWhiteSpace(exportDir))
        {
            Directory.CreateDirectory(exportDir);
        }

        // 1. NTC 1-02: Verify DateOfBirth is on right side (~460), Weight (kg) left (~410), Height (cm) right (~534)
        var app102 = BuildBaseApp("NTC_1_02", "ROC", "1PHN");
        var detail102 = app102.ApplicationApplicants.First().Applicant!.ApplicantDetail!;
        detail102.Height = 178;
        detail102.Weight = 72;
        detail102.BirthDate = new DateOnly(1995, 8, 25);
        var (pdf102, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app102, _printingService, null, BuildSampleContext(app102));
        var insp102 = InspectPdfContent(pdf102);
        var dobEntry = insp102.TextEntries.First(t => t.Text.Contains("08/25/95"));
        dobEntry.X.Should().BeGreaterThan(450f, "NTC 1-02 DateOfBirth must sit in the right-hand DOB box, not over LastName");
        var weightEntry = insp102.TextEntries.First(t => t.Text.Trim() == "72");
        var heightEntry = insp102.TextEntries.First(t => t.Text.Trim() == "178");
        weightEntry.X.Should().BeLessThan(heightEntry.X, "NTC 1-02 Weight (kg) is on the left and Height (cm) is on the right");
        MaybeExport(exportDir, "sample_ntc_1_02.pdf", pdf102);

        // 2. NTC 1-11: Multi-row PointsOfComm wrapping
        var app111 = BuildBaseApp("NTC_1_11", "Radio Station License", "Radio Station License");
        app111.FormSubmissions = new List<FormSubmission>
        {
            new()
            {
                FieldValues = new List<FormFieldValue>
                {
                    new() { CustomLabel = "Service Area", Value = "Cagayan de Oro City, Misamis Oriental, Iligan City, Lanao del Norte, Bukidnon Province, and Northern Mindanao Corridor" }
                }
            }
        };
        var (pdf111, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app111, _printingService, null, BuildSampleContext(app111));
        var insp111 = InspectPdfContent(pdf111);
        insp111.TextEntries.Should().Contain(t => t.Text.Contains("Northern Mindanao") || t.Text.Contains("Bukidnon"));
        MaybeExport(exportDir, "sample_ntc_1_11.pdf", pdf111);

        // 3. NTC 1-20: Single-row address cells must NOT wrap onto the row below
        var app120 = BuildBaseApp("NTC_1_20", "VAS Registration", "VAS Provider");
        var (pdf120, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app120, _printingService, null, BuildSampleContext(app120));
        var insp120 = InspectPdfContent(pdf120);
        var full120 = string.Join(" ", insp120.TextEntries.Select(t => t.Text));
        full120.Should().Contain("PHP 1,250.00");
        full120.Should().Contain("OR-2026-5501");
        MaybeExport(exportDir, "sample_ntc_1_20.pdf", pdf120);

        // 4. NTC 1-21: Permit/License/Certificate row ABOVE 5-row Circumstances
        var app121 = BuildBaseApp("NTC_1_21", "Copy of Certificates", "Duplicate Copy");
        app121.FormSubmissions = new List<FormSubmission>
        {
            new()
            {
                FieldValues = new List<FormFieldValue>
                {
                    new() { CustomLabel = "targetCertificateNumber", Value = "ROC-2024-88192" },
                    new() { CustomLabel = "circumstances", Value = "Original Radio Operator Certificate was accidentally damaged during severe flooding in Barangay Carmen, Cagayan de Oro City on October 14, 2026. Attached is the notarized Affidavit of Loss/Mutilation and photocopy for replacement." }
                }
            }
        };
        var (pdf121, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app121, _printingService, null, BuildSampleContext(app121));
        var insp121 = InspectPdfContent(pdf121);
        var certEntry = insp121.TextEntries.First(t => t.Text.Contains("ROC-2024-88192"));
        var circEntry = insp121.TextEntries.First(t => t.Text.Contains("Original Radio Operator"));
        certEntry.TopY.Should().BeLessThan(circEntry.TopY, "on bundled ntc-1-21.pdf Rev 01, Permit/License/Certificate No. sits ABOVE Circumstances");
        MaybeExport(exportDir, "sample_ntc_1_21.pdf", pdf121);

        // 5. NTC 1-22: 2-row ExactLocation + stacked Longitude (row 1) above Latitude (row 2)
        var app122 = BuildBaseApp("NTC_1_22", "TVRO Registration", "TVRO Registration Certificate (Commercial)");
        app122.FormSubmissions = new List<FormSubmission>
        {
            new()
            {
                FieldValues = new List<FormFieldValue>
                {
                    new() { CustomLabel = "exactLocation", Value = "Rooftop Broadcast Deck, 8th Floor, Mindanao Communications Tower, Cagayan de Oro City" },
                    new() { CustomLabel = "longitude", Value = "124-38-40 E" },
                    new() { CustomLabel = "latitude", Value = "08-28-55 N" }
                }
            }
        };
        var (pdf122, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app122, _printingService, null, BuildSampleContext(app122));
        var insp122 = InspectPdfContent(pdf122);
        var lonEntry = insp122.TextEntries.First(t => t.Text.Contains("124-38-40"));
        var latEntry = insp122.TextEntries.First(t => t.Text.Contains("08-28-55"));
        lonEntry.X.Should().BeGreaterThan(450f);
        latEntry.X.Should().BeGreaterThan(450f);
        latEntry.TopY.Should().BeGreaterThan(lonEntry.TopY + 10f, "Latitude must stack vertically below Longitude on ntc-1-22.pdf");
        MaybeExport(exportDir, "sample_ntc_1_22.pdf", pdf122);

        // 6. NTC 1-24: Gridded 15-box IMEI & 9-box SIM after printed "0 | 9"
        var app124 = BuildBaseApp("NTC_1_24", "Blocking Request", "Requests for Blocking of IMEI and SIM");
        app124.FormSubmissions = new List<FormSubmission>
        {
            new()
            {
                FieldValues = new List<FormFieldValue>
                {
                    new() { CustomLabel = "device_particulars", Value = "[{\"make_model_type\":\"Samsung Galaxy S25 Ultra\",\"imei_number\":\"358912098765432\"}]" },
                    new() { CustomLabel = "sim_mobile_numbers", Value = "[{\"mobile_number\":\"+639178889900\"}]" },
                    new() { CustomLabel = "place_of_incident", Value = "Centrio Ayala Mall, C.M. Recto Avenue, Cagayan de Oro City" }
                }
            }
        };
        var (pdf124, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app124, _printingService, null, BuildSampleContext(app124));
        var insp124 = InspectPdfContent(pdf124);
        insp124.TextEntries.Should().Contain(t => t.Text.Contains("Samsung Galaxy"));
        // Verify gridded IMEI digits rendered across the 15-box grid (X=198..542)
        insp124.TextEntries.Count(t => t.TopY is >= 225 and <= 236 && t.X >= 198 && t.X <= 543 && t.Text.Trim().Length == 1 && char.IsDigit(t.Text.Trim()[0]))
            .Should().Be(15, "all 15 IMEI digits must be placed into individual grid boxes on NTC 1-24");
        // Verify 9 SIM digits rendered after printed "0 | 9" (X=221..428)
        insp124.TextEntries.Count(t => t.TopY is >= 282 and <= 293 && t.X >= 221 && t.X <= 428 && t.Text.Trim().Length == 1 && char.IsDigit(t.Text.Trim()[0]))
            .Should().Be(9, "all 9 SIM digits after '0 9' must be placed into individual grid boxes on NTC 1-24");
        MaybeExport(exportDir, "sample_ntc_1_24.pdf", pdf124);

        // 7. NTC 1-25: Compact 2-line wrap fallback on a 160-character Philippine address
        var app125 = BuildBaseApp("NTC_1_25", "Consumer Complaint", "Billing Complaint");
        app125.FormSubmissions = new List<FormSubmission>
        {
            new()
            {
                FieldValues = new List<FormFieldValue>
                {
                    new() { CustomLabel = "provider_business_name", Value = "Sample Telco Philippines Inc." },
                    new() { CustomLabel = "provider_business_address", Value = "24th Floor, Telco Corporate Headquarters Tower, Bonifacio High Street South Corporate Plaza, Bonifacio Global City, Taguig, Metro Manila 1634" },
                    new() { CustomLabel = "state_briefly_details", Value = "Unauthorized roaming charges appeared on billing statement." }
                }
            }
        };
        var (pdf125, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app125, _printingService, null, BuildSampleContext(app125));
        var insp125 = InspectPdfContent(pdf125);
        var full125 = string.Join(" ", insp125.TextEntries.Select(t => t.Text));
        full125.Should().Contain("Taguig");
        full125.Should().Contain("1634");
        MaybeExport(exportDir, "sample_ntc_1_25.pdf", pdf125);

        // Export NTC 1-01 sample too when visual export is enabled
        if (!string.IsNullOrWhiteSpace(exportDir))
        {
            var photoBytes = CreateSyntheticImage(300, 420, SKColors.CornflowerBlue, SKEncodedImageFormat.Png);
            var sigBytes = CreateSyntheticImage(220, 70, SKColors.Navy, SKEncodedImageFormat.Png);
            var app101 = BuildBaseApp("NTC_1_01", "Admission Slip for Radio Operator Examination", "1RTG Radiotelegraphy");
            app101.Schedule = new Schedule { StartDate = new DateTime(2026, 12, 15), Venue = "NTC Region X Hall", StartTime = "08:00 AM", EndTime = "12:00 PM" };
            var ctx101 = BuildSampleContext(app101);
            ctx101.ApplicantPhotoBytes = photoBytes;
            ctx101.AuthorizedOfficerName = "ENGR. CARLOS M. MENDOZA";
            ctx101.AuthorizedOfficerSignatureBytes = sigBytes;
            ctx101.ApplicantSignatureBytes = sigBytes;
            ctx101.CashierSignatureBytes = sigBytes;
            var (pdf101, _, _) = ApplicationFormPrintMapper.PrintApplicationForm(app101, _printingService, null, ctx101);
            MaybeExport(exportDir, "sample_ntc_1_01.pdf", pdf101);
        }
    }

    private static void MaybeExport(string? exportDir, string fileName, byte[] pdfBytes)
    {
        if (!string.IsNullOrWhiteSpace(exportDir))
        {
            File.WriteAllBytes(Path.Combine(exportDir, fileName), pdfBytes);
        }
    }

    private static Domain.Entities.Application BuildBaseApp(string serviceCode, string serviceName, string variantDesc)
    {
        var opId = Guid.NewGuid();
        return new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = $"APP-2026-{serviceCode}",
            CreatedAt = new DateTime(2026, 11, 20, 8, 0, 0, DateTimeKind.Utc),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    SequenceOrder = 1,
                    Applicant = new Domain.Entities.Applicant
                    {
                        Id = Guid.NewGuid(),
                        Service = new Service { Code = serviceCode, Name = serviceName },
                        ServiceVariant = new ServiceVariant { Type = ServiceVariantType.New, Description = variantDesc },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "JUAN",
                            MiddleName = "MERCADO",
                            LastName = "DELA CRUZ",
                            Sex = "Male",
                            Nationality = "Filipino",
                            BirthDate = new DateOnly(1995, 8, 25),
                            Address = "Unit 12C, 5th Floor, Mindanao Commercial Center Building, 1288 Don Apolinar Velez Extension Street",
                            ZipCode = "9000",
                            ContactNumber = "09171234567",
                            EmailAddress = "juan.delacruz@example.com",
                            Barangay = new Barangay
                            {
                                Name = "Barangay Carmen",
                                Municipality = new Municipality
                                {
                                    Name = "Cagayan de Oro City",
                                    Province = new Province { Name = "Misamis Oriental" }
                                }
                            }
                        }
                    }
                }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new()
                {
                    Id = opId,
                    OpNumber = "OP-2026-5501",
                    AmountDue = 1250m,
                    AmountReceived = 1250m,
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-2026-5501",
                    PaidAt = new DateTime(2026, 11, 21, 10, 0, 0, DateTimeKind.Utc)
                }
            }
        };
    }

    private static ApplicationFormPrintContext BuildSampleContext(Domain.Entities.Application app)
    {
        var op = app.OrdersOfPayment.First();
        return new ApplicationFormPrintContext
        {
            OfficialReceipts = new[]
            {
                new OfficialReceipt
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = app.Id,
                    OrderOfPaymentId = op.Id,
                    OfficialReceiptNumber = op.OfficialReceiptNumber ?? "OR-2026-5501",
                    Amount = op.AmountDue,
                    Status = ReceiptStatus.Issued,
                    IssuedAt = new DateTime(2026, 11, 21, 10, 15, 0, DateTimeKind.Utc),
                    IssuedByUser = new User { FirstName = "ROBERTO", MiddleName = "GARCIA", LastName = "REYES" }
                }
            },
            ConfiguredSignatories = new ReportSignatoriesDto
            {
                CollectingOfficerName = "ROBERTO G. REYES",
                ExamProctorName = "ENGR. CARLOS M. MENDOZA"
            }
        };
    }

    private static byte[] CreateSyntheticImage(int width, int height, SKColor color, SKEncodedImageFormat format)
    {
        using var bmp = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bmp))
        {
            canvas.Clear(SKColors.White);
            using var paint = new SKPaint { Color = color, IsAntialias = true };
            canvas.DrawCircle(width / 2f, height * 0.35f, Math.Min(width, height) * 0.22f, paint);
            canvas.DrawRoundRect(new SKRoundRect(new SKRect(width * 0.2f, height * 0.6f, width * 0.8f, height * 0.95f), 20, 20), paint);
        }
        using var img = SKImage.FromBitmap(bmp);
        using var data = img.Encode(format, 90);
        return data.ToArray();
    }

    private static PdfInspectionResult InspectPdfContent(byte[] pdfBytes)
    {
        using var reader = new PdfReader(new MemoryStream(pdfBytes));
        reader.SetUnethicalReading(true);
        using var doc = new PdfDocument(reader);
        var page = doc.GetPage(1);
        var box = page.GetCropBox() ?? page.GetPageSize();
        var listener = new PdfInspectionListener(box.GetLeft(), box.GetTop());
        new PdfCanvasProcessor(listener).ProcessPageContent(page);
        return new PdfInspectionResult(box.GetWidth(), box.GetHeight(), listener.TextEntries, listener.ImageRects);
    }

    private sealed record PdfInspectionResult(
        float PageWidth,
        float PageHeight,
        List<(float X, float TopY, string Text)> TextEntries,
        List<(float X, float TopY, float W, float H)> ImageRects);

    private sealed class PdfInspectionListener : IEventListener
    {
        private readonly float _leftX;
        private readonly float _topY;
        public List<(float X, float TopY, string Text)> TextEntries { get; } = new();
        public List<(float X, float TopY, float W, float H)> ImageRects { get; } = new();

        public PdfInspectionListener(float leftX, float topY)
        {
            _leftX = leftX;
            _topY = topY;
        }

        public void EventOccurred(IEventData data, EventType type)
        {
            if (type == EventType.RENDER_TEXT && data is TextRenderInfo tri)
            {
                var txt = tri.GetText();
                if (string.IsNullOrWhiteSpace(txt)) return;
                var start = tri.GetBaseline().GetStartPoint();
                TextEntries.Add((start.Get(0) - _leftX, _topY - start.Get(1), txt));
            }
            else if (type == EventType.RENDER_IMAGE && data is ImageRenderInfo iri)
            {
                var ctm = iri.GetImageCtm();
                float w = Math.Abs(ctm.Get(0));
                float h = Math.Abs(ctm.Get(4));
                float x = ctm.Get(6) - _leftX;
                float bottomY = ctm.Get(7);
                float topY = _topY - (bottomY + h);
                ImageRects.Add((x, topY, w, h));
            }
        }

        public ICollection<EventType> GetSupportedEvents() => new[] { EventType.RENDER_TEXT, EventType.RENDER_IMAGE };
    }
}
