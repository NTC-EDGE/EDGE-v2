using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Verification.DTOs;
using MediatR;

namespace EDGE.Application.Verification.Queries.SearchIssuedDocuments;

public sealed class SearchIssuedDocumentsQueryHandler
    : IRequestHandler<SearchIssuedDocumentsQuery, ApiResponse<InternalLicenseVerificationSearchResultDto>>
{
    private readonly IDocumentVerificationRepository _repository;

    public SearchIssuedDocumentsQueryHandler(IDocumentVerificationRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<InternalLicenseVerificationSearchResultDto>> Handle(
        SearchIssuedDocumentsQuery request,
        CancellationToken cancellationToken)
    {
        var rawQuery = (request.Query ?? string.Empty).Trim();
        string? detectedQrCode = null;
        var effectiveQuery = rawQuery;

        var looksLikeQrPayload =
            rawQuery.Contains("NTC-VERIFY-", StringComparison.OrdinalIgnoreCase) ||
            rawQuery.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            rawQuery.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
            rawQuery.Contains("/verify", StringComparison.OrdinalIgnoreCase) ||
            rawQuery.Contains("?code=", StringComparison.OrdinalIgnoreCase);

        if (looksLikeQrPayload)
        {
            var extracted = VerificationCodeParser.ExtractNormalizedCode(rawQuery);
            if (!string.IsNullOrWhiteSpace(extracted))
            {
                detectedQrCode = extracted;
                effectiveQuery = extracted;
            }
        }

        var normalizedDocType = string.IsNullOrWhiteSpace(request.DocumentType) ||
                                string.Equals(request.DocumentType.Trim(), "All", StringComparison.OrdinalIgnoreCase)
            ? null
            : request.DocumentType.Trim();

        var normalizedStatus = string.IsNullOrWhiteSpace(request.Status) ||
                               string.Equals(request.Status.Trim(), "All", StringComparison.OrdinalIgnoreCase)
            ? null
            : request.Status.Trim();

        var result = await _repository.SearchInternalIssuedDocumentsAsync(
            query: effectiveQuery,
            detectedQrCode: detectedQrCode,
            documentType: normalizedDocType,
            status: normalizedStatus,
            regionId: request.RegionId,
            callerTenantId: request.CallerTenantId,
            page: request.Page,
            pageSize: request.PageSize,
            cancellationToken: cancellationToken);

        var message = result.TotalCount == 0
            ? $"No official NTC issued record matched '{effectiveQuery}'."
            : $"Found {result.TotalCount} official issued record(s).";

        return ApiResponse<InternalLicenseVerificationSearchResultDto>.Success(result, message);
    }
}
