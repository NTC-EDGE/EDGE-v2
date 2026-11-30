using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Fees.Calculations;

public class ApplicationFeeComputationService : IApplicationFeeComputationService
{
    private readonly IFeeCalculationEngine _calculationEngine;
    private readonly IServiceFeeRepository? _serviceFeeRepository;
    private readonly IServiceVariantFeeRepository? _variantFeeRepository;
    private readonly IServiceVariantElementFeeRepository? _elementFeeRepository;
    private readonly IServiceVariantFormulaRepository? _formulaRepository;
    private readonly IFormRepository? _formRepository;

    public ApplicationFeeComputationService(
        IFeeCalculationEngine calculationEngine,
        IServiceFeeRepository? serviceFeeRepository = null,
        IServiceVariantFeeRepository? variantFeeRepository = null,
        IServiceVariantElementFeeRepository? elementFeeRepository = null,
        IServiceVariantFormulaRepository? formulaRepository = null,
        IFormRepository? formRepository = null)
    {
        _calculationEngine = calculationEngine;
        _serviceFeeRepository = serviceFeeRepository;
        _variantFeeRepository = variantFeeRepository;
        _elementFeeRepository = elementFeeRepository;
        _formulaRepository = formulaRepository;
        _formRepository = formRepository;
    }

    public async Task<ApplicationFeeComputationOutcome> ComputeForApplicationAsync(
        Domain.Entities.Application app,
        Guid? targetApplicantId,
        ApplicationFeeExtractOverrides? overrides = null,
        DateTime? asOfDate = null,
        CancellationToken cancellationToken = default)
    {
        var evalDate = asOfDate ?? DateTime.UtcNow;
        var targetApplicant = targetApplicantId.HasValue && targetApplicantId.Value != Guid.Empty
            ? app.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == targetApplicantId.Value)?.Applicant
            : null;

