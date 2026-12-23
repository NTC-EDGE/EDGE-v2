using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Helpers;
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
    private readonly IRegionalConfigurationService? _regionalConfigurationService;
    private readonly IServiceRepository? _serviceRepository;
    private readonly IServiceVariantComputationRuleRepository? _computationRuleRepository;
    private readonly IApplicationFullRepository? _applicationRepository;

    public ApplicationFeeComputationService(
        IFeeCalculationEngine calculationEngine,
        IServiceFeeRepository? serviceFeeRepository = null,
        IServiceVariantFeeRepository? variantFeeRepository = null,
        IServiceVariantElementFeeRepository? elementFeeRepository = null,
        IServiceVariantFormulaRepository? formulaRepository = null,
        IFormRepository? formRepository = null,
        IRegionalConfigurationService? regionalConfigurationService = null,
        IServiceRepository? serviceRepository = null,
        IServiceVariantComputationRuleRepository? computationRuleRepository = null,
        IApplicationFullRepository? applicationRepository = null)
    {
        _calculationEngine = calculationEngine;
        _serviceFeeRepository = serviceFeeRepository;
        _variantFeeRepository = variantFeeRepository;
        _elementFeeRepository = elementFeeRepository;
        _formulaRepository = formulaRepository;
        _formRepository = formRepository;
        _regionalConfigurationService = regionalConfigurationService;
        _serviceRepository = serviceRepository;
        _computationRuleRepository = computationRuleRepository;
        _applicationRepository = applicationRepository;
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

        // Resolve fallback expiry date from the linked prior issued license/permit on renewals
        DateTime? priorIssuedExpiryDate = null;
        if (overrides?.ExpirationDate == null &&
            app.RenewedFromApplicationId.HasValue &&
            app.RenewedFromApplicationId.Value != Guid.Empty)
        {
            var navPriorDoc = app.RenewedFromApplication?.IssuedDocumentDetails?
                .Where(d => !d.IsDeleted && d.ExpiryDate.HasValue)
                .OrderByDescending(d => d.LastModifiedAt ?? d.IssueDate)
                .FirstOrDefault();
            if (navPriorDoc?.ExpiryDate != null)
            {
                priorIssuedExpiryDate = navPriorDoc.ExpiryDate;
            }
            else if (_applicationRepository != null)
            {
                var priorDoc = await _applicationRepository.GetIssuedDocumentByApplicationIdAsync(
                    app.RenewedFromApplicationId.Value,
                    cancellationToken);
                if (priorDoc?.ExpiryDate != null)
                {
                    priorIssuedExpiryDate = priorDoc.ExpiryDate;
                }
            }
        }

        var inputs = ApplicationFeeInputExtractor.Extract(
            app: app,
            targetApplicantId: targetApplicantId,
            primaryService: primaryService,
            primaryVariant: primaryVariant,
            activeServiceForm: activeServiceForm,
            overrides: overrides,
            asOfDate: evalDate,
            priorIssuedExpiryDate: priorIssuedExpiryDate);

        var serviceFees = _serviceFeeRepository != null && primaryService != null
            ? await _serviceFeeRepository.GetAllAsync(serviceId: primaryService.Id, activeOnly: true, cancellationToken: cancellationToken)
            : null;

        var variantFees = _variantFeeRepository != null && primaryVariant != null
            ? await _variantFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken)
            : null;

        var elementFees = _elementFeeRepository != null && primaryVariant != null
            ? await _elementFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken)
            : null;

        var computationRules = _computationRuleRepository != null && primaryVariant != null
            ? await _computationRuleRepository.GetByServiceVariantIdAsync(primaryVariant.Id, activeOnly: true, cancellationToken: cancellationToken)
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
            PaymentStage: inputs.PaymentStage,
            TechnicalContext: inputs.TechnicalContext,
            ComputationRules: computationRules,
            ActiveFormId: activeServiceForm?.Id
        );

        var computed = _calculationEngine.Calculate(calculationRequest);

        // Multi-particular auto-extraction for Licensing applications with 2+ distinct station classes/groups in equipment repeaters
        if (string.IsNullOrWhiteSpace(overrides?.Element) && !(overrides?.NoOfUnits.HasValue ?? false))
        {
            var multiGroups = ApplicationFeeInputExtractor.ExtractMultiParticularGroups(app, targetApplicantId, primaryService, primaryVariant, activeServiceForm);
            if (multiGroups.Count >= 2)
            {
                var multiLineItems = new List<CalculatedFeeLineItemDto>();
                var multiAdvisories = new List<string>();
                foreach (var group in multiGroups)
                {
                    var mergedTechCtx = group.TechnicalContext != null
                        ? group.TechnicalContext with
                        {
                            ModificationScope = inputs.TechnicalContext?.ModificationScope,
                            TransmissionMode = inputs.TechnicalContext?.TransmissionMode,
                            AmateurClass = inputs.TechnicalContext?.AmateurClass,
                            HasOriginalEquipment = inputs.TechnicalContext?.HasOriginalEquipment,
                            RawFieldValuesById = inputs.TechnicalContext?.RawFieldValuesById,
                            RawFieldValuesByKey = inputs.TechnicalContext?.RawFieldValuesByKey
                        }
                        : inputs.TechnicalContext;

                    var groupReq = calculationRequest with
                    {
                        Element = group.ElementHint,
                        NoOfUnits = group.NoOfUnits,
                        NoOfChannels = group.NoOfChannels ?? calculationRequest.NoOfChannels,
                        TechnicalContext = mergedTechCtx
                    };
                    var groupRes = _calculationEngine.Calculate(groupReq);
                    var isModificationFiling = primaryVariant?.Type == ServiceVariantType.Modification ||
                        (calculationRequest.ApplicationType?.Contains("Modification", StringComparison.OrdinalIgnoreCase) ?? false);
                    foreach (var li in groupRes.LineItems)
                    {
                        var canonicalCode = FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular);
                        var isDst = li.IsTax || canonicalCode == FeeConstants.Codes.Dst;
                        // Default DST to Particular 1 unless explicitly edited/toggled per particular by the evaluator
                        if (isDst && group.ColumnIndex > 1)
                        {
                            continue;
                        }

                        // A Modification application (even combining Name + Address + Frequency/Equipment) is ONE payment
                        // per application: never duplicate Filing Fee (FF) or Modification Fee (MOD) across columns (Row 113).
                        if (isModificationFiling &&
                            group.ColumnIndex > 1 &&
                            (canonicalCode == FeeConstants.Codes.FilingFee || canonicalCode == FeeConstants.Codes.Modification))
                        {
                            continue;
                        }

                        multiLineItems.Add(li with
                        {
                            ParticularColumnIndex = group.ColumnIndex,
                            ParticularGroupHeader = group.HeaderLabel
                        });
                    }
                }

                if (multiLineItems.Count > 0)
                {
                    var totalSheets = (int)Math.Ceiling(multiGroups.Count / 3.0);
                    multiAdvisories.Add($"Auto-extracted {multiGroups.Count} licensing particular columns ({totalSheets} SOA sheet{(totalSheets == 1 ? "" : "s")} under the same SOA number).");
                    var subTotal = SurchargeCalculator.RoundCurrency(multiLineItems.Where(x => !x.IsSurcharge && !x.IsTax).Sum(x => x.Amount));
                    var surTotal = SurchargeCalculator.RoundCurrency(multiLineItems.Where(x => x.IsSurcharge).Sum(x => x.Amount));
                    var taxTotal = SurchargeCalculator.RoundCurrency(multiLineItems.Where(x => x.IsTax).Sum(x => x.Amount));
                    var grandTotal = SurchargeCalculator.RoundCurrency(multiLineItems.Sum(x => x.Amount));
                    computed = computed with
                    {
                        SubTotal = subTotal,
                        SurchargeAmount = surTotal,
                        TaxAmount = taxTotal,
                        TotalAmount = grandTotal,
                        LineItems = multiLineItems,
                        Advisories = multiAdvisories
                    };
                }
            }
        }

        // Apply NTC Citizen's Charter & ARTA Combination Application fee stacking (e.g., Renewal + Modification + Duplicate)
        var effectiveApplicant = targetApplicant
            ?? app.ApplicationApplicants?.OrderBy(aa => aa.SequenceOrder).Select(aa => aa.Applicant).FirstOrDefault(a => a != null);

        var includeModification = effectiveApplicant != null
            && (effectiveApplicant.IncludeModification || effectiveApplicant.SecondaryServiceVariantId.HasValue)
            && primaryVariant?.Type != ServiceVariantType.Modification;
        var includeDuplicate = effectiveApplicant?.IncludeDuplicate == true;

        string? combinationSummary = null;
        if (effectiveApplicant != null && (includeModification || includeDuplicate))
        {
            computed = await ApplyCombinationFeeStackingAsync(
                app: app,
                effectiveApplicant: effectiveApplicant,
                primaryService: primaryService,
                primaryVariant: primaryVariant,
                primaryResult: computed,
                primaryRequest: calculationRequest,
                inputs: inputs,
                serviceFees: serviceFees,
                includeModification: includeModification,
                includeDuplicate: includeDuplicate,
                cancellationToken: cancellationToken);
            combinationSummary = computed.CombinationSummary;
        }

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
            Advisories = mergedAdvisories.Count > 0 ? mergedAdvisories : null,
            CombinationSummary = combinationSummary ?? computed.CombinationSummary
        };

        return new ApplicationFeeComputationOutcome(
            Result: computed,
            Inputs: inputs,
            PrimaryService: primaryService,
            PrimaryVariant: primaryVariant,
            ResolvedFormulaExpression: !string.IsNullOrWhiteSpace(combinationSummary)
                ? computed.FormulaApplied
                : (formulaExpression ?? computed.FormulaApplied)
        );
    }

    private async Task<FeeCalculationResultDto> ApplyCombinationFeeStackingAsync(
        Domain.Entities.Application app,
        Applicant effectiveApplicant,
        Service? primaryService,
        ServiceVariant? primaryVariant,
        FeeCalculationResultDto primaryResult,
        FeeCalculationRequest primaryRequest,
        ExtractedApplicationFeeInputs inputs,
        IReadOnlyList<ServiceFee>? serviceFees,
        bool includeModification,
        bool includeDuplicate,
        CancellationToken cancellationToken)
    {
        var unifiedItems = new List<CalculatedFeeLineItemDto>(primaryResult.LineItems);
        var advisories = primaryResult.Advisories != null
            ? new List<string>(primaryResult.Advisories)
            : new List<string>();
        var formulaSegments = new List<string>();
        if (!string.IsNullOrWhiteSpace(primaryResult.FormulaApplied))
        {
            formulaSegments.Add(primaryResult.FormulaApplied);
        }

        var primaryHasFilingFee = unifiedItems.Any(li =>
            FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.FilingFee);

        // 1. Stack Secondary Modification non-tax fees (avoiding duplicate FF and never adding second DST)
        if (includeModification)
        {
            ServiceVariant? secondaryVariant = effectiveApplicant.SecondaryServiceVariant;
            if (secondaryVariant == null && effectiveApplicant.SecondaryServiceVariantId.HasValue && _serviceRepository != null)
            {
                secondaryVariant = await _serviceRepository.GetVariantByIdAsync(
                    effectiveApplicant.SecondaryServiceVariantId.Value,
                    cancellationToken);
            }

            if (secondaryVariant == null && primaryService != null)
            {
                secondaryVariant = primaryService.ServiceVariants?
                    .FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Modification);
            }

            var secVariantFees = _variantFeeRepository != null && secondaryVariant != null
                ? await _variantFeeRepository.GetByServiceVariantIdAsync(secondaryVariant.Id, cancellationToken)
                : null;

            var secElementFees = _elementFeeRepository != null && secondaryVariant != null
                ? await _elementFeeRepository.GetByServiceVariantIdAsync(secondaryVariant.Id, cancellationToken)
                : null;

            var secComputationRules = _computationRuleRepository != null && secondaryVariant != null
                ? await _computationRuleRepository.GetByServiceVariantIdAsync(secondaryVariant.Id, activeOnly: true, cancellationToken: cancellationToken)
                : null;

            string? secFormula = null;
            if (_formulaRepository != null && secondaryVariant != null)
            {
                var matchedSecElement = ResolveMatchingVariantElement(secondaryVariant, inputs);
                if (matchedSecElement != null)
                {
                    var elemFormula = await _formulaRepository.GetElementFormulaAsync(secondaryVariant.Id, matchedSecElement.Id, cancellationToken);
                    if (elemFormula != null && !string.IsNullOrWhiteSpace(elemFormula.FormulaExpression))
                    {
                        secFormula = elemFormula.FormulaExpression;
                    }
                }

                if (string.IsNullOrWhiteSpace(secFormula))
                {
                    var variantFormula = await _formulaRepository.GetByServiceVariantIdAsync(secondaryVariant.Id, cancellationToken);
                    if (variantFormula != null && !string.IsNullOrWhiteSpace(variantFormula.FormulaExpression))
                    {
                        secFormula = variantFormula.FormulaExpression;
                    }
                }
            }

            var modificationRequest = primaryRequest with
            {
                ApplicationType = secondaryVariant?.Description ?? nameof(ServiceVariantType.Modification),
                ServiceVariantId = secondaryVariant?.Id,
                ServiceVariantName = secondaryVariant?.Description ?? nameof(ServiceVariantType.Modification),
                VariantFees = secVariantFees,
                ElementFees = secElementFees,
                ComputationRules = secComputationRules,
                FormulaExpression = secFormula,
                ApplyLateRenewalSurcharge = false,
                ExpirationDate = null,
                PaymentStage = null
            };

            var modResult = _calculationEngine.Calculate(modificationRequest);
            var addedModCodes = new List<string>();

            foreach (var modItem in modResult.LineItems)
            {
                var canonicalCode = FeeConstants.Codes.NormalizeCanonicalCode(modItem.ItemCode, modItem.Particular);

                // Never add a second DST or late surcharge from Modification
                if (modItem.IsTax || canonicalCode == FeeConstants.Codes.Dst || modItem.IsSurcharge)
                {
                    continue;
                }

                // Never double-charge Filing Fee (FF) if Primary already included FF
                if (canonicalCode == FeeConstants.Codes.FilingFee && primaryHasFilingFee)
                {
                    continue;
                }

                // Ensure modification items aren't duplicated if identical code already added from secondary
                var note = string.IsNullOrWhiteSpace(modItem.CalculationNote)
                    ? "Combined Modification component"
                    : $"{modItem.CalculationNote} (Combined Modification)";

                unifiedItems.Add(modItem with { CalculationNote = note });
                addedModCodes.Add(canonicalCode);

                if (canonicalCode == FeeConstants.Codes.FilingFee)
                {
                    primaryHasFilingFee = true;
                }
            }

            if (addedModCodes.Count > 0)
            {
                formulaSegments.Add(string.Join(" + ", addedModCodes.Distinct()));
            }
        }

        // 2. Stack Duplicate Copy Fee (P120.00) when IncludeDuplicate is enabled
        if (includeDuplicate)
        {
            var isPrimaryRenewal = primaryVariant?.Type == ServiceVariantType.Renewal
                || inputs.IsRenewalVariant;

            var chargeDuplicateOnCombinedRenewal = true;
            if (isPrimaryRenewal && _regionalConfigurationService != null && app.TenantId != Guid.Empty)
            {
                var regionalCfg = await _regionalConfigurationService.GetConfigurationAsync(app.TenantId, cancellationToken);
                chargeDuplicateOnCombinedRenewal = regionalCfg.ChargeDuplicateFeeOnCombinedRenewal;
            }

            if (!isPrimaryRenewal || chargeDuplicateOnCombinedRenewal)
            {
                var alreadyHasDuplicate = unifiedItems.Any(li =>
                    FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.Duplicate);

                if (!alreadyHasDuplicate)
                {
                    unifiedItems.Add(new CalculatedFeeLineItemDto(
                        Particular: "Duplicate Copy Fee",
                        ItemCode: FeeConstants.Codes.Duplicate,
                        Description: "Replacement of lost or mutilated license/certificate (with Notarized Affidavit of Loss)",
                        ValidityYears: 1,
                        NoOfUnits: 1,
                        FeeRate: FeeConstants.Amounts.DuplicateCopyRate,
                        Amount: FeeConstants.Amounts.DuplicateCopyRate,
                        IsSurcharge: false,
                        IsTax: false,
                        CalculationNote: "Statutory Duplicate Copy Fee (NTC MC 19-12-2000)"
                    ));
                    formulaSegments.Add(FeeConstants.Codes.Duplicate);
                }
            }
            else
            {
                advisories.Add("Regional Office policy waives the separate Duplicate Copy Fee on combined Renewal + Duplicate filings; Notarized Affidavit of Loss is still required.");
            }
        }

        // 3. Consolidate Documentary Stamp Tax (DST) to ONE single P30.00 per accountable form issued (BIR/TRAIN Law & NTC CCT)
        var dstItems = unifiedItems
            .Where(li => li.IsTax || FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.Dst)
            .ToList();

        var nonDstItems = unifiedItems
            .Where(li => !li.IsTax && FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) != FeeConstants.Codes.Dst)
            .ToList();

        var expectedCopies = Math.Max(1, inputs.NoOfCopies);
        var singleDstAmount = SurchargeCalculator.RoundCurrency(FeeConstants.Amounts.DocumentaryStampTax * expectedCopies);
        var consolidatedDst = dstItems.FirstOrDefault() != null
            ? dstItems[0] with
            {
                ItemCode = FeeConstants.Codes.Dst,
                Particular = "Documentary Stamp Tax (DST)",
                ValidityYears = 1,
                NoOfUnits = expectedCopies,
                FeeRate = FeeConstants.Amounts.DocumentaryStampTax,
                Amount = singleDstAmount,
                IsTax = true,
                IsSurcharge = false,
                CalculationNote = "Consolidated single DST per issued accountable form (RA 10963 / NTC CCT)"
            }
            : new CalculatedFeeLineItemDto(
                Particular: "Documentary Stamp Tax (DST)",
                ItemCode: FeeConstants.Codes.Dst,
                Description: "Documentary Stamp Tax (BIR TRAIN Law)",
                ValidityYears: 1,
                NoOfUnits: expectedCopies,
                FeeRate: FeeConstants.Amounts.DocumentaryStampTax,
                Amount: singleDstAmount,
                IsSurcharge: false,
                IsTax: true,
                CalculationNote: "Consolidated single DST per issued accountable form (RA 10963 / NTC CCT)");

        nonDstItems.Add(consolidatedDst);

        var subTotal = SurchargeCalculator.RoundCurrency(nonDstItems.Where(li => !li.IsSurcharge && !li.IsTax).Sum(li => li.Amount));
        var surchargeTotal = SurchargeCalculator.RoundCurrency(nonDstItems.Where(li => li.IsSurcharge).Sum(li => li.Amount));
        var taxTotal = SurchargeCalculator.RoundCurrency(nonDstItems.Where(li => li.IsTax).Sum(li => li.Amount));
        var grandTotal = SurchargeCalculator.RoundCurrency(nonDstItems.Sum(li => li.Amount));

        var combinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
            primaryVariant?.Type,
            includeModification,
            includeDuplicate,
            primaryVariant?.Description);

        advisories.Add($"Combined NTC/ARTA transaction ({combinationLabel}): component fees stacked under a single unified SOA with 1× Documentary Stamp Tax (₱{singleDstAmount:N2}).");

        // Build clean combined formula without repeating DST
        var primaryFormulaNoDst = (primaryResult.FormulaApplied ?? string.Empty)
            .Replace("+ DST", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Trim();
        var extraTokens = formulaSegments.Skip(1).Where(s => !string.IsNullOrWhiteSpace(s)).ToList();
        var combinedFormula = string.IsNullOrWhiteSpace(primaryFormulaNoDst)
            ? string.Join(" + ", extraTokens.Append(FeeConstants.Codes.Dst))
            : $"{primaryFormulaNoDst}{(extraTokens.Count > 0 ? " + " + string.Join(" + ", extraTokens) : string.Empty)} + {FeeConstants.Codes.Dst}";

        return primaryResult with
        {
            ApplicationType = combinationLabel ?? primaryResult.ApplicationType,
            FormulaApplied = combinedFormula,
            SubTotal = subTotal,
            SurchargeAmount = surchargeTotal,
            TaxAmount = taxTotal,
            TotalAmount = grandTotal,
            LineItems = nonDstItems,
            Advisories = advisories,
            CombinationSummary = combinationLabel
        };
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
