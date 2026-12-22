using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using EDGE.Api.Middleware;
using EDGE.Api.Services;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using EDGE.Infrastructure.Persistence;

namespace EDGE.Api.IntegrationTests;

public sealed class UnauthorizedAccessMitigationTests
{
    [Theory]
    [InlineData("/.env")]
    [InlineData("/.git/config")]
    [InlineData("/wp-admin")]
    [InlineData("/wp-login.php")]
    [InlineData("/phpinfo.php")]
    [InlineData("/api/v2/../../etc/passwd")]
    [InlineData("/appsettings.Production.json")]
    public async Task EdgeRequestGuard_ShouldBlockExploitProbesBeforeNextMiddleware(string path)
    {
        var nextCalled = false;
        var middleware = CreateGuardMiddleware(
            _ =>
            {
                nextCalled = true;
                return Task.CompletedTask;
            },
            new EdgeRequestGuardOptions(),
            Environments.Production);

        var context = CreateHttpContext(path, "203.0.113.55");
        await middleware.InvokeAsync(context);

        nextCalled.Should().BeFalse();
        context.Response.StatusCode.Should().Be(StatusCodes.Status403Forbidden);
    }

    [Fact]
    public async Task EdgeRequestGuard_ShouldEnforceOriginVerifySecretWhenConfigured()
    {
        var nextCalled = false;
        var middleware = CreateGuardMiddleware(
            _ =>
            {
                nextCalled = true;
                return Task.CompletedTask;
            },
            new EdgeRequestGuardOptions
            {
                OriginVerifyHeader = "X-Edge-Origin-Verify",
                OriginVerifySecret = "super-secret-edge-token"
            },
            Environments.Production);

        var blockedContext = CreateHttpContext("/api/v2/tenants", "203.0.113.55");
        await middleware.InvokeAsync(blockedContext);
        nextCalled.Should().BeFalse();
        blockedContext.Response.StatusCode.Should().Be(StatusCodes.Status403Forbidden);

        var allowedContext = CreateHttpContext("/api/v2/tenants", "203.0.113.55");
        allowedContext.Request.Headers["X-Edge-Origin-Verify"] = "super-secret-edge-token";
        await middleware.InvokeAsync(allowedContext);
        nextCalled.Should().BeTrue();
    }

    [Fact]
    public async Task EdgeRequestGuard_ShouldAutoBanIpAfterRepeatedUnauthorizedBurst()
    {
        var nextInvocationCount = 0;
        var middleware = CreateGuardMiddleware(
            ctx =>
            {
                nextInvocationCount++;
                ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            },
            new EdgeRequestGuardOptions
            {
                EnableStrikeAutoBan = true,
                StrikeThreshold = 3,
                StrikeWindowSeconds = 60,
                BanDurationMinutes = 15
            },
            Environments.Production);

        for (var i = 0; i < 3; i++)
        {
            var probeCtx = CreateHttpContext("/api/v2/forms", "198.51.100.77");
            await middleware.InvokeAsync(probeCtx);
            probeCtx.Response.StatusCode.Should().Be(StatusCodes.Status401Unauthorized);
        }

        nextInvocationCount.Should().Be(3);

        // 4th request from the same IP should be dropped at the edge without invoking next
        var bannedCtx = CreateHttpContext("/api/v2/forms", "198.51.100.77");
        await middleware.InvokeAsync(bannedCtx);

        nextInvocationCount.Should().Be(3);
        bannedCtx.Response.StatusCode.Should().Be(StatusCodes.Status403Forbidden);
        bannedCtx.Response.Headers.RetryAfter.ToString().Should().NotBeNullOrWhiteSpace();
    }

    [Fact]
    public async Task SecurityHeadersMiddleware_ShouldAttachHardenedHeaders()
    {
        var env = new StubHostEnvironment(Environments.Production);
        var middleware = new SecurityHeadersMiddleware(_ => Task.CompletedTask, env);

        var apiContext = CreateHttpContext("/api/v2/applications", "203.0.113.10");
        apiContext.Request.Headers["X-Forwarded-Proto"] = "https";
        var apiStartingCallbacks = new List<Func<Task>>();
        apiContext.Features.Set<Microsoft.AspNetCore.Http.Features.IHttpResponseFeature>(
            new CallbackHttpResponseFeature(apiStartingCallbacks));

        await middleware.InvokeAsync(apiContext);
        foreach (var cb in apiStartingCallbacks)
        {
            await cb();
        }

        apiContext.Response.Headers["X-Content-Type-Options"].ToString().Should().Be("nosniff");
        apiContext.Response.Headers["X-Frame-Options"].ToString().Should().Be("DENY");
        apiContext.Response.Headers["Referrer-Policy"].ToString().Should().Be("no-referrer");
        apiContext.Response.Headers["Strict-Transport-Security"].ToString().Should().Contain("max-age=63072000");

        var printContext = CreateHttpContext("/api/v2/applications/00000000-0000-0000-0000-000000000001/soa/print", "203.0.113.10");
        var printStartingCallbacks = new List<Func<Task>>();
        printContext.Features.Set<Microsoft.AspNetCore.Http.Features.IHttpResponseFeature>(
            new CallbackHttpResponseFeature(printStartingCallbacks));

        await middleware.InvokeAsync(printContext);
        foreach (var cb in printStartingCallbacks)
        {
            await cb();
        }

        printContext.Response.Headers["X-Frame-Options"].ToString().Should().Be("SAMEORIGIN");
    }

