using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Verification;
using EDGE.Application.Verification.DTOs;
using EDGE.Application.Verification.Queries.SearchIssuedDocuments;
using EDGE.Application.Verification.Queries.VerifyDocumentByCode;
using FluentValidation;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EDGE.Api.Endpoints.Verification;

public static class DocumentVerificationEndpoints
{
    public static RouteGroupBuilder MapDocumentVerificationEndpoints(this RouteGroupBuilder group)
    {
        var verify = group.MapGroup("verify")
            .WithTags("Document Verification");

        verify.MapGet("/internal/search", SearchInternalIssuedDocuments)
            .RequireAuthorization()
            .WithName("SearchInternalIssuedDocuments")
            .WithSummary("Search nationwide official NTC issued licenses, permits, and certificates (internal officers only)")
            .WithDescription("Authenticated cross-region verification lookup for evaluators and authorized internal officers to verify submitted licenses, permits, certificates, call signs, QR codes, or applicant names and inspect issuing regional office.")
            .Produces<ApiResponse<InternalLicenseVerificationSearchResultDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden);

        verify.MapGet("/", VerifyByQuery)
            .AllowAnonymous()
            .WithName("VerifyDocumentByQuery")
            .WithSummary("Verify official NTC document by QR code query parameter")
            .WithDescription("Public read-only verification endpoint for NTC Licenses, Certificates, Permits, Official Receipts, SOAs, and Orders of Payment.")
            .Produces<ApiResponse<DocumentVerificationDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        verify.MapGet("/{code}", VerifyByRoute)
            .AllowAnonymous()
            .WithName("VerifyDocumentByRoute")
            .WithSummary("Verify official NTC document by QR verification code")
            .WithDescription("Public read-only verification endpoint returning privacy-safe authenticity status for NTC accountable forms.")
            .Produces<ApiResponse<DocumentVerificationDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        return group;
    }

    [AllowAnonymous]
    public static async Task<IResult> VerifyByQuery(
        [FromQuery] string? code,
        IValidator<VerifyDocumentByCodeQuery> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var query = new VerifyDocumentByCodeQuery(code ?? string.Empty);
        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        return Results.Ok(result);
    }

    [AllowAnonymous]
    public static async Task<IResult> VerifyByRoute(
        string code,
        IValidator<VerifyDocumentByCodeQuery> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var query = new VerifyDocumentByCodeQuery(code ?? string.Empty);
        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        return Results.Ok(result);
    }

    [Authorize]
    public static async Task<IResult> SearchInternalIssuedDocuments(
        [FromQuery] string? q,
        [FromQuery] string? documentType,
        [FromQuery] string? status,
        [FromQuery] Guid? regionId,
        [FromQuery] int? page,
        [FromQuery] int? pageSize,
        IUserAuthorizationService authService,
        ICurrentUserService currentUserService,
        IValidator<SearchIssuedDocumentsQuery> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var isAuthorizedOfficer = await InternalVerificationAccessGuard.CanAccessAsync(
            currentUserService,
            authService,
            cancellationToken);

        if (!isAuthorizedOfficer)
        {
            return Results.Forbid();
        }

        var query = new SearchIssuedDocumentsQuery(
            Query: q ?? string.Empty,
            DocumentType: documentType,
            Status: status,
            RegionId: regionId,
            CallerTenantId: currentUserService.TenantId,
            Page: page ?? 1,
            PageSize: pageSize ?? 10);

        var validationResult = await validator.ValidateAsync(query, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(query, cancellationToken);
        return Results.Ok(result);
    }
}
