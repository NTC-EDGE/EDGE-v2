using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Fees.Calculations;

public class FeeCalculationEngine : IFeeCalculationEngine
{
    private readonly IEnumerable<IFeeCalculationStrategy> _strategies;
    private readonly DefaultFeeCalculationStrategy _defaultStrategy = new();

    public FeeCalculationEngine(IEnumerable<IFeeCalculationStrategy> strategies)
    {
        _strategies = strategies ?? Enumerable.Empty<IFeeCalculationStrategy>();
    }

    public FeeCalculationResultDto Calculate(FeeCalculationRequest request)
    {
        // 1. Find specialized strategy matching the exact Service Category or Activity
        var matchingStrategy = _strategies.FirstOrDefault(s =>
            s is not DefaultFeeCalculationStrategy &&
            s.CanHandle(request.Category, request.Activity, request.ApplicationType));

        // 1b. Evaluate Form-Connected Conditional Computation Rules FIRST when configured for the ServiceVariant
        var conditionalMatch = ConditionalComputationRuleEvaluator.Evaluate(request);
        if (conditionalMatch != null)
        {
            return FinalizeResult(conditionalMatch.Result, request);
        }

        // 2. Try to evaluate dynamic fee configuration from Database if provided
        var hasServiceFees = request.ServiceFees != null && request.ServiceFees.Any(sf => sf.IsActive && !sf.IsDeleted);
        var hasVariantFees = request.VariantFees != null && request.VariantFees.Any(vf => vf.IsActive && !vf.IsDeleted);
        var hasElementFees = request.ElementFees != null && request.ElementFees.Any(ef => ef.IsActive && !ef.IsDeleted);

        if (hasServiceFees || hasVariantFees || hasElementFees)
        {
            var dynamicResult = CalculateDynamicFees(request, matchingStrategy);
            if (dynamicResult != null)
            {
                return FinalizeResult(dynamicResult, request);
            }
        }

        // 3. Fall back to Default Strategy if no specialized category strategy matches
        var strategy = matchingStrategy ?? _defaultStrategy;

        var result = strategy.Calculate(request);
        return FinalizeResult(result, request);
    }

    private static FeeCalculationResultDto FinalizeResult(
        FeeCalculationResultDto result,
        FeeCalculationRequest request)
    {
        var normalized = NormalizeResultValidityYearsAndRounding(result, request.ValidityYears);
        return AttachServiceMetadata(normalized, request);
    }

    private static FeeCalculationResultDto AttachServiceMetadata(
        FeeCalculationResultDto result,
        FeeCalculationRequest request)
    {
        return result with
        {
            ServiceId = result.ServiceId ?? request.ServiceId,
            ServiceCode = !string.IsNullOrWhiteSpace(result.ServiceCode) ? result.ServiceCode : request.ServiceCode,
            ServiceName = !string.IsNullOrWhiteSpace(result.ServiceName) ? result.ServiceName : request.ServiceName,
            ServiceVariantId = result.ServiceVariantId ?? request.ServiceVariantId,
            ServiceVariantName = !string.IsNullOrWhiteSpace(result.ServiceVariantName) ? result.ServiceVariantName : request.ServiceVariantName
        };
    }

    private static FeeCalculationResultDto NormalizeResultValidityYearsAndRounding(
        FeeCalculationResultDto result,
        int requestedValidityYears)
    {
        if (result.LineItems == null || result.LineItems.Count == 0)
        {
            return result;
        }

        var normalizedItems = result.LineItems
            .Select(li =>
            {
                var usesYears = requestedValidityYears > 0 &&
                                !li.IsTax &&
                                !li.IsSurcharge &&
                                FeeConstants.FormulaTokens.FeeUsesYears(result.FormulaApplied, li.ItemCode, li.Particular, formExplicitlyAsksForYears: true);
                var targetYears = usesYears ? Math.Max(1, li.ValidityYears > 0 ? li.ValidityYears : requestedValidityYears) : 0;
                var roundedRate = SurchargeCalculator.RoundCurrency(li.FeeRate);
                var roundedAmount = SurchargeCalculator.RoundCurrency(li.Amount);
                var note = !string.IsNullOrWhiteSpace(li.CalculationNote)
                    ? li.CalculationNote
                    : BuildCalculationNote(roundedRate, targetYears, li.NoOfUnits, roundedAmount, li.IsTax, li.IsSurcharge);

                return li with
                {
                    ValidityYears = targetYears,
                    FeeRate = roundedRate,
                    Amount = roundedAmount,
                    CalculationNote = note
                };
            })
            .ToList();

        var subTotal = SurchargeCalculator.RoundCurrency(normalizedItems.Where(li => !li.IsSurcharge && !li.IsTax).Sum(li => li.Amount));
        var surchargeAmount = SurchargeCalculator.RoundCurrency(normalizedItems.Where(li => li.IsSurcharge).Sum(li => li.Amount));
        var taxAmount = SurchargeCalculator.RoundCurrency(normalizedItems.Where(li => li.IsTax).Sum(li => li.Amount));
        var totalAmount = SurchargeCalculator.RoundCurrency(normalizedItems.Sum(li => li.Amount));

        return result with
        {
            LineItems = normalizedItems,
            SubTotal = subTotal,
            SurchargeAmount = surchargeAmount,
            TaxAmount = taxAmount,
            TotalAmount = totalAmount
        };
    }

