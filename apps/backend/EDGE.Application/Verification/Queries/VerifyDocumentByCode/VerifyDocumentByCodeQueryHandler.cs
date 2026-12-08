using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Verification.DTOs;
using MediatR;

namespace EDGE.Application.Verification.Queries.VerifyDocumentByCode;

public sealed class VerifyDocumentByCodeQueryHandler
    : IRequestHandler<VerifyDocumentByCodeQuery, ApiResponse<DocumentVerificationDto>>
{
    private readonly IDocumentVerificationRepository _repository;

    public VerifyDocumentByCodeQueryHandler(IDocumentVerificationRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<DocumentVerificationDto>> Handle(
        VerifyDocumentByCodeQuery request,
        CancellationToken cancellationToken)
    {
        var normalized = VerificationCodeParser.ExtractNormalizedCode(request.Code);
        if (string.IsNullOrWhiteSpace(normalized))
        {
            return ApiResponse<DocumentVerificationDto>.Success(new DocumentVerificationDto
            {
                IsValid = false,
                Status = "NotFound",
                StatusMessage = "Please enter or scan a valid NTC document verification code.",
                VerificationCode = string.Empty,
                VerifiedAtUtc = DateTime.UtcNow
            });
        }

        var result = await _repository.FindByVerificationCodeAsync(normalized, cancellationToken);
        if (result == null)
        {
            return ApiResponse<DocumentVerificationDto>.Success(new DocumentVerificationDto
            {
                IsValid = false,
                Status = "NotFound",
                StatusMessage = $"No official NTC record was found matching code '{normalized}'.",
                DocumentCategory = "Unknown",
                VerificationCode = normalized,
                VerifiedAtUtc = DateTime.UtcNow
            });
        }

        return ApiResponse<DocumentVerificationDto>.Success(result, result.StatusMessage);
    }
}
