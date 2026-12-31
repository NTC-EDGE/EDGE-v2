using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using FluentValidation;
using MediatR;

namespace EDGE.Application.Applications.Queries.GetLegacyImportTemplateSchema;

public sealed record GetLegacyImportTemplateSchemaQuery(
    Guid TargetTenantId,
    Guid ServiceId,
    Guid? ServiceVariantId
) : IRequest<ApiResponse<LegacyImportServiceSchemaDto>>;

public sealed class GetLegacyImportTemplateSchemaQueryValidator
    : AbstractValidator<GetLegacyImportTemplateSchemaQuery>
{
    public GetLegacyImportTemplateSchemaQueryValidator()
    {
        RuleFor(x => x.TargetTenantId)
            .NotEmpty().WithMessage("A valid regional office tenant is required.");

        RuleFor(x => x.ServiceId)
            .NotEmpty().WithMessage("A service must be selected to generate the legacy import template schema.");
    }
}

public sealed class GetLegacyImportTemplateSchemaQueryHandler
    : IRequestHandler<GetLegacyImportTemplateSchemaQuery, ApiResponse<LegacyImportServiceSchemaDto>>
{
    private readonly ILegacyImportRepository _repository;

    public GetLegacyImportTemplateSchemaQueryHandler(ILegacyImportRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<LegacyImportServiceSchemaDto>> Handle(
        GetLegacyImportTemplateSchemaQuery request,
        CancellationToken cancellationToken)
    {
        var schema = await _repository.GetTemplateSchemaAsync(
            request.TargetTenantId,
            request.ServiceId,
            request.ServiceVariantId,
            cancellationToken);

        if (schema == null)
        {
            return ApiResponse<LegacyImportServiceSchemaDto>.Fail("Selected service was not found.");
        }

        return ApiResponse<LegacyImportServiceSchemaDto>.Success(
            schema,
            $"Loaded template schema for {schema.ServiceName} ({schema.ScalarFields.Count} field(s), {schema.TabularFields.Count} tabular sheet(s)).");
    }
}