    private static FeeCalculationResultDto? CalculateDynamicFees(
        FeeCalculationRequest request,
        IFeeCalculationStrategy? matchingStrategy = null)
    {
        var activeServiceFees = request.ServiceFees?
            .Where(sf => sf.IsActive && !sf.IsDeleted)
            .ToList() ?? new List<ServiceFee>();

        var activeVariantFees = request.VariantFees?
            .Where(vf => vf.IsActive && !vf.IsDeleted)
            .ToList() ?? new List<ServiceVariantFee>();

        var activeElementFees = request.ElementFees?
            .Where(ef => ef.IsActive && !ef.IsDeleted)
            .ToList() ?? new List<ServiceVariantElementFee>();

        // Strict Element Filtering: match by ElementId first, then Code/Name/Description.
        // Never silently fall back to charging ALL elements' fees when an explicit element was specified!
        if (request.ElementId.HasValue || !string.IsNullOrWhiteSpace(request.Element))
        {
            var trimmedElement = (request.Element ?? string.Empty).Trim();
            var matchedElementFees = activeElementFees
                .Where(ef =>
                    (request.ElementId.HasValue && ef.ElementId == request.ElementId.Value) ||
                    (!string.IsNullOrWhiteSpace(trimmedElement) && ef.Element != null && (
                        ef.Element.Code.Equals(trimmedElement, StringComparison.OrdinalIgnoreCase) ||
                        ef.Element.Name.Equals(trimmedElement, StringComparison.OrdinalIgnoreCase) ||
                        (!string.IsNullOrWhiteSpace(ef.Element.Description) && ef.Element.Description.Equals(trimmedElement, StringComparison.OrdinalIgnoreCase)))))
                .ToList();

            if (matchedElementFees.Count > 0)
            {
                activeElementFees = matchedElementFees;
            }
            else if (activeElementFees.Count > 0)
            {
                // Try partial match on element code/name (e.g., "HIGH POWERED (>100W)" matching "HIGH")
                var partialMatched = !string.IsNullOrWhiteSpace(trimmedElement)
                    ? activeElementFees.Where(ef => ef.Element != null && (
                        trimmedElement.Contains(ef.Element.Code, StringComparison.OrdinalIgnoreCase) ||
                        trimmedElement.Contains(ef.Element.Name, StringComparison.OrdinalIgnoreCase))).ToList()
                    : new List<ServiceVariantElementFee>();

                activeElementFees = partialMatched;
            }
        }

        if (activeServiceFees.Count == 0 && activeVariantFees.Count == 0 && activeElementFees.Count == 0)
        {
            return null;
        }

        var lineItems = new List<CalculatedFeeLineItemDto>();
        decimal subTotal = 0m;
        decimal surchargeAmount = 0m;
        var formulaExpr = request.FormulaExpression ?? string.Empty;
        if (string.IsNullOrWhiteSpace(formulaExpr) && matchingStrategy != null)
        {
            try
            {
                formulaExpr = matchingStrategy.Calculate(request).FormulaApplied ?? string.Empty;
            }
            catch
            {
                formulaExpr = string.Empty;
            }
        }

        // Deduplicate by canonical FeeCode and FeeName (Element > Variant > Service priority)
        var rawFeeCandidates = new List<(string FeeName, string FeeCode, string? Description, decimal Amount, int Priority)>();
        foreach (var ef in activeElementFees)
        {
            var name = ef.Fee?.Name ?? (ef.Element != null ? $"{ef.Element.Name} Fee" : "Element Fee");
            var code = FeeConstants.Codes.NormalizeCanonicalCode(ef.Fee?.Code, name);
            rawFeeCandidates.Add((name, code, ef.Element?.Description ?? ef.Fee?.Description, ef.Amount, 1));
        }
        foreach (var vf in activeVariantFees)
        {
            var name = vf.Fee?.Name ?? vf.Fee?.Code ?? "Statutory Fee";
            var code = FeeConstants.Codes.NormalizeCanonicalCode(vf.Fee?.Code, name);
            rawFeeCandidates.Add((name, code, vf.Fee?.Description, vf.Amount, 2));
        }
        foreach (var sf in activeServiceFees)
        {
            var name = sf.Fee?.Name ?? sf.Fee?.Code ?? "Service Fee";
            var code = FeeConstants.Codes.NormalizeCanonicalCode(sf.Fee?.Code, name);
            rawFeeCandidates.Add((name, code, sf.Fee?.Description, sf.Amount, 3));
        }

        var seenCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var allFees = new List<(string FeeName, string FeeCode, string? Description, decimal Amount)>();

        foreach (var candidate in rawFeeCandidates.OrderBy(c => c.Priority))
        {
            var normName = candidate.FeeName.Trim();
            if (candidate.FeeCode != "FEE" && seenCodes.Contains(candidate.FeeCode))
            {
                continue;
            }
            if (!string.IsNullOrEmpty(normName) && seenNames.Contains(normName))
            {
                continue;
            }

            if (candidate.FeeCode != "FEE")
            {
                seenCodes.Add(candidate.FeeCode);
            }
            if (!string.IsNullOrEmpty(normName))
            {
                seenNames.Add(normName);
            }

            allFees.Add((candidate.FeeName, candidate.FeeCode, candidate.Description, candidate.Amount));
        }

        var hasFirstCopy = allFees.Any(f => f.FeeCode == FeeConstants.Codes.FirstCopy);
        var nonDstFeesCount = allFees.Count(f => f.FeeCode != FeeConstants.Codes.Dst);
        var isCustomRateFormula = IsCustomArithmeticFormula(formulaExpr) && nonDstFeesCount == 1;
        var asOfDate = request.AsOfDate ?? DateTime.UtcNow;
        var shouldEvaluateSurcharge = (request.ApplyLateRenewalSurcharge ||
                                       FeeConstants.FormulaTokens.HasSurcharge(formulaExpr) ||
                                       request.ApplicationType.SafeContains("RENEWAL"))
                                      && request.ExpirationDate.HasValue;

        decimal totalAnnualSurchargeableBase = 0m;
        decimal totalAnnualSufBase = 0m;
        var hasExplicitSufFee = false;

        foreach (var (feeName, feeCode, description, baseRate) in allFees)
        {
            var isDst = feeCode.Equals(FeeConstants.Codes.Dst, StringComparison.OrdinalIgnoreCase);

            // Certified True Copy: SC applies ONLY to succeeding copies = max(0, totalCopies - 1)
            if (feeCode == FeeConstants.Codes.SucceedingCopies && hasFirstCopy)
            {
                var succeedingCopies = Math.Max(0, request.NoOfCopies - 1);
                if (succeedingCopies <= 0)
                {
                    continue;
                }

                var scAmount = SurchargeCalculator.RoundCurrency(baseRate * succeedingCopies);
                lineItems.Add(new CalculatedFeeLineItemDto(
                    Particular: feeName,
                    ItemCode: feeCode,
                    Description: $"{description ?? feeName} ({succeedingCopies} succeeding copy/copies)",
                    ValidityYears: 0,
                    NoOfUnits: succeedingCopies,
                    FeeRate: baseRate,
                    Amount: scAmount,
                    IsSurcharge: false,
                    IsTax: false,
                    CalculationNote: $"₱{baseRate:N2} × {succeedingCopies} succeeding copy/copies = ₱{scAmount:N2}"
                ));
                subTotal += scAmount;
                continue;
            }

            // VAS ARF2 applies ONLY when AdditionalServicesCount (NAS) > 0
            if (feeCode == FeeConstants.Codes.AnnualRegistration2)
            {
                var nas = Math.Max(0, request.AdditionalServicesCount);
                if (nas <= 0)
                {
                    continue;
                }

                var arf2Years = Math.Max(1, request.ValidityYears > 0 ? request.ValidityYears : 1);
                var arf2Annual = SurchargeCalculator.RoundCurrency(baseRate * nas);
                var arf2Amount = SurchargeCalculator.RoundCurrency(arf2Annual * arf2Years);
                lineItems.Add(new CalculatedFeeLineItemDto(
                    Particular: feeName,
                    ItemCode: feeCode,
                    Description: $"{description ?? feeName} ({nas} additional service(s))",
                    ValidityYears: arf2Years,
                    NoOfUnits: nas,
                    FeeRate: baseRate,
                    Amount: arf2Amount,
                    IsSurcharge: false,
                    IsTax: false,
                    CalculationNote: $"₱{baseRate:N2} × {nas} excess service(s) × {arf2Years} yr(s) = ₱{arf2Amount:N2}"
                ));
                subTotal += arf2Amount;
                totalAnnualSurchargeableBase += arf2Annual;
                continue;
            }

            if (feeCode == FeeConstants.Codes.SpectrumUsage)
            {
                hasExplicitSufFee = true;
            }

            int valYears = 0;
            int units = 1;
            int channels = 1;
            int pages = 1;
            decimal itemAmount;
            string calcNote;

            if (isDst)
            {
                itemAmount = SurchargeCalculator.RoundCurrency(baseRate);
                calcNote = $"₱{baseRate:N2} statutory DST";
            }
            else if (isCustomRateFormula)
            {
                var feeUsesYears = request.ValidityYears > 0 &&
                                   FeeConstants.FormulaTokens.FeeUsesYears(formulaExpr, feeCode, feeName, formExplicitlyAsksForYears: true);
                valYears = feeUsesYears ? request.ValidityYears : 0;
                units = FeeConstants.FormulaTokens.FeeUsesUnits(formulaExpr, feeCode, feeName) ? Math.Max(1, request.NoOfUnits) : 1;
                channels = FeeConstants.FormulaTokens.FeeUsesChannels(formulaExpr, feeCode, feeName) ? Math.Max(1, request.NoOfChannels) : 1;
                pages = FeeConstants.FormulaTokens.FeeUsesPages(formulaExpr, feeCode, feeName) ? Math.Max(1, request.NoOfCopies) : 1;

                // Evaluate the full custom arithmetic formula excluding DST/SUR (those are added as their own line items)
                var evalFormula = StripDstAndSurchargeTerms(formulaExpr);
                itemAmount = SurchargeCalculator.RoundCurrency(DynamicFeeFormulaEvaluator.Evaluate(
                    formula: evalFormula,
                    rate: baseRate,
                    years: Math.Max(1, valYears > 0 ? valYears : 1),
                    units: units,
                    channels: channels,
                    pages: pages,
                    additionalServices: request.AdditionalServicesCount,
                    dst: 0m,
                    surcharge: 0m));
                calcNote = $"Formula `{evalFormula}` with Rate ₱{baseRate:N2} = ₱{itemAmount:N2}";
            }
            else
            {
                // Term-aware statutory evaluation: ONLY the specific fee code attached to YR / UNIT / CH_UNIT / COPY
                // in the formula gets multiplied by those factors — flat FF / AF / SEM / MOD remain flat!
                var feeUsesYears = request.ValidityYears > 0 &&
                                   FeeConstants.FormulaTokens.FeeUsesYears(formulaExpr, feeCode, feeName, formExplicitlyAsksForYears: true);
                valYears = feeUsesYears ? request.ValidityYears : 0;

                var feeUsesUnits = FeeConstants.FormulaTokens.FeeUsesUnits(formulaExpr, feeCode, feeName);
                var feeUsesChannels = FeeConstants.FormulaTokens.FeeUsesChannels(formulaExpr, feeCode, feeName);
                var feeUsesPages = FeeConstants.FormulaTokens.FeeUsesPages(formulaExpr, feeCode, feeName);

                // Exam fee (per examinee) & generic fallback without formula still multiply by units when requested
                if (feeCode == FeeConstants.Codes.Exam && request.NoOfUnits > 1)
                {
                    feeUsesUnits = true;
                }

                units = feeUsesUnits ? Math.Max(1, request.NoOfUnits) : 1;
                channels = feeUsesChannels ? Math.Max(1, request.NoOfChannels) : 1;
                pages = feeUsesPages ? Math.Max(1, request.NoOfCopies) : 1;

                var yearMultiplier = valYears > 0 ? valYears : 1;
                itemAmount = SurchargeCalculator.RoundCurrency(baseRate * yearMultiplier * units * channels * pages);
                calcNote = BuildCalculationNote(baseRate, valYears, units * channels * pages, itemAmount, false, false);
            }

            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: feeName,
                ItemCode: feeCode,
                Description: description ?? feeName,
                ValidityYears: valYears,
                NoOfUnits: units * channels * pages,
                FeeRate: baseRate,
                Amount: itemAmount,
                IsSurcharge: false,
                IsTax: isDst,
                CalculationNote: calcNote
            ));

