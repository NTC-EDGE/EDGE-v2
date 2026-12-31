using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Verification.DTOs;

namespace EDGE.Application.Common.Interfaces;

public interface IDocumentVerificationRepository
{
    Task<DocumentVerificationDto?> FindByVerificationCodeAsync(
        string normalizedCode,
        CancellationToken cancellationToken = default);

    Task<InternalLicenseVerificationSearchResultDto> SearchInternalIssuedDocumentsAsync(
        string query,
        string? detectedQrCode,
        string? documentType,
        string? status,
        Guid? regionId,
        Guid? callerTenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);
}
