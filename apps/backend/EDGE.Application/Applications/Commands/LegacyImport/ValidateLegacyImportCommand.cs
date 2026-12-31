using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using FluentValidation;
using MediatR;

namespace EDGE.Application.Applications.Commands.LegacyImport;

public sealed record ValidateLegacyImportCommand(
    Guid TargetTenantId,
    Guid ServiceId,
    Guid? ServiceVariantId,
    string? SourceSystem,
    List<LegacyImportRowInputDto> Rows,
    List<LegacyImportOrphanChildRowDto>? OrphanChildRows = null
) : IRequest<ApiResponse<LegacyImportValidationResultDto>>;

public sealed class ValidateLegacyImportCommandValidator : AbstractValidator<ValidateLegacyImportCommand>
{
    public ValidateLegacyImportCommandValidator()
    {
        RuleFor(x => x.TargetTenantId)
            .NotEmpty().WithMessage("A valid regional office tenant is required.");

        RuleFor(x => x.ServiceId)
            .NotEmpty().WithMessage("A target service must be selected before validating legacy rows.");

        RuleFor(x => x.SourceSystem)
            .MaximumLength(100).WithMessage("Source system name must not exceed 100 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.SourceSystem));

        RuleFor(x => x.Rows)
            .NotNull().WithMessage("At least one legacy transaction row is required.")
            .Must(r => r != null && r.Count >= 1).WithMessage("Upload at least one row to validate.")
            .Must(r => r != null && r.Count <= 500).WithMessage("Maximum 500 rows per validation batch.");
    }
}

public sealed class ValidateLegacyImportCommandHandler
    : IRequestHandler<ValidateLegacyImportCommand, ApiResponse<LegacyImportValidationResultDto>>
{
    private readonly ILegacyImportRepository _repository;

    public ValidateLegacyImportCommandHandler(ILegacyImportRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<LegacyImportValidationResultDto>> Handle(
        ValidateLegacyImportCommand request,
        CancellationToken cancellationToken)
    {
        var result = await _repository.ValidateRowsAsync(
            request.TargetTenantId,
            request.ServiceId,
            request.ServiceVariantId,
            request.Rows ?? new List<LegacyImportRowInputDto>(),
            request.OrphanChildRows,
            cancellationToken);

        return ApiResponse<LegacyImportValidationResultDto>.Success(
            result,
            $"Validated {result.TotalRows} row(s): {result.ValidCount} valid, {result.DuplicateCount} duplicate, {result.ErrorCount} error(s).");
    }
}
