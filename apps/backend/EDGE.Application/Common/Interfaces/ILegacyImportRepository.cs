using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;

namespace EDGE.Application.Common.Interfaces;

public interface ILegacyImportRepository
{
    Task<LegacyImportServiceSchemaDto?> GetTemplateSchemaAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        CancellationToken cancellationToken = default);

    Task<LegacyImportValidationResultDto> ValidateRowsAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        IReadOnlyList<LegacyImportRowInputDto> rows,
        IReadOnlyList<LegacyImportOrphanChildRowDto>? orphanChildRows = null,
        CancellationToken cancellationToken = default);

    Task<LegacyImportCommitResultDto> CommitRowsAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        string sourceSystem,
        string batchCode,
        bool skipDuplicates,
        string importedByName,
        Guid? importedByUserId,
        string? ipAddress,
        IReadOnlyList<LegacyImportRowInputDto> rows,
        CancellationToken cancellationToken = default);

    Task<LegacyImportBatchesPageDto> GetImportBatchesAsync(
        Guid targetTenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);
}
