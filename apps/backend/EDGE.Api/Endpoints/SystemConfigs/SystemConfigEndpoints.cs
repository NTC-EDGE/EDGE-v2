using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Authorization;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.SystemConfigs.Commands.ResetReportLogo;
using EDGE.Application.SystemConfigs.Commands.SendTestEmail;
using EDGE.Application.SystemConfigs.Commands.UpdateSystemConfig;
using EDGE.Application.SystemConfigs.Commands.UploadReportLogo;
using EDGE.Application.SystemConfigs.Queries.GetSystemConfigs;
using EDGE.Application.SystemConfigs.DTOs;

namespace EDGE.Api.Endpoints.SystemConfigs;

public static class SystemConfigEndpoints
{
    public static RouteGroupBuilder MapSystemConfigEndpoints(this RouteGroupBuilder group)
    {
        var configs = group.MapGroup("system-config")
            .WithTags("System Configuration");

        configs.MapGet("/", GetSystemConfigs)
            .WithName("GetSystemConfigs")
            .WithSummary("Get system configurations")
            .WithDescription("Retrieves paginated application system configurations or filtered by category.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<SystemConfigDto>>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        configs.MapGet("/public", GetPublicSystemConfigs)
            .WithName("GetPublicSystemConfigs")
            .WithSummary("Get public system settings")
            .WithDescription("Retrieves non-sensitive public system settings such as maintenance mode, system title, and logo.")
            .Produces<EDGE.Application.Common.Models.PaginatedApiResponse<SystemConfigDto>>(StatusCodes.Status200OK);

        configs.MapPut("/", UpdateSystemConfig)
            .WithName("UpdateSystemConfig")
            .WithSummary("Update system configuration setting")
            .WithDescription("Updates value or description for a specific configuration key.")
            .Produces<SystemConfigDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        configs.MapGet("/report-logos", GetReportLogosConfiguration)
            .WithName("GetReportLogosConfiguration")
            .WithSummary("Get configured report logo metadata")
            .WithDescription("Retrieves metadata and active URLs for all configurable report seal slots.")
            .Produces<ReportLogosConfigurationDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        configs.MapGet("/report-logos/{slot}", GetReportLogoImage)
            .WithName("GetReportLogoImage")
            .WithSummary("Get active report logo image")
            .WithDescription("Serves the active report seal image (custom uploaded or built-in default) for PDF and HTML reports.")
            .Produces(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status304NotModified)
            .Produces(StatusCodes.Status404NotFound);

        configs.MapPost("/report-logos/{slot}", UploadReportLogo)
            .DisableAntiforgery()
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.FileUpload)
            .Accepts<IFormFile>("multipart/form-data")
            .WithName("UploadReportLogo")
            .WithSummary("Upload custom report logo")
            .WithDescription("Uploads and activates a custom PNG, JPEG, or WebP seal image for a report logo slot.")
            .Produces<ReportLogoMetadataDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        configs.MapDelete("/report-logos/{slot}", ResetReportLogo)
            .WithName("ResetReportLogo")
            .WithSummary("Reset report logo to built-in default")
            .WithDescription("Removes the custom uploaded image for a report logo slot and restores the built-in default seal.")
            .Produces<ReportLogoMetadataDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        configs.MapPost("/email/test", SendTestEmail)
            .WithName("SendTestEmail")
            .WithSummary("Send SMTP test email")
            .WithDescription("Tests outbound SMTP configuration by dispatching a diagnostic test email and returning connection details.")
            .Produces<EmailDispatchResult>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        return group;
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetSystemConfigs(
        IMediator mediator,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 100,
        [FromQuery] string? searchTerm = null,
        [FromQuery] string? category = null)
    {
        var result = await mediator.Send(new GetSystemConfigsQuery(pageNumber, pageSize, searchTerm, category, PublicOnly: false));
        return Results.Ok(result);
    }

    [AllowAnonymous]
    public static async Task<IResult> GetPublicSystemConfigs(
        IMediator mediator,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 100)
    {
        var result = await mediator.Send(new GetSystemConfigsQuery(pageNumber, pageSize, Category: null, PublicOnly: true));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UpdateSystemConfig(
        UpdateSystemConfigCommand command,
        IValidator<UpdateSystemConfigCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> SendTestEmail(
        SendTestEmailCommand command,
        IValidator<SendTestEmailCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> GetReportLogosConfiguration(
        IReportLogoProvider logoProvider,
        CancellationToken cancellationToken)
    {
        var config = await logoProvider.GetConfigurationAsync(cancellationToken);
        return Results.Ok(config);
    }

    [AllowAnonymous]
    public static async Task<IResult> GetReportLogoImage(
        [FromRoute] string slot,
        HttpContext httpContext,
        IReportLogoProvider logoProvider,
        CancellationToken cancellationToken)
    {
        if (!ReportLogoSlots.TryParse(slot, out var parsedSlot))
        {
            return Results.NotFound(new { message = $"Unknown report logo slot '{slot}'." });
        }

        var asset = await logoProvider.GetLogoAssetAsync(parsedSlot, cancellationToken);
        if (asset.Bytes.Length == 0)
        {
            return Results.NotFound(new { message = "Report logo asset is unavailable." });
        }

        var etag = $"\"report-logo-{asset.SlotKey}-{asset.Version}\"";
        var requestEtag = httpContext.Request.Headers.IfNoneMatch.ToString();
        if (!string.IsNullOrWhiteSpace(requestEtag) &&
            string.Equals(requestEtag.Trim(), etag, StringComparison.Ordinal))
        {
            httpContext.Response.Headers.ETag = etag;
            return Results.StatusCode(StatusCodes.Status304NotModified);
        }

        var hasVersionQuery = !string.IsNullOrWhiteSpace(httpContext.Request.Query["v"].ToString());
        httpContext.Response.Headers.ETag = etag;
        httpContext.Response.Headers.CacheControl = hasVersionQuery
            ? "public, max-age=31536000, immutable"
            : "public, max-age=300";

        return Results.File(asset.Bytes, asset.ContentType);
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> UploadReportLogo(
        [FromRoute] string slot,
        [FromForm] IFormFile? file,
        IValidator<UploadReportLogoCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        if (file == null)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["file"] = ["Please select an image file to upload."]
            });
        }

        if (file.Length > UploadReportLogoCommandValidator.MaxFileSizeBytes)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["file"] = ["Logo image must not exceed 2 MB."]
            });
        }

        byte[] fileBytes;
        await using (var stream = file.OpenReadStream())
        using (var ms = new MemoryStream())
        {
            await stream.CopyToAsync(ms, cancellationToken);
            fileBytes = ms.ToArray();
        }

        var command = new UploadReportLogoCommand(
            slot,
            file.FileName ?? $"{slot}.png",
            file.ContentType ?? "application/octet-stream",
            fileBytes);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command, cancellationToken);
            return Results.Ok(result);
        }
        catch (ArgumentException ex)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["file"] = [ex.Message]
            });
        }
    }

    [HasPermission(Permissions.SystemAdmin)]
    public static async Task<IResult> ResetReportLogo(
        [FromRoute] string slot,
        IValidator<ResetReportLogoCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ResetReportLogoCommand(slot);
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return Results.Ok(result);
    }
}
