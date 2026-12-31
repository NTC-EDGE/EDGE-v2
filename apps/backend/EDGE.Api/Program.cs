using Hangfire;
using Serilog;
using EDGE.Application;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure;
using EDGE.Infrastructure.Hubs;
using EDGE.Infrastructure.Authorization;
using EDGE.Api.Middleware;
using EDGE.Api.Services;
using EDGE.Api.Endpoints;
using EDGE.Infrastructure.Printing.Services.Initialization;

// Configure Serilog
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .WriteTo.File("logs/edge_api_log-.txt", rollingInterval: RollingInterval.Day)
    .CreateLogger();

try
{
    Log.Information("Starting NTC-EDGE Web API...");

    var builder = WebApplication.CreateBuilder(args);

    // Standalone CLI utility mode: upload local Printing/Templates/*.pdf to Cloudflare R2 using configured User Secrets / env vars
    if (args.Any(a => string.Equals(a, "--sync-templates", StringComparison.OrdinalIgnoreCase)))
    {
        builder.Configuration.AddUserSecrets(typeof(Program).Assembly, optional: true);
        var exitCode = await EDGE.Infrastructure.Printing.Services.Templates.R2TemplateSyncRunner.RunAsync(builder.Configuration, args);
        Environment.ExitCode = exitCode;
        return;
    }

    // Use Serilog for application logging
    builder.Host.UseSerilog();

    // Add HTTP context accessor (required for extracting active user session details)
    builder.Services.AddHttpContextAccessor();
    builder.Services.AddScoped<ICurrentUserService, CurrentUserService>();
    builder.Services.AddSingleton<IHumanVerificationService, HumanVerificationService>();
    builder.Services.AddScoped<FluentValidation.IValidator<VerifyHumanChallengeRequest>, VerifyHumanChallengeRequestValidator>();

    // Add Clean Architecture layers
    builder.Services.AddApplication();
    builder.Services.AddInfrastructure();

    // Register all IExceptionStrategy implementations automatically from the executing assembly
    builder.Services.AddExceptionStrategies();

    // Configure Clerk JWT Authentication (with Mock Bypass Fallback in Dev)
    builder.Services.AddClerkAuthentication(builder.Configuration);

    builder.Services.AddDynamicAuthorization();
    builder.Services.ConfigureHttpJsonOptions(options =>
    {
        options.SerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
        options.SerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
        options.SerializerOptions.Converters.Add(new EDGE.Application.Common.JsonConverters.UnicodeNormalizingStringJsonConverter());
        options.SerializerOptions.Converters.Add(new EDGE.Application.Common.JsonConverters.FlexibleDateOnlyJsonConverter());
        options.SerializerOptions.Converters.Add(new EDGE.Application.Common.JsonConverters.FlexibleNullableDateOnlyJsonConverter());
        options.SerializerOptions.Converters.Add(new EDGE.Application.Common.JsonConverters.FlexibleGuidJsonConverter());
        options.SerializerOptions.Converters.Add(new EDGE.Application.Common.JsonConverters.FlexibleNullableGuidJsonConverter());
    });

    // Configure OpenAPI
    builder.Services.AddApiOpenApi();

    // Configure CORS
    builder.Services.AddApiCors(builder.Configuration, builder.Environment);

    // Configure Anti-DDoS, ForwardedHeaders, Kestrel payload limits, and Rate Limiting
    builder.AddApiRequestProtection();

    var app = builder.Build();

    // Initialize PDF engine libraries (e.g. iText 7 license configuration)
    app.Services.InitializePdfLibraries();

    // Forward client IP and protocol headers from reverse proxies (Cloudflare, NGINX, ALB)
    app.UseForwardedHeaders();

    // Emit hardened HTTP security response headers on every response
    app.UseMiddleware<SecurityHeadersMiddleware>();

    // Apply CORS before exception handling so even error responses and preflight OPTIONS requests include CORS headers
    app.UseApiCors();

    // Edge request guard: drops exploit probes, denylisted IPs, invalid direct-origin requests, and unauthorized-probe bursts
    app.UseMiddleware<EdgeRequestGuardMiddleware>();

    // Use global exception handling middleware
    app.UseMiddleware<ExceptionHandlingMiddleware>();

    // Prevent browser HTTP disk/memory caching on dynamic API responses unless the endpoint explicitly sets Cache-Control (e.g., versioned report logos)
    app.Use(async (context, next) =>
    {
        if (context.Request.Path.StartsWithSegments("/api"))
        {
            context.Response.OnStarting(() =>
            {
                if (!context.Response.Headers.ContainsKey("Cache-Control"))
                {
                    context.Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0";
                    context.Response.Headers["Pragma"] = "no-cache";
                    context.Response.Headers["Expires"] = "0";
                }
                return Task.CompletedTask;
            });
        }
        await next();
    });

    app.UseAuthentication();
    app.UseRateLimiter();
    app.UseAuthorization();

    // Configure HTTP request pipeline
    if (app.Environment.IsDevelopment())
    {
        app.MapOpenApi().AllowAnonymous();
        app.UseApiScalar();
        app.UseHangfireDashboard("/hangfire");
    }

    app.MapApiEndpoints(includeDemoPrintingEndpoints: app.Environment.IsDevelopment());

    app.MapGet("/", () => "NTC-EDGE Clean Architecture API (.NET 10)").AllowAnonymous();

    // Map SignalR Hubs
    app.MapHub<NotificationHub>("/hubs/notifications");
    app.MapHub<ChatHub>("/hubs/chat");
    app.MapHub<MeetingHub>("/hubs/meet");

    // Register recurring daily renewal reminder job (safe no-op if Hangfire storage is unavailable)
    try
    {
        var recurringJobManager = app.Services.GetService<Hangfire.IRecurringJobManager>();
        recurringJobManager?.AddOrUpdate<EDGE.Infrastructure.Jobs.ProcessExpiringApplicationsJob>(
            "process-expiring-applications-daily",
            job => job.ExecuteAsync(CancellationToken.None),
            Hangfire.Cron.Daily);
    }
    catch (Exception jobEx)
    {
        Log.Warning(jobEx, "Skipped scheduling ProcessExpiringApplicationsJob recurring job.");
    }

    app.Run();
}
catch (Exception ex)
{
    Log.Fatal(ex, "Host terminated unexpectedly");
    throw;
}
finally
{
    Log.CloseAndFlush();
}

public partial class Program { }

