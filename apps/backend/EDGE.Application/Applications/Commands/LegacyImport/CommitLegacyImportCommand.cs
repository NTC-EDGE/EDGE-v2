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

public sealed record CommitLegacyImportCommand(
    Guid TargetTenantId,
    Guid ServiceId,
    Guid? ServiceVariantId,
    string SourceSystem,
    string? BatchCode,
    bool SkipDuplicates,
    string ImportedByName,
    Guid? ImportedByUserId,
    string? IpAddress,
    List<LegacyImportRowInputDto> Rows
) : IRequest<ApiResponse<LegacyImportCommitResultDto>>;

public sealed class CommitLegacyImportCommandValidator : AbstractValidator<CommitLegacyImportCommand>
{
    public CommitLegacyImportCommandValidator()
    {
        RuleFor(x => x.TargetTenantId)
            .NotEmpty().WithMessage("A valid regional office tenant is required.");

        RuleFor(x => x.ServiceId)
            .NotEmpty().WithMessage("A target service must be selected before importing legacy rows.");

        RuleFor(x => x.SourceSystem)
            .NotEmpty().WithMessage("Source system label is required (e.g., MS Access, Regional Excel).")
            .MaximumLength(100).WithMessage("Source system name must not exceed 100 characters.");

        RuleFor(x => x.BatchCode)
            .MaximumLength(64).WithMessage("Batch code must not exceed 64 characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.BatchCode));

        RuleFor(x => x.Rows)
            .NotNull().WithMessage("At least one legacy transaction row is required.")
            .Must(r => r != null && r.Count >= 1).WithMessage("Upload at least one row to import.")
            .Must(r => r != null && r.Count <= 500).WithMessage("Maximum 500 rows per import chunk.");
    }
}

public sealed class CommitLegacyImportCommandHandler
    : IRequestHandler<CommitLegacyImportCommand, ApiResponse<LegacyImportCommitResultDto>>
{
    private readonly ILegacyImportRepository _repository;

    public CommitLegacyImportCommandHandler(ILegacyImportRepository repository)
    {
        _repository = repository;
    }

    public async Task<ApiResponse<LegacyImportCommitResultDto>> Handle(
        CommitLegacyImportCommand request,
        CancellationToken cancellationToken)
    {
        var safeSource = string.IsNullOrWhiteSpace(request.SourceSystem)
            ? "Legacy External System"
            : request.SourceSystem.Trim();

        var batchCode = !string.IsNullOrWhiteSpace(request.BatchCode)
            ? request.BatchCode.Trim()
            : $"LEG-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}";

        var importedBy = string.IsNullOrWhiteSpace(request.ImportedByName)
            ? "Regional Officer"
            : request.ImportedByName.Trim();

        var result = await _repository.CommitRowsAsync(
            request.TargetTenantId,
            request.ServiceId,
            request.ServiceVariantId,
            safeSource,
            batchCode,
            request.SkipDuplicates,
            importedBy,
            request.ImportedByUserId,
            request.IpAddress,
            request.Rows ?? new List<LegacyImportRowInputDto>(),
            cancellationToken);

        return ApiResponse<LegacyImportCommitResultDto>.Success(
            result,
            $"Imported {result.ImportedCount} legacy record(s) under batch {result.BatchCode}.");
    }
}