            if (!isDst)
            {
                subTotal += itemAmount;

                // Annual base (NEVER multiplied by ValidityYears!) for NTC late-renewal surcharges
                var annualBase = SurchargeCalculator.RoundCurrency(baseRate * units * channels * pages);
                if (feeCode == FeeConstants.Codes.SpectrumUsage)
                {
                    totalAnnualSufBase += annualBase;
                }
                else if (FeeConstants.FormulaTokens.IsSurchargeableFee(feeCode, feeName))
                {
                    totalAnnualSurchargeableBase += annualBase;
                }
            }
        }

        // Dynamic SUF computation when bandwidth or engineer override is supplied and SUF wasn't already configured as a static fee
        if (!hasExplicitSufFee && (request.OverrideAnnualSufRate > 0m || request.BandwidthKHz > 0m))
        {
            var sufYears = Math.Max(1, request.ValidityYears > 0 ? request.ValidityYears : 1);
            var sufResult = SpectrumUserFeeCalculator.Calculate(
                request.Activity,
                request.ApplicationType,
                request.Element,
                sufYears,
                request.NoOfChannels,
                request.NoOfUnits,
                request.BandwidthKHz,
                request.SpectrumAreaTier,
                request.FrequencyBand,
                request.OverrideAnnualSufRate);

            if (sufResult != null)
            {
                lineItems.Add(new CalculatedFeeLineItemDto(
                    Particular: "Spectrum User Fee (SUF)",
                    ItemCode: FeeConstants.Codes.SpectrumUsage,
                    Description: sufResult.Description,
                    ValidityYears: sufYears,
                    NoOfUnits: Math.Max(1, request.NoOfChannels) * Math.Max(1, request.NoOfUnits),
                    FeeRate: sufResult.AnnualRatePerChannelUnit,
                    Amount: sufResult.TotalSuf,
                    IsSurcharge: false,
                    IsTax: false,
                    CalculationNote: sufResult.CalculationNote
                ));
                subTotal += sufResult.TotalSuf;
                totalAnnualSufBase += sufResult.AnnualSufBase;
            }
        }

        // Optional AT-ROC co-collection on AT-RSL (CCT p. 24)
        if (request.IncludeAmateurRocCoCollection &&
            !allFees.Any(f => f.FeeCode == FeeConstants.Codes.Roc))
        {
            var rocYears = Math.Max(1, request.ValidityYears > 0 ? request.ValidityYears : 1);
            var rocAmount = SurchargeCalculator.RoundCurrency(FeeConstants.Amounts.AmateurRocAnnualRate * rocYears);
            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: "Amateur ROC Fee (Co-Collected)",
                ItemCode: FeeConstants.Codes.Roc,
                Description: "Amateur Radio Operator Certificate Fee (CCT 3rd Ed. p. 24)",
                ValidityYears: rocYears,
                NoOfUnits: 1,
                FeeRate: FeeConstants.Amounts.AmateurRocAnnualRate,
                Amount: rocAmount,
                CalculationNote: $"₱{FeeConstants.Amounts.AmateurRocAnnualRate:N2} × {rocYears} yr(s) = ₱{rocAmount:N2}"
            ));
            subTotal += rocAmount;
            totalAnnualSurchargeableBase += FeeConstants.Amounts.AmateurRocAnnualRate;
        }

        // Apply Statutory Late Renewal Surcharges against ANNUAL bases ONLY!
        if (shouldEvaluateSurcharge && request.ExpirationDate.HasValue)
        {
            if (totalAnnualSurchargeableBase > 0m)
            {
                var tier = SurchargeCalculator.CalculateSurchargeTierDetailed(request.ExpirationDate.Value, asOfDate);
                if (tier.RateMultiplier > 0m)
                {
                    var surAmount = SurchargeCalculator.RoundCurrency(totalAnnualSurchargeableBase * tier.RateMultiplier);
                    surchargeAmount += surAmount;
                    lineItems.Add(new CalculatedFeeLineItemDto(
                        Particular: "Surcharge (Late Renewal Penalty)",
                        ItemCode: FeeConstants.Codes.Surcharge,
                        Description: tier.Description,
                        ValidityYears: 0,
                        NoOfUnits: 1,
                        FeeRate: surAmount,
                        Amount: surAmount,
                        IsSurcharge: true,
                        IsTax: false,
                        CalculationNote: $"Annual Base ₱{totalAnnualSurchargeableBase:N2} × {tier.RateMultiplier:0.##} ({tier.Percentage:0.##}%) = ₱{surAmount:N2}",
                        Percentage: tier.Percentage
                    ));
                }
            }

            if (totalAnnualSufBase > 0m)
            {
                var (sufMult, _, sufDesc) = SurchargeCalculator.CalculateSufSurcharge(request.ExpirationDate.Value, asOfDate);
                if (sufMult > 0m)
                {
                    var surSufAmount = SurchargeCalculator.RoundCurrency(totalAnnualSufBase * sufMult);
                    var sufPct = Math.Round(sufMult * 100m, 2, MidpointRounding.AwayFromZero);
                    surchargeAmount += surSufAmount;
                    lineItems.Add(new CalculatedFeeLineItemDto(
                        Particular: "SUF Surcharge (Late Renewal Penalty)",
                        ItemCode: FeeConstants.Codes.SurchargeSuf,
                        Description: sufDesc,
                        ValidityYears: 0,
                        NoOfUnits: 1,
                        FeeRate: surSufAmount,
                        Amount: surSufAmount,
                        IsSurcharge: true,
                        IsTax: false,
                        CalculationNote: $"Annual SUF Base ₱{totalAnnualSufBase:N2} × {sufMult:P0} = ₱{surSufAmount:N2}",
                        Percentage: sufPct
                    ));
                }
            }
        }

        subTotal = SurchargeCalculator.RoundCurrency(subTotal);
        surchargeAmount = SurchargeCalculator.RoundCurrency(surchargeAmount);
        var taxAmount = SurchargeCalculator.RoundCurrency(lineItems.Where(li => li.IsTax).Sum(li => li.Amount));
        var totalAmount = SurchargeCalculator.RoundCurrency(lineItems.Sum(li => li.Amount));
        var formulaApplied = !string.IsNullOrWhiteSpace(formulaExpr)
            ? formulaExpr
            : (request.Category == ServiceCategoryType.Exam ? FeeConstants.Formulas.ExamStandard : FeeConstants.Formulas.DefaultStandard);

        return new FeeCalculationResultDto(
            Activity: request.Activity,
            ApplicationType: request.ApplicationType,
            Element: request.Element,
            FormulaApplied: formulaApplied,
            SubTotal: subTotal,
            SurchargeAmount: surchargeAmount,
            TaxAmount: taxAmount,
            TotalAmount: totalAmount,
            LineItems: lineItems,
            Category: request.Category
        );
    }

    private static bool IsCustomArithmeticFormula(string? formula)
    {
        if (string.IsNullOrWhiteSpace(formula)) return false;
        var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;
        if (rhs.Contains(FeeConstants.FormulaTokens.VarRate, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }
        // Contains explicit numeric literals or division/subtraction (e.g., "(LF * 0.5) + 50")
        return Regex.IsMatch(rhs, @"[\-\/]|\b\d+(\.\d+)?\b");
    }

    private static string StripDstAndSurchargeTerms(string formula)
    {
        var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;
        var terms = FeeConstants.FormulaTokens.SplitAdditiveTerms(rhs)
            .Where(t =>
                !Regex.IsMatch(t, @"\bDST\b", RegexOptions.IgnoreCase) &&
                !Regex.IsMatch(t, @"\bSUR\b", RegexOptions.IgnoreCase) &&
                !Regex.IsMatch(t, @"\bSUR_SUF\b", RegexOptions.IgnoreCase))
            .ToList();
        return terms.Count > 0 ? string.Join(" + ", terms) : rhs;
    }

    private static string BuildCalculationNote(
        decimal rate,
        int years,
        int units,
        decimal amount,
        bool isTax,
        bool isSurcharge)
    {
        if (isTax) return $"₱{rate:N2} statutory tax";
        if (isSurcharge) return $"₱{amount:N2} surcharge";

        var parts = new List<string> { $"₱{rate:N2}" };
        if (units > 1) parts.Add($"{units} unit(s)");
        if (years > 0) parts.Add($"{years} yr(s)");

        return parts.Count > 1
            ? $"{string.Join(" × ", parts)} = ₱{amount:N2}"
            : $"₱{amount:N2} flat";
    }
}
