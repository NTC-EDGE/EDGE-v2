using System;
using MediatR;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Fees.Calculations;

public record CalculateApplicationFeesQuery(
    Guid ApplicationId,
    Guid? ApplicantId = null,
    int? ValidityYears = null,
    int? NoOfUnits = null,
    DateTime? ExpirationDate = null,
    int? AdditionalServicesCount = null,
    int? NoOfCopies = null,
    int? NoOfChannels = null,
    decimal? BandwidthKHz = null,
    string? SpectrumAreaTier = null,
    string? FrequencyBand = null,
    decimal? OverrideAnnualSufRate = null,
    bool? IncludeAmateurRocCoCollection = null,
    string? PaymentStage = null,
    string? Element = null
) : IRequest<ApiResponse<FeeCalculationResultDto>>;
