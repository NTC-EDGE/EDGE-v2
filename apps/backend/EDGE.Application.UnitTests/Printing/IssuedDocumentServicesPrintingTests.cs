using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.AcroForm;
using EDGE.Infrastructure.Printing.Services.Templates;
using iText.Forms;
using iText.Kernel.Pdf;
using Xunit;
using Xunit.Abstractions;

namespace EDGE.Application.UnitTests.Printing;

public class IssuedDocumentServicesPrintingTests
{
    private readonly ITestOutputHelper _output;

    public IssuedDocumentServicesPrintingTests(ITestOutputHelper output)
    {
        _output = output;
        QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;
    }

    [Fact]
    public async Task ExamAdmissionSlip_FillsAndProducesValidPdf()
    {
        // 1. Arrange Provider & Model
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        var templateResource = await provider.GetTemplateResourceAsync("Service-1-Admission-Slip.pdf");
        Assert.NotNull(templateResource);

        using var ms = new MemoryStream();
        await templateResource.Stream.CopyToAsync(ms);
        var templateBytes = ms.ToArray();

        var model = new IssuedDocumentModel
        {
            TemplateName = "Service-1-Admission-Slip.pdf",
            DocumentType = "Admission Slip",
            DocumentTitle = "EXAMINATION ADMISSION SLIP",
            LicenseeName = "JUAN DELA CRUZ",
            Address = "123 Mabini St., Quezon City",
            RegionalOffice = "National Capital Region",
            Exam = "COMMERCIAL RADIO OPERATOR EXAMINATION",
            ExamVenue = "NTC Central Office Hall A",
            ExamDate = "11/15/2026",
            ExamTime = "08:30 AM",
            ExamElements = "Elements 1, 2, 3, 4",
            Others = "First Time Examinee",
            AmountPaid = 250.00m,
            OfficialReceiptNumber = "OR-1002345",
            OrDate = "10/16/2026",
            SignatoryName = "DIR. ENGR. JUANITA SANTOS",
            EvaluatorName = "Engr. Pedro Reyes",
            QrVerificationCode = "NTC-VERIFY-EXAM-1002345"
        };

        // 2. Act: Fill template
        var filledBytes = IssuedDocumentAcroFormFiller.Fill(templateBytes, model);

        // 3. Assert
        Assert.NotNull(filledBytes);
        Assert.True(filledBytes.Length > 5000, "Filled Admission Slip PDF should be substantial in size");

        // Verify it is a valid PDF
        using var checkReader = new PdfReader(new MemoryStream(filledBytes));
        using var checkDoc = new PdfDocument(checkReader);
        Assert.Equal(1, checkDoc.GetNumberOfPages());

        _output.WriteLine($"Exam Admission Slip generated successfully: {filledBytes.Length} bytes.");
    }

    [Fact]
    public async Task ExamAdmissionSlip_WithApplicantPhotoAndQr_FillsSuccessfully()
    {
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        var templateResource = await provider.GetTemplateResourceAsync("Service-1-Admission-Slip.pdf");
        Assert.NotNull(templateResource);

        using var ms = new MemoryStream();
        await templateResource.Stream.CopyToAsync(ms);
        var templateBytes = ms.ToArray();

        // 1x1 test image bytes
        byte[] tinyPngBytes = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

        var model = new IssuedDocumentModel
        {
            TemplateName = "Service-1-Admission-Slip.pdf",
            DocumentType = "Admission Slip",
            DocumentTitle = "EXAMINATION ADMISSION SLIP",
            LicenseeName = "MARIA CLARA DE LOS SANTOS",
            Address = "Unit 401 Sunset Blvd, Cebu City",
            RegionalOffice = "Region VII",
            Exam = "RESTRICTED RADIOTELEPHONE OPERATOR CERTIFICATE (RROC)",
            ExamVenue = "NTC Regional Office VII Mandaue",
            ExamDate = "12/01/2026",
            ExamTime = "09:00 AM",
            AmountPaid = 250.00m,
            OfficialReceiptNumber = "OR-998877",
            SignatoryName = "DIR. ENGR. JUANITA SANTOS",
            QrVerificationCode = "NTC-VERIFY-EXAM-998877",
            ApplicantPhotoBytes = tinyPngBytes,
            ApplicantPhotoUrl = "https://cdn.edge.ntc.gov.ph/photos/maria.png"
        };

        var filledBytes = IssuedDocumentAcroFormFiller.Fill(templateBytes, model);

        Assert.NotNull(filledBytes);
        Assert.True(filledBytes.Length > 5000);

        using var checkReader = new PdfReader(new MemoryStream(filledBytes));
        using var checkDoc = new PdfDocument(checkReader);
        Assert.Equal(1, checkDoc.GetNumberOfPages());
    }

