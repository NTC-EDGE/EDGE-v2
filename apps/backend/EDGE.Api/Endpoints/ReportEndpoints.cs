using System;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.Common.Models;
using EDGE.Application.Reports.DTOs;
using EDGE.Application.Reports.Queries.GenerateStatutoryReportExcel;
using EDGE.Application.Reports.Queries.GenerateStatutoryReportPdf;
using EDGE.Application.Reports.Queries.GetExpiringAuthorizationsReport;
using EDGE.Application.Reports.Queries.GetOpReport;
using EDGE.Application.Reports.Queries.GetOperationalReportStatistics;
using EDGE.Application.Reports.Queries.GetSoaReport;
using EDGE.Application.Reports.Queries.GetStaffProcessingReport;

namespace EDGE.Api.Endpoints;

public static class ReportEndpoints
{
    public static void MapReportEndpoints(this IEndpointRouteBuilder routes)
    {
        var group = routes.MapGroup("/reports")
            .WithTags("Reports")
            .RequireAuthorization();

        group.MapGet("/statistics", GetOperationalReportStatistics)
            .WithName("GetOperationalReportStatistics")
            .WithSummary("Retrieve aggregated operational report statistics and statutory filing metrics.")
            .Produces<ApiResponse<OperationalReportStatisticsDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/staff-processing", GetStaffProcessingReport)
            .WithName("GetStaffProcessingReport")
            .WithSummary("Retrieve per-officer application processing summary and optional detailed action ledger.")
            .Produces<ApiResponse<StaffProcessingReportDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/expiring-authorizations", GetExpiringAuthorizationsReport)
            .WithName("GetExpiringAuthorizationsReport")
            .WithSummary("Retrieve expired and expiring licenses, permits, certificates, and accreditations with application/service filters.")
            .Produces<ApiResponse<ExpiringAuthorizationsReportDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/soa-register", GetSoaReport)
            .WithName("GetSoaReport")
            .WithSummary("Retrieve Statement of Account (SOA) summary and register report.")
            .Produces<ApiResponse<SoaReportDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/op-register", GetOpReport)
            .WithName("GetOpReport")
            .WithSummary("Retrieve Order of Payment (OP) summary and register report.")
            .Produces<ApiResponse<OpReportDto>>(StatusCodes.Status200OK)
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/statutory/print", PrintStatutoryReport)
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("PrintStatutoryReport")
            .WithSummary("Generate and stream an official QuestPDF vector statutory report document.")
            .Produces(StatusCodes.Status200OK, contentType: "application/pdf")
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/statutory/download", (
            [FromQuery] string? code,
            [FromQuery] Guid? tenantId,
            [FromQuery] string? period,
            [FromQuery] DateTime? startDate,
            [FromQuery] DateTime? endDate,
            [FromQuery] string? secondaryFilter,
            [FromQuery] string? fieldOffices,
            [FromQuery] string? format,
            [FromQuery] string? serviceType,
            [FromQuery] string? roleFilter,
            [FromQuery] string? expiryStatus,
            [FromQuery] string? documentType,
            [FromQuery] string? renewalStatus,
            [FromQuery] string? billingStatus,
            [FromQuery] string? filingIntent,
            [FromQuery] string? paymentMethod,
            HttpContext httpContext,
            IMediator mediator,
            IValidator<GenerateStatutoryReportPdfQuery> validator,
            CancellationToken cancellationToken) =>
            PrintStatutoryReport(
                code,
                tenantId,
                period,
                startDate,
                endDate,
                secondaryFilter,
                fieldOffices,
                format,
                serviceType,
                roleFilter,
                expiryStatus,
                documentType,
                renewalStatus,
                billingStatus,
                filingIntent,
                paymentMethod,
                httpContext,
                mediator,
                validator,
                download: true,
                cancellationToken))
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("DownloadStatutoryReport")
            .WithSummary("Download an official QuestPDF vector statutory report document.")
            .Produces(StatusCodes.Status200OK, contentType: "application/pdf")
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        group.MapGet("/statutory/excel", DownloadStatutoryReportExcel)
            .RequireRateLimiting(EDGE.Api.Services.RateLimitPolicies.HeavyCompute)
            .WithName("DownloadStatutoryReportExcel")
            .WithSummary("Download an official ARTA CSM Excel (.xlsx) workbook matching the official ARTA template.")
            .Produces(StatusCodes.Status200OK, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            .ProducesValidationProblem(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);
    }

    public static async Task<IResult> GetOperationalReportStatistics(
        Guid? tenantId,
        string? periodMode,
        DateTime? startDate,
        DateTime? endDate,
        int? year,
        int? quarter,
        int? month,
        string? category,
        string? fieldOffices,
        IMediator mediator,
        IValidator<GetOperationalReportStatisticsQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GetOperationalReportStatisticsQuery(
            TenantId: tenantId,
            PeriodMode: periodMode,
            StartDate: startDate,
            EndDate: endDate,
            Year: year,
            Quarter: quarter,
            Month: month,
            Category: category,
            FieldOffices: fieldOffices
        );

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    public static async Task<IResult> GetStaffProcessingReport(
        [FromQuery] Guid? tenantId,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? fieldOffices,
        [FromQuery] string? roleFilter,
        [FromQuery] Guid? officerUserId,
        [FromQuery] string? officerName,
        [FromQuery] bool? includeDetails,
        IMediator mediator,
        IValidator<GetStaffProcessingReportQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GetStaffProcessingReportQuery(
            TenantId: tenantId,
            StartDate: startDate,
            EndDate: endDate,
            FieldOffices: fieldOffices,
            RoleFilter: roleFilter,
            OfficerUserId: officerUserId,
            OfficerName: officerName,
            IncludeDetails: includeDetails ?? false);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    public static async Task<IResult> GetExpiringAuthorizationsReport(
        [FromQuery] Guid? tenantId,
        [FromQuery] string? expiryStatus,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? fieldOffices,
        [FromQuery] string? documentType,
        [FromQuery] string? serviceName,
        [FromQuery] string? renewalStatus,
        IMediator mediator,
        IValidator<GetExpiringAuthorizationsReportQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GetExpiringAuthorizationsReportQuery(
            TenantId: tenantId,
            ExpiryStatus: expiryStatus,
            StartDate: startDate,
            EndDate: endDate,
            FieldOffices: fieldOffices,
            DocumentType: documentType,
            ServiceName: serviceName,
            RenewalStatus: renewalStatus);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    public static async Task<IResult> GetSoaReport(
        [FromQuery] Guid? tenantId,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? fieldOffices,
        [FromQuery] string? soaStatus,
        [FromQuery] string? filingIntent,
        [FromQuery] string? serviceName,
        IMediator mediator,
        IValidator<GetSoaReportQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GetSoaReportQuery(
            TenantId: tenantId,
            StartDate: startDate,
            EndDate: endDate,
            FieldOffices: fieldOffices,
            SoaStatus: soaStatus,
            FilingIntent: filingIntent,
            ServiceName: serviceName);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    public static async Task<IResult> GetOpReport(
        [FromQuery] Guid? tenantId,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? fieldOffices,
        [FromQuery] string? opStatus,
        [FromQuery] string? paymentMethod,
        [FromQuery] string? serviceName,
        IMediator mediator,
        IValidator<GetOpReportQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GetOpReportQuery(
            TenantId: tenantId,
            StartDate: startDate,
            EndDate: endDate,
            FieldOffices: fieldOffices,
            OpStatus: opStatus,
            PaymentMethod: paymentMethod,
            ServiceName: serviceName);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        return Results.Ok(result);
    }

    public static async Task<IResult> PrintStatutoryReport(
        [FromQuery] string? code,
        [FromQuery] Guid? tenantId,
        [FromQuery] string? period,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? secondaryFilter,
        [FromQuery] string? fieldOffices,
        [FromQuery] string? format,
        [FromQuery] string? serviceType,
        [FromQuery] string? roleFilter,
        [FromQuery] string? expiryStatus,
        [FromQuery] string? documentType,
        [FromQuery] string? renewalStatus,
        [FromQuery] string? billingStatus,
        [FromQuery] string? filingIntent,
        [FromQuery] string? paymentMethod,
        HttpContext httpContext,
        IMediator mediator,
        IValidator<GenerateStatutoryReportPdfQuery> validator,
        [FromQuery] bool? download = null,
        CancellationToken cancellationToken = default)
    {
        var query = new GenerateStatutoryReportPdfQuery(
            Code: code,
            TenantId: tenantId,
            Period: period,
            StartDate: startDate,
            EndDate: endDate,
            SecondaryFilter: secondaryFilter,
            FieldOffices: fieldOffices,
            Format: format,
            ServiceType: serviceType,
            RoleFilter: roleFilter,
            ExpiryStatus: expiryStatus,
            DocumentType: documentType,
            RenewalStatus: renewalStatus,
            BillingStatus: billingStatus,
            FilingIntent: filingIntent,
            PaymentMethod: paymentMethod);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded || result.Data == null)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        var pdfResult = result.Data;
        var safeFileName = EDGE.Application.Common.Helpers.HttpFileNameHelper.SanitizeAsciiPdfFileName(pdfResult.FileName, "Report.pdf");
        if (download == true)
        {
            return Results.File(pdfResult.PdfBytes, "application/pdf", safeFileName);
        }

        httpContext.Response.Headers.ContentDisposition = EDGE.Application.Common.Helpers.HttpFileNameHelper.BuildInlineContentDisposition(pdfResult.FileName, "Report.pdf");
        return Results.File(pdfResult.PdfBytes, "application/pdf", enableRangeProcessing: true);
    }

    public static async Task<IResult> DownloadStatutoryReportExcel(
        [FromQuery] string? code,
        [FromQuery] Guid? tenantId,
        [FromQuery] string? period,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        [FromQuery] string? secondaryFilter,
        [FromQuery] string? fieldOffices,
        IMediator mediator,
        IValidator<GenerateStatutoryReportExcelQuery> validator,
        CancellationToken cancellationToken)
    {
        var query = new GenerateStatutoryReportExcelQuery(
            Code: code,
            TenantId: tenantId,
            Period: period,
            StartDate: startDate,
            EndDate: endDate,
            SecondaryFilter: secondaryFilter,
            FieldOffices: fieldOffices);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        if (!result.Succeeded || result.Data == null)
        {
            if (result.Message != null && result.Message.StartsWith("403", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Forbid();
            }
            if (result.Message != null && result.Message.StartsWith("401", StringComparison.OrdinalIgnoreCase))
            {
                return Results.Unauthorized();
            }
            return Results.BadRequest(result);
        }

        var excelResult = result.Data;
        var safeFileName = EDGE.Application.Common.Helpers.HttpFileNameHelper.SanitizeAsciiExcelFileName(excelResult.FileName, "ARTA_CSM_Report.xlsx");
        return Results.File(
            excelResult.ExcelBytes,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            safeFileName);
    }
}
