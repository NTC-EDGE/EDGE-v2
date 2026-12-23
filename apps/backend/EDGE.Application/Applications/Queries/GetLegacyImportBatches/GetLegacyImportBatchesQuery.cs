using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using MediatR;

namespace EDGE.Application.Applications.Queries.GetLegacyImportBatches;

public sealed record GetLegacyImportBatchesQuery(
    Guid TargetTenantId,
    int Page = 1,
    int PageSize = 10
) : IRequest<ApiResponse<LegacyImportBatchesPageDto>>;

public sealed class GetLegacyImportBatchesQueryHandler
    : IRequestHandler<GetLegacyImportBatchesQuery, ApiResponse<LegacyImportBatchesPageDto>>
{
    private readonly ILegacyImportRepository _repository;

    public GetLegacyImportBatchesQueryHandler(ILegacyImportRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<LegacyImportBatchesPageDto>> Handle(
        GetLegacyImportBatchesQuery request,
        CancellationToken cancellationToken)
    {
        var safePage = Math.Max(1, request.Page);
        var safePageSize = Math.Clamp(request.PageSize, 1, 50);

        var result = await _repository.GetImportBatchesAsync(
            request.TargetTenantId,
            safePage,
            safePageSize,
            cancellationToken);

        return ApiResponse<LegacyImportBatchesPageDto>.Success(result);
    }
}