    [Fact]
    public async Task Accreditation_SupplierAndDealerPermits_FillsAndProducesValidPdf()
    {
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        var templates = new[]
        {
            "Service-15-Supplier-Accreditation.pdf",
            "Service-15-CPE-Dealers-Permit.pdf"
        };

        foreach (var templateName in templates)
        {
            var templateResource = await provider.GetTemplateResourceAsync(templateName);
            Assert.NotNull(templateResource);

            using var ms = new MemoryStream();
            await templateResource.Stream.CopyToAsync(ms);
            var templateBytes = ms.ToArray();

            var model = new IssuedDocumentModel
            {
                TemplateName = templateName,
                DocumentType = "Accreditation",
                DocumentTitle = "CERTIFICATE OF ACCREDITATION",
                LicenseeName = "ACME TELECOM CORP.",
                CompanyName = "ACME TELECOM CORP.",
                Address = "Unit 502 Cyber Tower, Ortigas Center, Pasig City",
                ContactNumber = "0917-123-4567",
                FaxNumber = "02-8888-9999",
                RegistrationNumber = "NTC-ACCR-2026-0042",
                PermitNumber = "NTC-ACCR-2026-0042",
                IssueDate = new DateTime(2026, 10, 16),
                ExpiryDate = new DateTime(2029, 10, 16),
                ValidityPeriod = "THREE (3) YEARS",
                RegionalOffice = "National Capital Region",
                SignatoryName = "DIR. ENGR. JUANITA SANTOS",
                AmountPaid = 3600.00m,
                OfficialReceiptNumber = "OR-883921",
                OrDate = "10/16/2026",
                OrBy = "SCO Maria Santos",
                QrVerificationCode = "NTC-VERIFY-ACCR-0042",
                Notes = "Subject to annual regulatory compliance inspection."
            };

            var filledBytes = IssuedDocumentAcroFormFiller.Fill(templateBytes, model);

            Assert.NotNull(filledBytes);
            Assert.True(filledBytes.Length > 5000);

            using var checkReader = new PdfReader(new MemoryStream(filledBytes));
            using var checkDoc = new PdfDocument(checkReader);
            Assert.Equal(1, checkDoc.GetNumberOfPages());

            _output.WriteLine($"Accreditation '{templateName}' generated successfully: {filledBytes.Length} bytes.");
        }
    }

    [Fact]
    public async Task Certificates_ROC_Amateur_WDN_Exemption_FillsAndProducesValidPdf()
    {
        var provider = new CloudflareR2PdfTemplateProvider(
            Microsoft.Extensions.Options.Options.Create(new EDGE.Infrastructure.Options.CloudflareR2Options()),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<CloudflareR2PdfTemplateProvider>.Instance,
            null);

        var templates = new[]
        {
            "Service-2-ROC.pdf",
            "Service-3-Amateur-License.pdf",
            "Service-16-Certificate-of-Registration-WDN.pdf",
            "Service-20-Certificate-Of-Exemption.pdf"
        };

        foreach (var templateName in templates)
        {
            var templateResource = await provider.GetTemplateResourceAsync(templateName);
            Assert.NotNull(templateResource);

            using var ms = new MemoryStream();
            await templateResource.Stream.CopyToAsync(ms);
            var templateBytes = ms.ToArray();

            var model = new IssuedDocumentModel
            {
                TemplateName = templateName,
                DocumentType = "Certificate",
                DocumentTitle = "CERTIFICATE OF REGISTRATION",
                LicenseeName = "MARIA CLARA DE LOS SANTOS",
                Address = "Barangay San Antonio, Pasig City",
                StationLocation = "Barangay San Antonio, Pasig City",
                RegistrationNumber = "NTC-WDN-2026-9901",
                PermitNumber = "NTC-WDN-2026-9901",
                CallSign = "4D1MC",
                StationClass = "Class A Amateur",
                Category = "Commercial",
                Citizenship = "Filipino",
                BirthDate = "05/12/1988",
                Sex = "Female",
                Height = "165 cm",
                Weight = "55 kg",
                Exam = "Radio Operator Examination",
                ExamDate = "09/20/2026",
                ExamVenue = "NTC NCR Exam Room",
                ExamRating = "88.5%",
                MakeTypeModel = "Ubiquiti UniFi AP 6 Pro / Cisco Catalyst",
                Quantity = "2",
                SerialNumber = "UB-990123, UB-990124",
                OtherEquipment = "Omni Antenna 5dBi, 5.8 GHz Band",
                AuthorizedEquipment = "Transceiver 100W",
                FrequencyRange = "5150 - 5850 MHz",
                PowerOutput = "200 mW",
                IssueDate = new DateTime(2026, 10, 16),
                ExpiryDate = new DateTime(2029, 10, 16),
                ValidityPeriod = "THREE (3) YEARS",
                RegionalOffice = "National Capital Region",
                SignatoryName = "DIR. ENGR. JUANITA SANTOS",
                EvaluatorName = "Engr. Pedro Reyes",
                AmountPaid = 1200.00m,
                OfficialReceiptNumber = "OR-772819",
                OrDate = "10/16/2026",
                OrBy = "SCO Maria Santos",
                QrVerificationCode = "NTC-VERIFY-CERT-9901",
                Notes = "Valid for registered locations only."
            };

            var filledBytes = IssuedDocumentAcroFormFiller.Fill(templateBytes, model);

            Assert.NotNull(filledBytes);
            Assert.True(filledBytes.Length > 5000);

            using var checkReader = new PdfReader(new MemoryStream(filledBytes));
            using var checkDoc = new PdfDocument(checkReader);
            Assert.Equal(1, checkDoc.GetNumberOfPages());

            _output.WriteLine($"Certificate '{templateName}' generated successfully: {filledBytes.Length} bytes.");
        }
    }

