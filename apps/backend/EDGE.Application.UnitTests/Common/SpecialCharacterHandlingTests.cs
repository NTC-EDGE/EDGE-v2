using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using Moq;
using Xunit;
using EDGE.Application.Applicants.Commands.UpdateApplicantDetail;
using EDGE.Application.Applications.Commands.SubmitApplication;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.JsonConverters;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.Rendering;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Common;

public class SpecialCharacterHandlingTests
{
    private sealed record SamplePayload(string Name, string? Remarks);

    [Fact]
    public void TextNormalizationHelper_ShouldNormalizeNfdToNfc_StripNullAndControlChars_AndPreserveSpecialCharacters()
    {
        // "Nin\u0303o" is NFD decomposed form of "Niño"
        string raw = "Nin\u0303o Pen\u0303a\0 — Santos & Sons, Inc. (#4-B / 2nd Flr.) <50 Ω ±2.5° µW ₱1,200>\u0007\nLine 2\tTab";

        string? normalized = TextNormalizationHelper.NormalizeUnicodeInput(raw);

        normalized.Should().NotBeNull();
        normalized!.Should().Contain("Niño Peña");
        normalized.IsNormalized(NormalizationForm.FormC).Should().BeTrue();
        normalized.Should().NotContain("\0");
        normalized.Should().NotContain("\u0007");
        normalized.Should().Contain("Santos & Sons, Inc. (#4-B / 2nd Flr.)");
        normalized.Should().Contain("<50 Ω ±2.5° µW ₱1,200>");
        normalized.Should().Contain("\nLine 2\tTab");
    }

    [Fact]
    public void UnicodeNormalizingStringJsonConverter_ShouldNormalizeIncomingJsonStrings()
    {
        var options = new JsonSerializerOptions();
        options.Converters.Add(new UnicodeNormalizingStringJsonConverter());

        string json = "{\"Name\":\"Nin\\u0303o Pen\\u0303a\\u0000\",\"Remarks\":\"O'Connor & Co. (14°35'N)\"}";
        var deserialized = JsonSerializer.Deserialize<SamplePayload>(json, options);

        deserialized.Should().NotBeNull();
        deserialized!.Name.Should().Be("Niño Peña");
        deserialized.Remarks.Should().Be("O'Connor & Co. (14°35'N)");
    }

    [Fact]
    public void ClerkUserService_GenerateSafeFallbackUsername_ShouldFoldDiacriticsToAscii()
    {
        var username = ClerkUserService.GenerateSafeFallbackUsername("Niño", "Peña", "nino.pena@ntc.gov.ph");

        username.Should().MatchRegex(@"^nino_pena_[a-f0-9]{6}$");
        username.All(ch => ch <= 0x7F).Should().BeTrue();
    }

    [Fact]
    public void HttpFileNameHelper_ShouldProduceAsciiSafeContentDisposition_WithRfc5987Utf8Filename()
    {
        var raw = "NTC-1-01_Niño Peña & Sons.pdf";

        var asciiName = HttpFileNameHelper.SanitizeAsciiPdfFileName(raw);
        var header = HttpFileNameHelper.BuildInlineContentDisposition(raw);

        asciiName.All(ch => ch <= 0x7E).Should().BeTrue();
        asciiName.Should().StartWith("NTC-1-01_Nino_Pena");
        asciiName.Should().EndWith(".pdf");

        header.All(ch => ch <= 0x7E).Should().BeTrue();
        header.Should().Contain($"filename=\"{asciiName}\"");
        header.Should().Contain("filename*=UTF-8''");
        header.Should().Contain("%C3%B1"); // UTF-8 percent-encoded 'ñ'
    }

    [Fact]
    public void ApplicationEmailNotificationService_RenderPlaceholders_ShouldHtmlEncodeUserText_PreserveHtmlRows_AndHandleDollarSigns()
    {
        var template = "<p>Hello {{Applicant Name}},</p><table>{{Fee Breakdown Rows}}</table><p>Remarks: {{Reasons / Remarks}}</p>";
        var placeholders = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Applicant Name"] = "Niño Peña — Santos & Sons <script>alert(1)</script>",
            ["Fee Breakdown Rows"] = "<tr><td>Filing Fee</td><td>₱100.00</td></tr>",
            ["Reasons / Remarks"] = "Cost is $100 ($& / $1) for freq < 50MHz & > 10MHz"
        };

        var htmlBody = ApplicationEmailNotificationService.RenderPlaceholders(template, placeholders, htmlEncodeValues: true);
        var subject = ApplicationEmailNotificationService.RenderPlaceholders("Application for {{Applicant Name}}", placeholders, htmlEncodeValues: false);