    [Fact]
    public void CorsConfiguration_ShouldBlockWildcardVercelAndLocalhostInProduction()
    {
        var configuredProdOrigins = new[]
        {
            "https://edge.ntc.gov.ph",
            "https://client-edge-v2.vercel.app"
        };

        CorsConfiguration.IsAllowedOrigin("https://evil-phishing.vercel.app", configuredProdOrigins, Environments.Production)
            .Should().BeFalse();
        CorsConfiguration.IsAllowedOrigin("http://localhost:3000", configuredProdOrigins, Environments.Production)
            .Should().BeFalse();
        CorsConfiguration.IsAllowedOrigin("http://127.0.0.1:8081", configuredProdOrigins, Environments.Production)
            .Should().BeFalse();
        CorsConfiguration.IsAllowedOrigin("http://edge.ntc.gov.ph", configuredProdOrigins, Environments.Production)
            .Should().BeFalse();

        CorsConfiguration.IsAllowedOrigin("https://edge.ntc.gov.ph", configuredProdOrigins, Environments.Production)
            .Should().BeTrue();
        CorsConfiguration.IsAllowedOrigin("https://client-edge-v2.vercel.app", configuredProdOrigins, Environments.Production)
            .Should().BeTrue();
        CorsConfiguration.IsAllowedOrigin("https://evil-phishing.vercel.app", configuredProdOrigins, Environments.Staging)
            .Should().BeTrue();
    }

    [Fact]
    public void ResolveClientIp_ShouldIgnoreSpoofedForwardingHeadersFromUntrustedPublicPeers()
    {
        var directPublicContext = CreateHttpContext("/api/v2/forms", "203.0.113.10");
        directPublicContext.Request.Headers["CF-Connecting-IP"] = "1.2.3.4";
        directPublicContext.Request.Headers["X-Forwarded-For"] = "5.6.7.8";

        RateLimitingConfiguration.ResolveClientIp(directPublicContext)
            .Should().Be("203.0.113.10");

        var dockerProxyContext = CreateHttpContext("/api/v2/forms", "172.18.0.2");
        dockerProxyContext.Request.Headers["CF-Connecting-IP"] = "198.51.100.42";

        RateLimitingConfiguration.ResolveClientIp(dockerProxyContext)
            .Should().Be("198.51.100.42");
    }