    [Fact]
    public void FormPrintingService_PrintIssuedDocument_ResolvesTemplateAndPrints()
    {
        var printingService = new FormPrintingService();

        // 1. Test Exam category
        var examModel = new IssuedDocumentModel
        {
            TemplateName = "Service-1-Admission-Slip.pdf",
            LicenseeName = "JUAN DELA CRUZ",
            Address = "Quezon City",
            Exam = "Commercial Radio Operator Examination",
            RegionalOffice = "NCR"
        };
        var examPdf = printingService.PrintIssuedDocument(examModel);
        Assert.NotNull(examPdf);
        Assert.True(examPdf.Length > 5000);

        // 2. Test Accreditation category
        var accrModel = new IssuedDocumentModel
        {
            TemplateName = "Service-15-Supplier-Accreditation.pdf",
            LicenseeName = "TEST SUPPLIER CORP.",
            Address = "Makati City",
            RegionalOffice = "NCR"
        };
        var accrPdf = printingService.PrintIssuedDocument(accrModel);
        Assert.NotNull(accrPdf);
        Assert.True(accrPdf.Length > 5000);

        // 3. Test Fallback (when template is empty or not found)
        var fallbackModel = new IssuedDocumentModel
        {
            TemplateName = "non-existent-template.pdf",
            LicenseeName = "FALLBACK USER"
        };
        var fallbackPdf = printingService.PrintIssuedDocument(fallbackModel);
        Assert.NotNull(fallbackPdf);
        Assert.True(fallbackPdf.Length > 1000);

        _output.WriteLine("FormPrintingService PrintIssuedDocument verified with template filling and QuestPDF fallback!");
    }

    [Fact]
    public void IssuedDocumentPrintMapper_CorrectlyMapsCategoriesAndDevices()
    {
        // Arrange application with registered devices in JSON repeater format
        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            DocumentType = "Certificate",
            FormNumber = "APP-2026-WDN-001",
            LicenseNumber = "NTC-WDN-001",
            IssueDate = new DateTime(2026, 10, 16),
            ExpiryDate = new DateTime(2029, 10, 16),
            IssuedByStaffName = "Engr. Director Santos",
            OriginalEvaluatorName = "Engr. Evaluator Ramos"
        };

        var service = new Service
        {
            Code = "NTC_1_16_WDN",
            Name = "Wireless Data Network (WDN) Registration",
            ServiceCategory = new ServiceCategory { Name = "Certificates" }
        };