        htmlBody.Should().Contain("Santos &amp; Sons &lt;script&gt;alert(1)&lt;/script&gt;");
        System.Net.WebUtility.HtmlDecode(htmlBody).Should().Contain("Niño Peña — Santos & Sons <script>alert(1)</script>");
        htmlBody.Should().Contain("<tr><td>Filing Fee</td><td>₱100.00</td></tr>");
        htmlBody.Should().Contain("Cost is $100 ($&amp; / $1) for freq &lt; 50MHz &amp; &gt; 10MHz");
        subject.Should().Be("Application for Niño Peña — Santos & Sons <script>alert(1)</script>");
    }

    [Fact]
    public void ITextOverlayFieldDrawer_ShouldRenderUnicodeSpecialCharacters_OnPdfWithoutQuestionMarks()
    {
        // Build a minimal single-page blank PDF template in memory
        using var templateStream = new MemoryStream();
        using (var writer = new PdfWriter(templateStream))
        using (var pdfDoc = new PdfDocument(writer))
        {
            pdfDoc.AddNewPage(PageSize.LETTER);
        }

        var testText = "Niño Peña — Santos & Sons, Inc. (14°35'N, ±2.5 kHz, 50 Ω)";
        var overlays = new List<FieldOverlay>
        {
            new TextFieldOverlay(
                new PdfField(
                    Name: "ApplicantName",
                    X: 40,
                    Y: 60,
                    Width: 500,
                    Height: 20,
                    FontSize: 10,
                    OverflowBehavior: OverflowBehavior.Shrink),
                testText)
        };

        using var inputStream = new MemoryStream(templateStream.ToArray());
        var outputBytes = ITextOverlayFieldDrawer.RenderOverlays(inputStream, overlays);
        outputBytes.Should().NotBeEmpty();

        using var verifyReader = new PdfReader(new MemoryStream(outputBytes));
        using var verifyDoc = new PdfDocument(verifyReader);
        var extracted = PdfTextExtractor.GetTextFromPage(verifyDoc.GetPage(1));

        extracted.Should().Contain("Niño Peña");
        extracted.Should().Contain("Santos & Sons, Inc.");
        extracted.Should().Contain("14°35'N");
        extracted.Should().Contain("±2.5 kHz");
        extracted.Should().Contain("50 Ω");
        extracted.Should().NotContain("?");
    }

    [Fact]
    public async Task CsvSchemaParserService_ShouldParseWindows1252SpanishN_QuotedCommas_AndMultilineAddresses()
    {
        var formRepoMock = new Mock<IFormRepository>();
        var parser = new CsvSchemaParserService(formRepoMock.Object);

        // Windows-1252 bytes: 0xF1 = 'ñ', 0xD1 = 'Ñ'
        var latin1 = Encoding.Latin1;
        string csvText =
            "First Name,Last Name,Date of Birth,Email,Contact Number,Street\r\n" +
            "Ni\u00F1o,Pe\u00F1a,1995-05-12,nino.pena@example.com,0917-123-4567,\"#12 Gen. Luna St., \"\"Unit B\"\"\r\nBrgy. San Ni\u00F1o, Para\u00F1aque\"\r\n";
        byte[] win1252Bytes = latin1.GetBytes(csvText);

        using var stream = new MemoryStream(win1252Bytes);
        var result = await parser.ParseAndValidateCsvAsync(stream, serviceId: null, CancellationToken.None);

        result.TotalRows.Should().Be(1);
        result.Rows.Should().HaveCount(1);
        var row = result.Rows[0];
        row.Applicant.Should().NotBeNull();
        row.Applicant!.FirstName.Should().Be("Niño");
        row.Applicant.LastName.Should().Be("Peña");
        row.Applicant.Address.Should().Contain("#12 Gen. Luna St., \"Unit B\"");
        row.Applicant.Address.Should().Contain("Brgy. San Niño, Parañaque");
    }

    [Fact]
    public void ContactNumberValidators_ShouldAcceptFormattedSeparators()
    {
        var submitValidator = new SubmitApplicationCommandValidator();
        var cmd = new SubmitApplicationCommand
        {
            TenantId = Guid.NewGuid(),
            ServiceId = Guid.NewGuid(),
            SubmissionMode = "Single",
            Intent = "Regular",
            IsDraft = false,
            Applicants = new List<ApplicantSubmissionDto>
            {
                new()
                {
                    FirstName = "Niño",
                    LastName = "Peña",
                    Email = "nino.pena@example.com",
                    ContactNumber = "+63 (917) 123-4567"
                }
            },
            ServiceVariantElementIds = new List<Guid> { Guid.NewGuid() }
        };

        var submitResult = submitValidator.Validate(cmd);
        submitResult.Errors.Should().NotContain(e => e.PropertyName.Contains("ContactNumber"));

        var updateValidator = new UpdateApplicantDetailCommandValidator();
        var updateCmd = new UpdateApplicantDetailCommand(
            Id: Guid.NewGuid(),
            BarangayId: null,
            Address: "#12 Gen. Luna St., Parañaque",
            FirstName: "Niño",
            MiddleName: null,
            LastName: "Peña",
            Suffix: null,
            Nationality: "Filipino",
            Sex: "Male",
            Height: null,
            Weight: null,
            BirthDate: null,
            ContactNumber: "0917-123-4567",
            ZipCode: null,
            SchoolAttended: null,
            CourseTaken: null,
            YearGraduated: null,
            ESignature: null,
            CompanyName: "Santos & Sons, Inc.",
            CompanyRegistrationNumber: null,
            CompanyContactNumber: "+63 918 765 4321",
            CompanyEmail: null,
            CompanyEntityType: null);

        var updateResult = updateValidator.Validate(updateCmd);
        updateResult.IsValid.Should().BeTrue();
    }
}
