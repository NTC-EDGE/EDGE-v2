using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SkiaSharp;
using Xunit;

namespace EDGE.Api.IntegrationTests;

public sealed class ReportLogoEndpointsE2ETests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly CustomWebApplicationFactory _baseFactory;

    public ReportLogoEndpointsE2ETests(CustomWebApplicationFactory baseFactory)
    {
        _baseFactory = baseFactory;
    }

    private HttpClient CreateAuthenticatedClient()
    {
        var factory = _baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.AddAuthentication(options =>
                {
                    options.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
                    options.DefaultChallengeScheme = TestAuthHandler.SchemeName;
                    options.DefaultScheme = TestAuthHandler.SchemeName;
                }).AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(
                    TestAuthHandler.SchemeName,
                    _ => { });
            });
        });

        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(TestAuthHandler.SchemeName, "system-admin");
        return client;
    }

    private static byte[] CreateValidPngBytes(SKColor color, int size = 24)
    {
        using var bitmap = new SKBitmap(size, size);
        bitmap.Erase(color);
        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    [Fact]
    public async Task ReportLogoEndpoints_GetUploadServeCacheAndReset_WorkEndToEndWithout404()
    {
        using var client = CreateAuthenticatedClient();

        // 1. GET /api/v2/system-config/report-logos -> 200 OK with both slots
        var configResponse = await client.GetAsync("/api/v2/system-config/report-logos");
        var configBody = await configResponse.Content.ReadAsStringAsync();
        configResponse.StatusCode.Should().Be(HttpStatusCode.OK, because: $"GET /report-logos failed: {configBody}");

        var config = await configResponse.Content.ReadFromJsonAsync<ReportLogosConfigurationDto>();
        config.Should().NotBeNull();
        config!.Logos.Select(l => l.Slot).Should().Contain(new[] { ReportLogoSlots.LeftSealKey, ReportLogoSlots.AgencySealKey });

        // 2. GET /api/v2/system-config/report-logos/left_seal?v=default -> 200 OK PNG with preserved Cache-Control & ETag
        var defaultImageResponse = await client.GetAsync("/api/v2/system-config/report-logos/left_seal?v=default");
        defaultImageResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        defaultImageResponse.Content.Headers.ContentType?.MediaType.Should().Be("image/png");
        defaultImageResponse.Headers.CacheControl?.Public.Should().BeTrue();
        defaultImageResponse.Headers.CacheControl?.MaxAge.Should().Be(TimeSpan.FromSeconds(31536000));
        defaultImageResponse.Headers.ETag.Should().NotBeNull();

        var defaultBytes = await defaultImageResponse.Content.ReadAsByteArrayAsync();
        defaultBytes.Length.Should().BeGreaterThan(100);

        // Conditional GET with matching ETag -> 304 Not Modified
        using var conditionalReq = new HttpRequestMessage(HttpMethod.Get, "/api/v2/system-config/report-logos/left_seal?v=default");
        conditionalReq.Headers.IfNoneMatch.Add(defaultImageResponse.Headers.ETag!);
        var notModifiedResponse = await client.SendAsync(conditionalReq);
        notModifiedResponse.StatusCode.Should().Be(HttpStatusCode.NotModified);

        // 3. POST /api/v2/system-config/report-logos/left_seal (multipart upload) -> 200 OK
        var customPngBytes = CreateValidPngBytes(SKColors.RoyalBlue);
        using var uploadForm = new MultipartFormDataContent();
        using var fileContent = new ByteArrayContent(customPngBytes);
        fileContent.Headers.ContentType = MediaTypeHeaderValue.Parse("image/png");
        uploadForm.Add(fileContent, "file", "bagong-pilipinas.png");

        var uploadResponse = await client.PostAsync("/api/v2/system-config/report-logos/left_seal", uploadForm);
        var uploadBody = await uploadResponse.Content.ReadAsStringAsync();
        uploadResponse.StatusCode.Should().Be(HttpStatusCode.OK, because: $"POST /report-logos/left_seal failed: {uploadBody}");

        var uploadedMeta = await uploadResponse.Content.ReadFromJsonAsync<ReportLogoMetadataDto>();
        uploadedMeta.Should().NotBeNull();
        uploadedMeta!.Slot.Should().Be(ReportLogoSlots.LeftSealKey);
        uploadedMeta.IsCustom.Should().BeTrue();
        uploadedMeta.FileName.Should().Be("bagong-pilipinas.png");
        uploadedMeta.Url.Should().StartWith("/api/v2/system-config/report-logos/left_seal?v=");

        // 4. GET active logo URL returned by upload -> serves uploaded PNG bytes
        var customImageResponse = await client.GetAsync(uploadedMeta.Url);
        customImageResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var servedCustomBytes = await customImageResponse.Content.ReadAsByteArrayAsync();
        servedCustomBytes.Should().Equal(customPngBytes);

        // 5. DELETE /api/v2/system-config/report-logos/left_seal -> 200 OK & restores built-in default
        var resetResponse = await client.DeleteAsync("/api/v2/system-config/report-logos/left_seal");
        var resetBody = await resetResponse.Content.ReadAsStringAsync();
        resetResponse.StatusCode.Should().Be(HttpStatusCode.OK, because: $"DELETE /report-logos/left_seal failed: {resetBody}");

        var resetMeta = await resetResponse.Content.ReadFromJsonAsync<ReportLogoMetadataDto>();
        resetMeta.Should().NotBeNull();
        resetMeta!.IsCustom.Should().BeFalse();

        var restoredImageResponse = await client.GetAsync(resetMeta.Url);
        restoredImageResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var restoredBytes = await restoredImageResponse.Content.ReadAsByteArrayAsync();
        restoredBytes.Should().Equal(defaultBytes);
    }

    [Fact]
    public async Task ReportLogoEndpoints_InvalidSlot_ReturnsExpectedStatusCodes()
    {
        using var client = CreateAuthenticatedClient();

        // Unknown slot on GET image -> 404 Not Found
        var getUnknown = await client.GetAsync("/api/v2/system-config/report-logos/unknown_slot");
        getUnknown.StatusCode.Should().Be(HttpStatusCode.NotFound);

        // Unknown slot on POST upload -> 400 Bad Request (FluentValidation)
        var pngBytes = CreateValidPngBytes(SKColors.ForestGreen);
        using var uploadForm = new MultipartFormDataContent();
        using var fileContent = new ByteArrayContent(pngBytes);
        fileContent.Headers.ContentType = MediaTypeHeaderValue.Parse("image/png");
        uploadForm.Add(fileContent, "file", "seal.png");

        var postUnknown = await client.PostAsync("/api/v2/system-config/report-logos/unknown_slot", uploadForm);
        postUnknown.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // Unknown slot on DELETE reset -> 400 Bad Request (FluentValidation)
        var deleteUnknown = await client.DeleteAsync("/api/v2/system-config/report-logos/unknown_slot");
        deleteUnknown.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    private sealed class TestAuthHandler : AuthenticationHandler<AuthenticationSchemeOptions>
    {
        public const string SchemeName = "TestScheme";

        public TestAuthHandler(
            IOptionsMonitor<AuthenticationSchemeOptions> options,
            ILoggerFactory logger,
            UrlEncoder encoder)
            : base(options, logger, encoder)
        {
        }

        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var claims = new[]
            {
                new Claim(ClaimTypes.NameIdentifier, "test_user_123"),
                new Claim(ClaimTypes.Name, "System Admin"),
                new Claim(ClaimTypes.Email, "testuser@ntc.gov.ph")
            };
            var identity = new ClaimsIdentity(claims, SchemeName);
            var principal = new ClaimsPrincipal(identity);
            var ticket = new AuthenticationTicket(principal, SchemeName);
            return Task.FromResult(AuthenticateResult.Success(ticket));
        }
    }
}