        var applicant = new EDGE.Domain.Entities.Applicant
        {
            Service = service,
            ApplicantDetail = new ApplicantDetail
            {
                FirstName = "Juan",
                LastName = "Dela Cruz",
                Address = "123 Rizal St., Manila",
                Nationality = "Filipino",
                BirthDate = new DateOnly(1990, 1, 1),
                Sex = "Male"
            }
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-WDN-001",
            ReferenceNumber = "REF-2026-001",
            Office = "National Capital Region",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant { Applicant = applicant }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-123456",
                    PaidAt = new DateTime(2026, 10, 16),
                    AmountDue = 1500.00m
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue
                        {
                            CustomLabel = "Registered Devices",
                            Value = "[{\"make\": \"MikroTik\", \"model\": \"RouterBOARD 951Ui\", \"serialNumber\": \"MT-951-001\"}, {\"make\": \"Ubiquiti\", \"model\": \"Rocket M5\", \"serialNumber\": \"UB-M5-002\"}]"
                        }
                    }
                }
            }
        };

        // Act
        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app);

        // Assert
        Assert.Equal("Service-16-Certificate-of-Registration-WDN.pdf", mapped.TemplateName);
        Assert.Equal("Certificate", mapped.DocumentType);
        Assert.Equal("CERTIFICATE OF REGISTRATION", mapped.DocumentTitle);
        Assert.Equal("Juan Dela Cruz", mapped.LicenseeName);
        Assert.Equal("123 Rizal St., Manila", mapped.Address);
        Assert.Equal("MikroTik / Ubiquiti / RouterBOARD 951Ui / Rocket M5", mapped.MakeTypeModel);
        Assert.Equal("MT-951-001, UB-M5-002", mapped.SerialNumber);
        Assert.Equal("2", mapped.Quantity);
        Assert.Equal("OR-123456", mapped.OfficialReceiptNumber);
        Assert.Equal(1500.00m, mapped.AmountPaid);
        Assert.Equal("National Capital Region", mapped.RegionalOffice);
    }

    [Fact]
    public void IssuedDocumentPrintMapper_SanitizesJsonFormResponsesAndRoutesSeededServices()
    {
        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            DocumentType = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE",
            FormNumber = "NTC-R07-2026-FORM-5555",
            LicenseNumber = "NTC-R07-2026-LIC-5555",
            IssueDate = new DateTime(2026, 11, 1),
            ExpiryDate = new DateTime(2029, 11, 1),
            IssuedByStaffName = "DIR. ENGR. SANTOS"
        };

        var service = new Service
        {
            Code = "NTC_1_11",
            Name = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE",
            ServiceCategory = new ServiceCategory { Name = "Licenses" }
        };

        var applicant = new EDGE.Domain.Entities.Applicant
        {
            Service = service,
            ApplicantDetail = new ApplicantDetail
            {
                FirstName = "Pedro",
                LastName = "Reyes",
                Address = "456 Mango Ave., Cebu City"
            }
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-FLM-001",
            ReferenceNumber = "REF-2026-FLM-001",
            Office = "Region VII",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant { Applicant = applicant }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    FieldValues = new List<FormFieldValue>
                    {
                        // Repeater JSON whose label contains "Station Location" — must NOT leak raw JSON into StationLocation!
                        new FormFieldValue
                        {
                            CustomLabel = "Station Location & Equipment Repeater",
                            Value = "[{\"Make / Type / Model\": \"Motorola GP328\", \"Serial No.\": \"MOT-001\", \"Frequency (MHz)\": \"145.500 MHz\", \"Power Output (W)\": \"5W\", \"Station Location\": \"Mandaue City\"}]"
                        },
                        new FormFieldValue
                        {
                            CustomLabel = "Intended Use of Equipment",
                            Value = "[\"New Radio Station\", \"Additional Equipment\"]"
                        }
                    }
                }
            }
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app);

        Assert.Equal("License", mapped.DocumentType);
        Assert.Equal("Service-9-Radio-Station-License.pdf", mapped.TemplateName);
        Assert.Equal("Motorola GP328", mapped.MakeTypeModel);
        Assert.Equal("MOT-001", mapped.SerialNumber);
        Assert.Equal("145.500 MHz", mapped.FrequencyBand);
        Assert.Equal("5W", mapped.PowerOutput);
        Assert.Equal("Mandaue City", mapped.StationLocation);
        Assert.Equal("New Radio Station, Additional Equipment", mapped.IntendedUseOfEquipment);
        Assert.DoesNotContain("{", mapped.StationLocation);
        Assert.DoesNotContain("[", mapped.StationLocation);
        Assert.DoesNotContain("[", mapped.IntendedUseOfEquipment);

        // Verify the resulting model fills Service-9-Radio-Station-License.pdf cleanly (including LicenseNumber & Frequency)
        var printingService = new FormPrintingService();
        var pdfBytes = printingService.PrintIssuedDocument(mapped);
        Assert.NotNull(pdfBytes);
        Assert.True(pdfBytes.Length > 5000);
    }

    [Theory]
    [InlineData("NTC_AMA_LICENSES", "LICENSE IN THE AMATEUR SERVICE", "Licenses", "New", "Service-3-Amateur-License.pdf")]
    [InlineData("NTC_1_09", "PERMITS IN THE AMATEUR SERVICE", "Permits", "Permit to Purchase/Possess", "Service-3-Permit-to-PurchasePossess-Amateur.pdf")]
    [InlineData("NTC_AERO_LICENSES", "LICENSE IN THE AERONAUTICAL SERVICE", "Licenses", "New", "Service-4-ASL.pdf")]
    [InlineData("NTC_MAR_LICENSES", "LICENSE IN THE MARITIME SERVICE", "Licenses", "New", "Service-5-Ship-Station-License.pdf")]
    [InlineData("NTC_FLM_PERMITS", "PERMITS TO GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE", "Permits", "Permit to Purchase", "Service-9-Permit-to-Purchase-for-Private-Government.pdf")]
    [InlineData("NTC_EQUIP_PERMITS", "PERMITS FOR RADIO COMMUNICATIONS EQUIPMENT", "Permits", "Dealer", "Service-15-RCE-Dealers-Permit.pdf")]
    [InlineData("NTC_MP_PERMITS", "PERMITS FOR MOBILE PHONE", "Permits", "Retailer", "Service-15-Mobile-Phone-Retailer-Permit.pdf")]
    [InlineData("EXAM_RTG", "Radiotelegraphy Examination", "Exams", "New", "Service-1-Admission-Slip.pdf")]
    public void IssuedDocumentPrintMapper_RoutesCurrentSeededServiceCodesToExactTemplates(
        string code,
        string name,
        string category,
        string variantDesc,
        string expectedTemplate)
    {
        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            DocumentType = name,
            FormNumber = "NTC-2026-0001",
            IssueDate = new DateTime(2026, 11, 1)
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Service = new Service
                        {
                            Code = code,
                            Name = name,
                            ServiceCategory = new ServiceCategory { Name = category }
                        },
                        ServiceVariant = new ServiceVariant { Description = variantDesc }
                    }
                }
            }
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app);
        Assert.Equal(expectedTemplate, mapped.TemplateName);
    }

    [Fact]
    public void RadioStationLicense_ExtractsNestedEquipments_SectionInstances_LongServiceNameAndLocation_AndRendersUntruncatedPdfText()
    {
        var applicantId = Guid.NewGuid();
        var longServiceName = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE";
        var longLocation = "Unit 1405 Skyrise Tower 4B, Cebu IT Park, Brgy. Apas, Cebu City, Cebu, Central Visayas 6000";

        var nestedParticularsJson =
            "[{\"_id\":\"row-1\",\"stationClass\":\"FX - Fixed Station\",\"exactLocation\":\"" + longLocation + "\"," +
            "\"makeTypeModel\":\"ICOM IC-F5061D\",\"longitude\":\"123° 53' E\",\"latitude\":\"10° 19' N\"," +
            "\"equipments\":\"[{\\\"id\\\":\\\"eq-1\\\",\\\"serialNumber\\\":\\\"SN-ICOM-001\\\",\\\"frequency\\\":\\\"156.800 MHz\\\",\\\"callSign\\\":\\\"DX7NTC\\\",\\\"powerOutput\\\":\\\"50W\\\",\\\"emission\\\":\\\"16K0F3E\\\"}," +
            "{\\\"id\\\":\\\"eq-2\\\",\\\"serialNumber\\\":\\\"SN-ICOM-002\\\",\\\"frequency\\\":\\\"162.450 MHz\\\",\\\"callSign\\\":\\\"DX7NTD\\\",\\\"powerOutput\\\":\\\"25W\\\",\\\"emission\\\":\\\"11K0F3E\\\"}]\"}]";

        var sectionWrappedHours = "{\"__sectionInstances\":true,\"instances\":[\"24 Hours (H24)\"]}";

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-RSL-2026-888",
            ReferenceNumber = "REF-RSL-2026-888",
            Office = "Regional Office No. VII",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = applicantId,
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Id = applicantId,
                        Service = new Service
                        {
                            Code = "NTC_FLM_LICENSES",
                            Name = longServiceName,
                            ServiceCategory = new ServiceCategory { Name = "Licenses" }
                        },
                        ServiceVariant = new ServiceVariant { Description = "New" },
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "MARIA",
                            LastName = "SANTOS",
                            Address = "123 Osmena Blvd",
                            Barangay = new Barangay
                            {
                                Name = "Kamputhaw",
                                Municipality = new Municipality
                                {
                                    Name = "Cebu City",
                                    Province = new Province { Name = "Cebu" }
                                }
                            },
                            ZipCode = "6000"
                        }
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    ApplicantId = applicantId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue { CustomLabel = "Email Address", Value = "maria@example.com" },
                        new FormFieldValue { CustomLabel = "Particulars of Station & Equipment", Value = nestedParticularsJson },
                        new FormFieldValue { CustomLabel = "Hours of Operation", Value = sectionWrappedHours }
                    }
                }
            }
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            ApplicantId = applicantId,
            DocumentType = "License",
            FormNumber = "RSL-2026-888",
            LicenseNumber = "RSL-2026-888",
            IssueDate = new DateTime(2026, 12, 14),
            ExpiryDate = new DateTime(2029, 12, 14),
            OfficialReceiptNumber = "OR-2026-7777"
        };

        var signatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            RegionalDirectorName = "ENGR. ROBERTO C. VILLANUEVA",
            RegionalDirectorTitle = "Regional Director, NTC Region VII",
            CollectingOfficerName = "JUAN DELA CRUZ"
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app, signatories);

        Assert.Equal("Service-9-Radio-Station-License.pdf", mapped.TemplateName);
        Assert.Contains("156.800 MHz", mapped.FrequencyRange);
        Assert.Contains("162.450 MHz", mapped.FrequencyRange);
        Assert.Contains("SN-ICOM-001", mapped.SerialNumber);
        Assert.Contains("SN-ICOM-002", mapped.SerialNumber);
        Assert.Contains("DX7NTC", mapped.CallSign);
        Assert.Contains("DX7NTD", mapped.CallSign);
        Assert.Equal("ICOM IC-F5061D", mapped.MakeTypeModel);
        Assert.Contains("50W", mapped.PowerOutput);
        Assert.Contains("16K0F3E", mapped.EmissionType);
        Assert.Equal("FX - Fixed Station", mapped.StationClass);
        Assert.Equal("2", mapped.Quantity);
        Assert.Equal(longLocation, mapped.StationLocation);
        Assert.Equal("24 Hours (H24)", mapped.HoursOfOperation);
        Assert.Equal("ENGR. ROBERTO C. VILLANUEVA", mapped.SignatoryName);
        Assert.Contains("Brgy. Kamputhaw", mapped.Address);
        Assert.DoesNotContain("maria@example.com", mapped.Address);

        // Fill Service-9-Radio-Station-License.pdf and verify full text (frequencies, serials, long service name & location) is present in flattened PDF
        var printingService = new FormPrintingService();
        var pdfBytes = printingService.PrintIssuedDocument(mapped);
        Assert.True(pdfBytes.Length > 5000);

        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdfDoc = new PdfDocument(reader);
        var extracted = iText.Kernel.Pdf.Canvas.Parser.PdfTextExtractor.GetTextFromPage(pdfDoc.GetPage(1));
        var normalizedPdfText = System.Text.RegularExpressions.Regex.Replace(extracted, @"\s+", " ");

        Assert.Contains("156.800 MHz", normalizedPdfText);
        Assert.Contains("162.450 MHz", normalizedPdfText);
        Assert.Contains("SN-ICOM-001", normalizedPdfText);
        Assert.Contains("ICOM IC-F5061D", normalizedPdfText);
        Assert.Contains("FIXED AND LAND MOBILE SERVICE", normalizedPdfText);
        Assert.Contains("Cebu IT Park", normalizedPdfText);
        Assert.Contains("ENGR. ROBERTO C. VILLANUEVA", normalizedPdfText);
    }

    [Fact]
    public void AdmissionSlip_UsesAppScheduleVenueDateTime_AndResolvesVariantElements()
    {
        var applicantId = Guid.NewGuid();
        var elemId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Schedule = new Schedule
            {
                Venue = "NTC Region VII Examination Hall, Subangdaku, Mandaue City",
                StartDate = new DateTime(2026, 12, 20),
                StartTime = "09:30 AM"
            },
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = applicantId,
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Id = applicantId,
                        Service = new Service
                        {
                            Code = "EXAM_RTG",
                            Name = "Commercial Radio Operator Examination",
                            ServiceCategory = new ServiceCategory { Name = "Exams" }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Description = "1RTG",
                            ServiceVariantElements = new List<ServiceVariantElement>
                            {
                                new ServiceVariantElement { Id = elemId, Code = "Element 1", Description = "Radio Laws & Regulations" }
                            }
                        }
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    ApplicantId = applicantId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue { CustomLabel = "Selected Exam Elements", Value = elemId.ToString() }
                    }
                }
            }
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicantId = applicantId,
            DocumentType = "Admission Slip",
            FormNumber = "ADM-2026-001",
            IssueDate = new DateTime(2026, 12, 14)
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app);
        Assert.Equal("Service-1-Admission-Slip.pdf", mapped.TemplateName);
        Assert.Equal("NTC Region VII Examination Hall, Subangdaku, Mandaue City", mapped.ExamVenue);
        Assert.Equal("12/20/2026", mapped.ExamDate);
        Assert.Equal("09:30 AM", mapped.ExamTime);
        Assert.Contains("Element 1", mapped.ExamElements);
        Assert.Contains("Radio Laws", mapped.ExamElements);
    }

    [Fact]
    public void AcroFormTextFitHelper_AutoScalesAndWrapsLongServiceNameAndTightBoxes()
    {
        var font = iText.Kernel.Font.PdfFontFactory.CreateFont(iText.IO.Font.Constants.StandardFonts.HELVETICA_BOLD);

        // Long Service Name in ToOperate (329x16, fixed 12pt) -> shrinks & wraps cleanly without clipping
        var (toOperateSize, toOperateWrap) = EDGE.Infrastructure.Printing.Services.AcroForm.AcroFormTextFitHelper.ComputeBestFit(
            font,
            "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE",
            329f,
            16f,
            12f,
            alreadyMultiline: false);
        Assert.True(toOperateSize >= 4.5f && toOperateSize < 12f);
        Assert.True(toOperateWrap);

        // Tall single-line Note box (507x55, fixed 10pt) -> enables multiline automatically
        var (noteSize, noteWrap) = EDGE.Infrastructure.Printing.Services.AcroForm.AcroFormTextFitHelper.ComputeBestFit(
            font,
            "Authorized for continuous 24-hour fixed and land mobile operations across Cebu, Bohol, Negros Oriental, and Siquijor subject to NTC frequency coordination guidelines.",
            507f,
            55f,
            10f,
            alreadyMultiline: false);
        Assert.True(noteWrap);
        Assert.True(noteSize >= 7.0f);
    }

    [Fact]
    public void IssuedDocumentPrintMapper_FiltersHiddenFormBuilderBranchesAndResolvesOptionLabels()
    {
        var applicantId = Guid.NewGuid();
        var branchSelectorFieldId = Guid.NewGuid();
        var visibleStationClassFieldId = Guid.NewGuid();
        var hiddenBranchFreqFieldId = Guid.NewGuid();
        var activeBranchFreqFieldId = Guid.NewGuid();

        var formSchema = new Form
        {
            Id = Guid.NewGuid(),
            Sections = new List<FormSection>
            {
                new FormSection
                {
                    Id = Guid.NewGuid(),
                    Key = "service_selector",
                    Title = "Service Selection",
                    SectionFields = new List<SectionField>
                    {
                        new SectionField
                        {
                            FieldId = branchSelectorFieldId,
                            Field = new Field { Id = branchSelectorFieldId, Label = "Radio Mode" }
                        },
                        new SectionField
                        {
                            FieldId = visibleStationClassFieldId,
                            Field = new Field
                            {
                                Id = visibleStationClassFieldId,
                                Label = "Station Class",
                                ValidationRules = "{\"options\":[{\"label\":\"FX - Fixed Station\",\"value\":\"fx_fixed\"},{\"label\":\"MO - Mobile Station\",\"value\":\"mo_mobile\"}]}"
                            }
                        }
                    }
                },
                new FormSection
                {
                    Id = Guid.NewGuid(),
                    Key = "hidden_uhf_branch",
                    Title = "Hidden Branch",
                    MetadataJson = "{\"visibilityCondition\":{\"fieldDependencies\":[{\"fieldId\":\"" + branchSelectorFieldId + "\",\"operator\":\"equals\",\"value\":\"UHF\"}]}}",
                    SectionFields = new List<SectionField>
                    {
                        new SectionField
                        {
                            FieldId = hiddenBranchFreqFieldId,
                            Field = new Field { Id = hiddenBranchFreqFieldId, Label = "Assigned Frequency" }
                        }
                    }
                },
                new FormSection
                {
                    Id = Guid.NewGuid(),
                    Key = "active_vhf_branch",
                    Title = "Active Branch",
                    MetadataJson = "{\"visibilityCondition\":{\"fieldDependencies\":[{\"fieldId\":\"" + branchSelectorFieldId + "\",\"operator\":\"equals\",\"value\":\"VHF\"}]}}",
                    SectionFields = new List<SectionField>
                    {
                        new SectionField
                        {
                            FieldId = activeBranchFreqFieldId,
                            Field = new Field { Id = activeBranchFreqFieldId, Label = "Assigned Frequency" }
                        }
                    }
                }
            }
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = applicantId,
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Id = applicantId,
                        Service = new Service
                        {
                            Code = "NTC_FLM_LICENSES",
                            Name = "Radio Station License",
                            ServiceCategory = new ServiceCategory { Name = "Licenses" }
                        }
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    ApplicantId = applicantId,
                    Form = formSchema,
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue { FieldId = branchSelectorFieldId, CustomLabel = "Radio Mode", Value = "VHF" },
                        new FormFieldValue
                        {
                            FieldId = visibleStationClassFieldId,
                            CustomLabel = "Station Class",
                            Value = "fx_fixed",
                            Field = new Field
                            {
                                Id = visibleStationClassFieldId,
                                Label = "Station Class",
                                ValidationRules = "{\"options\":[{\"label\":\"FX - Fixed Station\",\"value\":\"fx_fixed\"}]}"
                            }
                        },
                        // Stale value from unselected UHF branch MUST be excluded
                        new FormFieldValue { FieldId = hiddenBranchFreqFieldId, CustomLabel = "Assigned Frequency", Value = "450.000 MHz" },
                        // Active VHF branch value MUST be included
                        new FormFieldValue { FieldId = activeBranchFreqFieldId, CustomLabel = "Assigned Frequency", Value = "156.800 MHz" }
                    }
                }
            }
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicantId = applicantId,
            DocumentType = "License",
            FormNumber = "RSL-2026-999",
            IssueDate = new DateTime(2026, 12, 14)
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app);

        Assert.Equal("FX - Fixed Station", mapped.StationClass);
        Assert.Equal("156.800 MHz", mapped.FrequencyRange);
        Assert.DoesNotContain("450.000 MHz", mapped.FrequencyRange ?? string.Empty);
    }

    [Fact]
    public void MapToPrintModel_AdmissionSlip_SeparatesExamDateUsesProcessingEvaluatorAndAppliesDefaultExamRemarks()
    {
        var applicantId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ReferenceNumber = "REF-EXAM-ROW65",
            Schedule = new Schedule
            {
                Venue = "UTP Gymnasium",
                StartDate = new DateTime(2026, 12, 12, 0, 0, 0, DateTimeKind.Utc),
                StartTime = "08:00 AM"
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = EDGE.Domain.Enums.OpStatus.Paid,
                    AmountDue = 50m,
                    OfficialReceiptNumber = "OR-102365",
                    PaidAt = new DateTime(2026, 12, 22, 0, 0, 0, DateTimeKind.Utc)
                }
            },
            Histories = new List<ApplicationHistory>
            {
                new ApplicationHistory
                {
                    Action = "Evaluation Approved",
                    StaffName = "Evaluator Maria Santos",
                    StaffRole = "Evaluator",
                    Timestamp = new DateTime(2026, 12, 21, 9, 0, 0, DateTimeKind.Utc)
                }
            },
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = applicantId,
                    Applicant = new EDGE.Domain.Entities.Applicant
                    {
                        Id = applicantId,
                        Service = new Service
                        {
                            Code = "NTC_1_01",
                            Name = "Admission Slip for Radio Operator Examination",
                            ServiceCategory = new ServiceCategory { Name = "Exams" }
                        },
                        ServiceVariant = new ServiceVariant
                        {
                            Description = "Amateur"
                        }
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    ApplicantId = applicantId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue { CustomLabel = "Selected Exam Elements", Value = "Class D — Elements 1, 2, 3, 4" }
                    }
                }
            }
        };

        var signatories = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto
        {
            RegionalDirectorName = "RD. Mike Cruz",
            RegionalDirectorTitle = "Regional Director",
            ChiefEodName = "CEOD Kyle Moirato",
            ChiefEodSignature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicantId = applicantId,
            DocumentType = "Admission Slip",
            FormNumber = "NTC-ADM-2026-1874",
            IssueDate = new DateTime(2026, 12, 22, 0, 0, 0, DateTimeKind.Utc),
            Remarks = null
        };

        var mapped = IssuedDocumentPrintMapper.MapToPrintModel(doc, app, signatories);

        Assert.Equal("Service-1-Admission-Slip.pdf", mapped.TemplateName);
        Assert.Equal("12/12/2026", mapped.ExamDate);
        Assert.Equal("12/22/2026", mapped.OrDate);
        Assert.Contains("AMATEUR", mapped.Exam);
        Assert.Contains("Amateur", mapped.ExamElements);
        Assert.Contains("Class D", mapped.ExamElements);
        Assert.Equal("Evaluator Maria Santos", mapped.EvaluatorName);
        Assert.Null(mapped.EvaluatorSignatureBytes); // Must NOT stamp Chief EOD signature onto another evaluator
        Assert.Equal("RD. Mike Cruz", mapped.SignatoryName);
        Assert.Contains("No Admission Slip and ID, No Exam.", mapped.Remarks);
        Assert.Contains("more than 30 minutes", mapped.Remarks);
        Assert.Contains("at least 1 week before", mapped.Remarks);
        Assert.Contains("force majeure", mapped.Remarks);
    }
}
