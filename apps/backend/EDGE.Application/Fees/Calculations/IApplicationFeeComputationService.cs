using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Domain.Entities;

namespace EDGE.Application.Fees.Calculations;

public record ApplicationFeeComputationOutcome(
    FeeCalculationResultDto Result,
    ExtractedApplicationFeeInputs Inputs,
    Service? PrimaryService,
    ServiceVariant? PrimaryVariant,
    string? ResolvedFormulaExpression
);

/// <summary>
/// Single Source of Truth (SSOT) application fee computation service shared by
/// Fee Preview (CalculateApplicationFeesQueryHandler) and SOA Persistence (CreateSoaCommandHandler).
/// </summary>
public interface IApplicationFeeComputationService
{
    Task<ApplicationFeeComputationOutcome> ComputeForApplicationAsync(
        Domain.Entities.Application app,
        Guid? targetApplicantId,
        ApplicationFeeExtractOverrides? overrides = null,
        DateTime? asOfDate = null,
        CancellationToken cancellationToken = default);
}