    [Fact]
    public async Task ProductionPipeline_ShouldRejectUnauthenticatedSensitiveEndpointsAndHideDemoRoutes()
    {
        await using var factory = new ProductionSecurityWebApplicationFactory();
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });

        // Root banner/health endpoint remains accessible and includes hardened security headers
        var rootRes = await client.GetAsync("/");
        rootRes.StatusCode.Should().Be(HttpStatusCode.OK);
        rootRes.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        rootRes.Headers.GetValues("X-Frame-Options").Should().Contain("DENY");

        // Exploit probe blocked at the edge before routing/auth
        var probeRes = await client.GetAsync("/.env");
        probeRes.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Demo PDF rendering endpoints are NOT mounted in Production (blocked by FallbackPolicy with 401 or 404)
        var demoRes = await client.GetAsync("/api/forms/demo/ntc-1-11");
        demoRes.StatusCode.Should().BeOneOf(HttpStatusCode.Unauthorized, HttpStatusCode.NotFound);

        // Previously unauthenticated routes & official document print routes must now return 401 Unauthorized
        var sampleId = Guid.NewGuid();
        var protectedGetPaths = new[]
        {
            "/api/v2/forms",
            $"/api/v2/forms/{sampleId}",
            "/api/v2/forms/summaries",
            $"/api/v2/applications/{sampleId}/calculated-fees",
            "/api/v2/tenants/my-memberships",
            $"/api/v2/applications/{sampleId}/issued-document/print",
            $"/api/v2/applications/{sampleId}/issuance/print",
            $"/api/v2/applications/{sampleId}/soa/print",
            $"/api/v2/soas/{sampleId}/print",
            $"/api/v2/applications/{sampleId}/op/print",
            $"/api/v2/ops/{sampleId}/print",
            $"/api/v2/applications/{sampleId}/or/print",
            $"/api/v2/receipts/{sampleId}/print"
        };

        foreach (var path in protectedGetPaths)
        {
            var res = await client.GetAsync(path);
            res.StatusCode.Should().Be(HttpStatusCode.Unauthorized, $"GET {path} must reject unauthenticated callers");
        }

        using var emptyJson = new StringContent("{}", Encoding.UTF8, "application/json");
        var formPostRes = await client.PostAsync("/api/v2/forms", emptyJson);
        formPostRes.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var formDeleteRes = await client.DeleteAsync($"/api/v2/forms/{sampleId}");
        formDeleteRes.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        using var feeJson = new StringContent("{}", Encoding.UTF8, "application/json");
        var feePostRes = await client.PostAsync("/api/v2/fees/calculate", feeJson);
        feePostRes.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    private static EdgeRequestGuardMiddleware CreateGuardMiddleware(
        RequestDelegate next,
        EdgeRequestGuardOptions options,
        string environmentName)
    {
        return new EdgeRequestGuardMiddleware(
            next,
            new StaticOptionsMonitor<EdgeRequestGuardOptions>(options),
            new StubHostEnvironment(environmentName),
            NullLogger<EdgeRequestGuardMiddleware>.Instance);
    }

    private static DefaultHttpContext CreateHttpContext(string path, string remoteIp)
    {
        var context = new DefaultHttpContext();
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = path;
        context.Connection.RemoteIpAddress = IPAddress.Parse(remoteIp);
        return context;
    }

    private sealed class ProductionSecurityWebApplicationFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            var testMasterKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

            builder.UseEnvironment(Environments.Production);
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=test_db;Username=postgres;Password=postgres",
                    ["Hangfire:UseInMemory"] = "true",
                    ["Clerk:Authority"] = "https://clerk.edge.ntc.gov.ph",
                    ["StorageEncryption:MasterEncryptionKey"] = testMasterKey,
                    ["CloudflareR2:AccountId"] = "test-account-id",
                    ["CloudflareR2:AccessKeyId"] = "test-access-key-id",
                    ["CloudflareR2:SecretAccessKey"] = "test-secret-access-key",
                    ["CloudflareR2:BucketName"] = "test-bucket",
                    ["Security:EdgeGuard:EnableStrikeAutoBan"] = "false"
                });
            });

            builder.ConfigureServices(services =>
            {
                var hostedServices = new List<ServiceDescriptor>();
                foreach (var descriptor in services)
                {
                    if (descriptor.ServiceType == typeof(IHostedService))
                    {
                        hostedServices.Add(descriptor);
                    }
                }
                foreach (var descriptor in hostedServices)
                {
                    services.Remove(descriptor);
                }

                var dbDescriptors = new List<ServiceDescriptor>();
                foreach (var descriptor in services)
                {
                    if (descriptor.ServiceType == typeof(DbContextOptions<ApplicationDbContext>) ||
                        descriptor.ServiceType == typeof(DbContextOptions) ||
                        descriptor.ServiceType.FullName?.Contains("EntityFrameworkCore") == true)
                    {
                        dbDescriptors.Add(descriptor);
                    }
                }
                foreach (var descriptor in dbDescriptors)
                {
                    services.Remove(descriptor);
                }

                services.AddDbContext<ApplicationDbContext>(options =>
                    options.UseInMemoryDatabase("ProdSecurityTestDb_" + Guid.NewGuid()));
            });
        }
    }

    private sealed class StaticOptionsMonitor<T> : IOptionsMonitor<T>
    {
        public StaticOptionsMonitor(T value) => CurrentValue = value;
        public T CurrentValue { get; }
        public T Get(string? name) => CurrentValue;
        public IDisposable? OnChange(Action<T, string?> listener) => null;
    }

    private sealed class StubHostEnvironment : IHostEnvironment
    {
        public StubHostEnvironment(string environmentName) => EnvironmentName = environmentName;
        public string EnvironmentName { get; set; }
        public string ApplicationName { get; set; } = "EDGE.Api";
        public string ContentRootPath { get; set; } = string.Empty;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class CallbackHttpResponseFeature : Microsoft.AspNetCore.Http.Features.HttpResponseFeature
    {
        private readonly List<Func<Task>> _callbacks;

        public CallbackHttpResponseFeature(List<Func<Task>> callbacks) => _callbacks = callbacks;

        public override void OnStarting(Func<object, Task> callback, object state)
        {
            _callbacks.Add(() => callback(state));
        }
    }
}
