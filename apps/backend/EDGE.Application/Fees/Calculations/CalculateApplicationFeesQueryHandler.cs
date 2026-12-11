using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Fees.Calculations;

public class CalculateApplicationFeesQueryHandler : IRequestHandler<CalculateApplicationFeesQuery, ApiResponse<FeeCalculationResultDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IApplicationFeeComputationService _computationService;

    public CalculateApplicationFeesQueryHandler(
        IApplicationFullRepository repository,
        IFeeCalculationEngine calculationEngine,
        IServiceFeeRepository? serviceFeeRepository = null,
        IServiceVariantFeeRepository? variantFeeRepository = null,
        IServiceVariantElementFeeRepository? elementFeeRepository = null,
        IServiceVariantFormulaRepository? formulaRepository = null,
        IFormRepository? formRepository = null,
        IApplicationFeeComputationService? computationService = null)
    {
        _repository = repository;
        _computationService = computationService ?? new ApplicationFeeComputationService(
            calculationEngine,
            serviceFeeRepository,
            variantFeeRepository,
            elementFeeRepository,
            formulaRepository,
            formRepository);
    }

    public async Task<ApiResponse<FeeCalculationResultDto>> Handle(CalculateApplicationFeesQuery request, CancellationToken cancellationToken)
    {
        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<FeeCalculationResultDto>.Fail($"Application with ID {request.ApplicationId} was not found.");
        }

        var overrides = new ApplicationFeeExtractOverrides(
            ValidityYears: request.ValidityYears,
            NoOfUnits: request.NoOfUnits,
            ExpirationDate: request.ExpirationDate,
            AdditionalServicesCount: request.AdditionalServicesCount,
            NoOfCopies: request.NoOfCopies,
            NoOfChannels: request.NoOfChannels,
            BandwidthKHz: request.BandwidthKHz,
            SpectrumAreaTier: request.SpectrumAreaTier,
            FrequencyBand: request.FrequencyBand,
            OverrideAnnualSufRate: request.OverrideAnnualSufRate,
            IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
            PaymentStage: request.PaymentStage,
            Element: request.Element
        );

        var outcome = await _computationService.ComputeForApplicationAsync(
            app: app,
            targetApplicantId: request.ApplicantId,
            overrides: overrides,
            asOfDate: DateTime.UtcNow,
            cancellationToken: cancellationToken);

        return ApiResponse<FeeCalculationResultDto>.Success(outcome.Result);
    }
}
