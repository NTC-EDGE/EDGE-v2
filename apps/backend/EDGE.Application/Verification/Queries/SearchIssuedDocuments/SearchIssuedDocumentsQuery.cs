using System;
using EDGE.Application.Common.Models;
using EDGE.Application.Verification.DTOs;
using MediatR;

namespace EDGE.Application.Verification.Queries.SearchIssuedDocuments;

public sealed record SearchIssuedDocumentsQuery(
    string Query,
    string? DocumentType = null,
    string? Status = null,
    Guid? RegionId = null,
    Guid? CallerTenantId = null,
    int Page = 1,
    int PageSize = 10
) : IRequest<ApiResponse<InternalLicenseVerificationSearchResultDto>>;
