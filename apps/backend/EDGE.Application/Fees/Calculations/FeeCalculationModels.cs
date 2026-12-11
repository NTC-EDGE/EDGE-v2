using System;
using System.Collections.Generic;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Fees.Calculations;

public record CalculatedFeeLineItemDto(
    string Particular,
    string ItemCode,
    string? Description,
    int ValidityYears,
    int NoOfUnits,
    decimal FeeRate,
    decimal Amount,
    bool IsSurcharge = false,
    bool IsTax = false,
    string? CalculationNote = null,
    int ParticularColumnIndex = 1,
    string? ParticularGroupHeader = null,
    decimal? Percentage = null
);

public record FeeCalculationResultDto(
    string Activity,
    string ApplicationType,
    string? Element,
    string FormulaApplied,
    decimal SubTotal,
    decimal SurchargeAmount,
    decimal TaxAmount,
    decimal TotalAmount,
    List<CalculatedFeeLineItemDto> LineItems,
    ServiceCategoryType? Category = null,
    Guid? ServiceId = null,
    string? ServiceCode = null,
    string? ServiceName = null,
    Guid? ServiceVariantId = null,
    string? ServiceVariantName = null,
    string? StatutoryBasis = null,
    IReadOnlyDictionary<string, string>? ExtractedParameters = null,
    IReadOnlyList<string>? Advisories = null,
    string? CombinationSummary = null,
    string? MatchedRuleName = null,
    Guid? MatchedRuleId = null,
    IReadOnlyList<string>? IgnoredHiddenFieldLabels = null,
    int MultiParticularCount = 1,
    int TotalSoaSheets = 1
);

public record FeeCalculationRequest(
    string Activity,
    string ApplicationType,
    string? Element = null,
    int ValidityYears = 1,
    int NoOfUnits = 1,
    DateTime? ExpirationDate = null,
    int AdditionalServicesCount = 0,
    int NoOfCopies = 1,
    int NoOfChannels = 1,
    DateTime? AsOfDate = null,
    ServiceCategoryType? Category = null,
    Guid? ServiceId = null,
    Guid? ServiceVariantId = null,
    Guid? ElementId = null,
    IReadOnlyList<ServiceFee>? ServiceFees = null,
    IReadOnlyList<ServiceVariantFee>? VariantFees = null,
    IReadOnlyList<ServiceVariantElementFee>? ElementFees = null,
    string? FormulaExpression = null,
    bool ApplyLateRenewalSurcharge = false,
    string? ServiceCode = null,
    string? ServiceName = null,
    string? ServiceVariantName = null,
    decimal? BandwidthKHz = null,
    string? SpectrumAreaTier = null,
    string? FrequencyBand = null,
    decimal? OverrideAnnualSufRate = null,
    bool IncludeAmateurRocCoCollection = false,
    string? PaymentStage = null,
    ExtractedTechnicalContext? TechnicalContext = null,
    IReadOnlyList<ServiceVariantComputationRule>? ComputationRules = null,
    Guid? ActiveFormId = null
);