        var primaryService = targetApplicant?.Service
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryVariant = targetApplicant?.ServiceVariant
            ?? app.ApplicationApplicants?.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);

        var activeServiceForm = _formRepository != null && primaryService != null
            ? ((primaryVariant != null
                ? await _formRepository.GetFormByServiceIdAsync(primaryService.Id, primaryVariant.Id, null, cancellationToken)
                : null) ?? await _formRepository.GetFormByServiceIdAsync(primaryService.Id, cancellationToken))
            : null;

        var inputs = ApplicationFeeInputExtractor.Extract(
            app: app,
            targetApplicantId: targetApplicantId,
            primaryService: primaryService,
            primaryVariant: primaryVariant,
            activeServiceForm: activeServiceForm,
            overrides: overrides,
            asOfDate: evalDate);

        var serviceFees = _serviceFeeRepository != null && primaryService != null
            ? await _serviceFeeRepository.GetAllAsync(serviceId: primaryService.Id, activeOnly: true, cancellationToken: cancellationToken)
            : null;

        var variantFees = _variantFeeRepository != null && primaryVariant != null
            ? await _variantFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken)
            : null;

        var elementFees = _elementFeeRepository != null && primaryVariant != null
            ? await _elementFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken)
            : null;

        string? formulaExpression = null;
        var formulaAppliesSurcharge = false;

        if (_formulaRepository != null)
        {
            if (primaryVariant != null)
            {
                var matchedElement = ResolveMatchingVariantElement(primaryVariant, inputs);
                if (matchedElement != null)
                {
                    var elemFormula = await _formulaRepository.GetElementFormulaAsync(primaryVariant.Id, matchedElement.Id, cancellationToken);
                    if (elemFormula != null && !string.IsNullOrWhiteSpace(elemFormula.FormulaExpression))
                    {
                        formulaExpression = elemFormula.FormulaExpression;
                        formulaAppliesSurcharge = elemFormula.ApplyLateRenewalSurcharge;
                    }
                }

                if (string.IsNullOrWhiteSpace(formulaExpression))
                {
                    var variantFormula = await _formulaRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken);
                    if (variantFormula != null && !string.IsNullOrWhiteSpace(variantFormula.FormulaExpression))
                    {
                        formulaExpression = variantFormula.FormulaExpression;
                        formulaAppliesSurcharge = variantFormula.ApplyLateRenewalSurcharge;
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(formulaExpression) && primaryService != null)
            {
                var serviceFormula = await _formulaRepository.GetServiceFormulaAsync(primaryService.Id, cancellationToken);
                if (serviceFormula != null && !string.IsNullOrWhiteSpace(serviceFormula.FormulaExpression))
                {
                    formulaExpression = serviceFormula.FormulaExpression;
                }
            }
        }

        var applyLateSurcharge = formulaAppliesSurcharge ||
                                 inputs.IsRenewalVariant ||
                                 FeeConstants.FormulaTokens.HasSurcharge(formulaExpression);

        var activity = primaryService?.ServiceCategory?.Name ?? primaryService?.Name ?? "Radio Operator Certificates";
        var appType = primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? "New";

        var calculationRequest = new FeeCalculationRequest(
            Activity: activity,
            ApplicationType: appType,
            Element: inputs.ElementCode ?? inputs.ElementName,
            ValidityYears: inputs.ValidityYears,
            NoOfUnits: inputs.NoOfUnits,
            ExpirationDate: inputs.ExpirationDate,
            AdditionalServicesCount: inputs.AdditionalServicesCount,
            NoOfCopies: inputs.NoOfCopies,
            NoOfChannels: inputs.NoOfChannels,
            AsOfDate: evalDate,
            Category: primaryService?.ServiceCategory?.Type,
            ServiceId: primaryService?.Id,
            ServiceVariantId: primaryVariant?.Id,
            ElementId: inputs.ElementId,
            ServiceFees: serviceFees,
            VariantFees: variantFees,
            ElementFees: elementFees,
            FormulaExpression: formulaExpression,
            ApplyLateRenewalSurcharge: applyLateSurcharge,
            ServiceCode: primaryService?.Code,
            ServiceName: primaryService?.Name,
            ServiceVariantName: primaryVariant?.Description ?? primaryVariant?.Type.ToString(),
            BandwidthKHz: inputs.BandwidthKHz,
            SpectrumAreaTier: inputs.SpectrumAreaTier,
            FrequencyBand: inputs.FrequencyBand,
            OverrideAnnualSufRate: inputs.OverrideAnnualSufRate,
            IncludeAmateurRocCoCollection: inputs.IncludeAmateurRocCoCollection,
            PaymentStage: inputs.PaymentStage
        );

        var computed = _calculationEngine.Calculate(calculationRequest);

        // Apply optional 2-stage payment filter (e.g., FLM Purchase / Demo & Propagate)
        computed = ApplyPaymentStageFilter(computed, inputs.PaymentStage);

        // Attach Engineer Audit Metadata
        var statutoryBasis = ResolveStatutoryBasis(primaryService?.ServiceCategory?.Type, activity, appType);
        var mergedAdvisories = new List<string>(inputs.Advisories);
        if (computed.Advisories != null)
        {
            foreach (var adv in computed.Advisories)
            {
                if (!mergedAdvisories.Contains(adv)) mergedAdvisories.Add(adv);
            }
        }

        computed = computed with
        {
            StatutoryBasis = computed.StatutoryBasis ?? statutoryBasis,
            ExtractedParameters = inputs.ExtractedParameters,
            Advisories = mergedAdvisories.Count > 0 ? mergedAdvisories : null
        };

        return new ApplicationFeeComputationOutcome(
            Result: computed,
            Inputs: inputs,
            PrimaryService: primaryService,
            PrimaryVariant: primaryVariant,
            ResolvedFormulaExpression: formulaExpression ?? computed.FormulaApplied
        );
    }

    private static ServiceVariantElement? ResolveMatchingVariantElement(ServiceVariant variant, ExtractedApplicationFeeInputs inputs)
    {
        var elements = variant.ServiceVariantElements?.Where(e => e != null && !e.IsDeleted).ToList();
        if (elements == null || elements.Count == 0) return null;

        if (inputs.ElementId.HasValue)
        {
            var byId = elements.FirstOrDefault(e => e.Id == inputs.ElementId.Value);
            if (byId != null) return byId;
        }

        if (!string.IsNullOrWhiteSpace(inputs.ElementCode))
        {
            var byCode = elements.FirstOrDefault(e =>
                string.Equals(e.Code, inputs.ElementCode, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(e.Description, inputs.ElementCode, StringComparison.OrdinalIgnoreCase));
            if (byCode != null) return byCode;
        }

        return elements.FirstOrDefault();
    }

    private static FeeCalculationResultDto ApplyPaymentStageFilter(FeeCalculationResultDto result, string? paymentStage)
    {
        if (string.IsNullOrWhiteSpace(paymentStage) ||
            paymentStage.Equals("Full", StringComparison.OrdinalIgnoreCase))
        {
            return result;
        }

        List<CalculatedFeeLineItemDto> filtered;
        if (paymentStage.Equals("Stage1FilingOnly", StringComparison.OrdinalIgnoreCase))
        {
            filtered = result.LineItems
                .Where(li => FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.FilingFee)
                .ToList();
            if (filtered.Count == 0) return result;
        }
        else if (paymentStage.Equals("Stage2Balance", StringComparison.OrdinalIgnoreCase))
        {
            filtered = result.LineItems
                .Where(li => FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) != FeeConstants.Codes.FilingFee)
                .ToList();
            if (filtered.Count == 0) return result;
        }
        else
        {
            return result;
        }

        var subTotal = SurchargeCalculator.RoundCurrency(filtered.Where(li => !li.IsSurcharge && !li.IsTax).Sum(li => li.Amount));
        var surTotal = SurchargeCalculator.RoundCurrency(filtered.Where(li => li.IsSurcharge).Sum(li => li.Amount));
        var taxTotal = SurchargeCalculator.RoundCurrency(filtered.Where(li => li.IsTax).Sum(li => li.Amount));
        var total = SurchargeCalculator.RoundCurrency(filtered.Sum(li => li.Amount));

        return result with
        {
            LineItems = filtered,
            SubTotal = subTotal,
            SurchargeAmount = surTotal,
            TaxAmount = taxTotal,
            TotalAmount = total
        };
    }

    private static string ResolveStatutoryBasis(ServiceCategoryType? category, string activity, string appType)
    {
        var combined = $"{activity} {appType}".ToUpperInvariant();
        if (category == ServiceCategoryType.Exam || combined.Contains("EXAM"))
            return "NTC MC 19-12-2000; NTC Regional Offices CCT 3rd Ed. (July 1, 2026) p. 7 (No DST)";
        if (combined.Contains("RFID") || combined.Contains("SRD") || combined.Contains("WDN"))
            return "NTC MC 03-08-2013, 03-05-2007, 03-08-2006; RA 10963 Sec. 2 XIV; CCT 3rd Ed. p. 93";
        if (combined.Contains("FLM") || combined.Contains("FIXED") || combined.Contains("MICROWAVE") || combined.Contains("VSAT") || combined.Contains("TRUNKED"))
            return "NTC MC 19-12-2000; RA 7925; MC 10-10-97 / 002-09-2021 / 003-03-2026; RA 10963 Sec. 2 XIV; CCT 3rd Ed. pp. 51-70";
        if (combined.Contains("AMATEUR"))
            return "NTC MC 19-12-2000; MC 03-08-2012; RA 10963 Sec. 2 XIV; CCT 3rd Ed. pp. 24-26";
        if (combined.Contains("CPE") || combined.Contains("MOBILE PHONE") || combined.Contains("DEALER"))
            return "NTC MC 19-12-2000; RA 10963 Sec. 2 XIV; CCT 3rd Ed. pp. 89-90";

        return "NTC MC 19-12-2000; RA 10963 Sec. 2 XIV; NTC Regional Offices CCT 3rd Ed. (July 1, 2026)";
    }
}
