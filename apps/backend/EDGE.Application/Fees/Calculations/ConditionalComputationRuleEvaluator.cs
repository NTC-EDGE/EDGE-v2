using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;

namespace EDGE.Application.Fees.Calculations;

/// <summary>
/// Structured technical signals extracted from visible Form Builder fields and equipment repeaters.
/// Allows conditional computation rules and statutory Licensing sub-calculators to inspect multiple
/// independent dimensions (Station Class, Power Watts/Tier, Simplex/Duplex, Transmission Mode,
/// Amateur Class, Modification Scope, SUF inputs) simultaneously without single-element loss.
/// </summary>
public record ExtractedTechnicalContext(
    string? StationClassCode = null,
    decimal? PowerWatts = null,
    string? PowerTier = null,
    string? OperationMode = null,
    string? TransmissionMode = null,
    string? AmateurClass = null,
    string? ModificationScope = null,
    bool? HasOriginalEquipment = null,
    IReadOnlyDictionary<string, string>? RawFieldValuesById = null,
    IReadOnlyDictionary<string, string>? RawFieldValuesByKey = null
);

public record ConditionalRuleEvaluationResult(
    FeeCalculationResultDto Result,
    Guid MatchedRuleId,
    string MatchedRuleName,
    IReadOnlyList<string> AppliedAddonRuleNames
);

/// <summary>
/// Evaluates declarative ServiceVariantComputationRules bound to a ServiceVariant and/or Form Builder Form.
/// Supports Primary rules (first matching by ascending Priority selects base formula &amp; rates) and
/// Addon rules (each matching rule conditionally appends/overrides fee codes such as CPF or PUR/POS).
/// </summary>
public static class ConditionalComputationRuleEvaluator
{
    public static ConditionalRuleEvaluationResult? Evaluate(FeeCalculationRequest request)
    {
        var rules = request.ComputationRules?
            .Where(r => r != null && r.IsActive && !r.IsDeleted)
            .ToList();

        if (rules == null || rules.Count == 0)
        {
            return null;
        }

        // Filter by active FormId when rules are form-scoped; prefer form-specific rules over generic (FormId == null)
        var scopedRules = rules
            .Where(r => !r.FormId.HasValue || (request.ActiveFormId.HasValue && r.FormId.Value == request.ActiveFormId.Value))
            .OrderByDescending(r => r.FormId.HasValue && request.ActiveFormId.HasValue && r.FormId.Value == request.ActiveFormId.Value)
            .ThenBy(r => r.Priority)
            .ThenBy(r => r.RuleName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var primaryRules = scopedRules
            .Where(r => !string.Equals(r.RuleMode, "Addon", StringComparison.OrdinalIgnoreCase))
            .ToList();
        var addonRules = scopedRules
            .Where(r => string.Equals(r.RuleMode, "Addon", StringComparison.OrdinalIgnoreCase))
            .ToList();

        ServiceVariantComputationRule? matchedPrimary = null;
        foreach (var rule in primaryRules)
        {
            if (MatchesConditions(rule.ConditionsJson, request))
            {
                matchedPrimary = rule;
                break;
            }
        }

        if (matchedPrimary == null)
        {
            return null;
        }

        // Merge rates: primary rule rates + live admin-configured VariantFees / matching ElementFees overrides (Row 96) + matching addon rule rates
        var feeRates = ParseFeeRates(matchedPrimary.FeeRatesJson);

        if (request.VariantFees != null && request.VariantFees.Count > 0)
        {
            foreach (var vf in request.VariantFees)
            {
                if (vf.IsDeleted || !vf.IsActive) continue;
                var code = FeeConstants.Codes.NormalizeCanonicalCode(vf.Fee?.Code, vf.Fee?.Name);
                if (!string.IsNullOrWhiteSpace(code) && feeRates.ContainsKey(code))
                {
                    feeRates[code] = vf.Amount;
                }
            }
        }

        if (request.ElementFees != null && request.ElementFees.Count > 0)
        {
            var matchTokens = new List<string>();
            if (!string.IsNullOrWhiteSpace(request.Element)) matchTokens.Add(request.Element.Trim());
            if (!string.IsNullOrWhiteSpace(request.TechnicalContext?.OperationMode)) matchTokens.Add(request.TechnicalContext.OperationMode.Trim());
            if (!string.IsNullOrWhiteSpace(request.TechnicalContext?.AmateurClass)) matchTokens.Add(request.TechnicalContext.AmateurClass.Trim());

            if (matchTokens.Count > 0)
            {
                foreach (var ef in request.ElementFees)
                {
                    if (ef.IsDeleted || !ef.IsActive || ef.Element == null) continue;
                    var elemCode = (ef.Element.Code ?? string.Empty).Trim();
                    var elemName = (ef.Element.Name ?? string.Empty).Trim();
                    bool elementMatches = matchTokens.Any(tok =>
                        (!string.IsNullOrEmpty(elemCode) && (string.Equals(tok, elemCode, StringComparison.OrdinalIgnoreCase) || tok.Contains(elemCode, StringComparison.OrdinalIgnoreCase))) ||
                        (!string.IsNullOrEmpty(elemName) && (string.Equals(tok, elemName, StringComparison.OrdinalIgnoreCase) || tok.Contains(elemName, StringComparison.OrdinalIgnoreCase) || elemName.Contains(tok, StringComparison.OrdinalIgnoreCase))));

                    if (!elementMatches) continue;
                    var code = FeeConstants.Codes.NormalizeCanonicalCode(ef.Fee?.Code, ef.Fee?.Name);
                    if (!string.IsNullOrWhiteSpace(code) && feeRates.ContainsKey(code))
                    {
                        feeRates[code] = ef.Amount;
                    }
                }
            }
        }

        var formulaExpr = !string.IsNullOrWhiteSpace(request.FormulaExpression) &&
                          string.IsNullOrWhiteSpace(matchedPrimary.FormulaExpression)
            ? request.FormulaExpression
            : (matchedPrimary.FormulaExpression ?? string.Empty);
        var applySurcharge = matchedPrimary.ApplyLateRenewalSurcharge || request.ApplyLateRenewalSurcharge;
        var applySuf = matchedPrimary.ApplySpectrumUserFee;
        var appliedAddons = new List<string>();

        foreach (var addon in addonRules)
        {
            if (!MatchesConditions(addon.ConditionsJson, request))
            {
                continue;
            }

            appliedAddons.Add(addon.RuleName);
            var addonRates = ParseFeeRates(addon.FeeRatesJson);
            foreach (var kvp in addonRates)
            {
                feeRates[kvp.Key] = kvp.Value;
            }

            if (!string.IsNullOrWhiteSpace(addon.FormulaExpression))
            {
                formulaExpr = MergeAddonFormula(formulaExpr, addon.FormulaExpression);
            }
            if (addon.ApplyLateRenewalSurcharge) applySurcharge = true;
            if (addon.ApplySpectrumUserFee) applySuf = true;
        }

        var result = BuildResultFromRule(request, matchedPrimary, formulaExpr, feeRates, applySurcharge, applySuf, appliedAddons);
        return new ConditionalRuleEvaluationResult(
            Result: result,
            MatchedRuleId: matchedPrimary.Id,
            MatchedRuleName: matchedPrimary.RuleName,
            AppliedAddonRuleNames: appliedAddons
        );
    }

    public static bool MatchesConditions(string? conditionsJson, FeeCalculationRequest request)
    {
        if (string.IsNullOrWhiteSpace(conditionsJson))
        {
            return true;
        }

        var trimmed = conditionsJson.Trim();
        if (trimmed == "{}" || trimmed == "[]")
        {
            return true;
        }

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return true;
            }

            if (!root.TryGetProperty("predicates", out var predsEl) ||
                predsEl.ValueKind != JsonValueKind.Array ||
                predsEl.GetArrayLength() == 0)
            {
                return true;
            }

            var combinator = root.TryGetProperty("combinator", out var combEl) && combEl.ValueKind == JsonValueKind.String
                ? (combEl.GetString() ?? "AND").Trim().ToUpperInvariant()
                : "AND";

            var results = new List<bool>();
            foreach (var pred in predsEl.EnumerateArray())
            {
                if (pred.ValueKind != JsonValueKind.Object) continue;
                results.Add(EvaluatePredicate(pred, request));
            }

            if (results.Count == 0)
            {
                return true;
            }

            return combinator == "OR" ? results.Any(r => r) : results.All(r => r);
        }
        catch
        {
            return false;
        }
    }

    private static bool EvaluatePredicate(JsonElement pred, FeeCalculationRequest request)
    {
        var source = pred.TryGetProperty("source", out var srcEl) && srcEl.ValueKind == JsonValueKind.String
            ? (srcEl.GetString() ?? "signal").Trim().ToLowerInvariant()
            : "signal";
        var key = pred.TryGetProperty("key", out var keyEl) && keyEl.ValueKind == JsonValueKind.String
            ? keyEl.GetString()?.Trim()
            : null;
        var fieldKey = pred.TryGetProperty("fieldKey", out var fKeyEl) && fKeyEl.ValueKind == JsonValueKind.String
            ? fKeyEl.GetString()?.Trim()
            : null;
        var fieldId = pred.TryGetProperty("fieldId", out var fidEl) && fidEl.ValueKind == JsonValueKind.String
            ? fidEl.GetString()?.Trim()
            : null;
        var effectiveKey = !string.IsNullOrWhiteSpace(fieldKey) ? fieldKey : key;
        var columnKey = pred.TryGetProperty("columnKey", out var colEl) && colEl.ValueKind == JsonValueKind.String
            ? colEl.GetString()?.Trim()
            : null;
        var op = pred.TryGetProperty("operator", out var opEl) && opEl.ValueKind == JsonValueKind.String
            ? (opEl.GetString() ?? "equals").Trim().ToLowerInvariant()
            : "equals";

        string? expectedVal = null;
        var expectedValues = new List<string>();
        if (pred.TryGetProperty("value", out var valEl))
        {
            if (valEl.ValueKind == JsonValueKind.String)
            {
                expectedVal = valEl.GetString()?.Trim();
            }
            else if (valEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in valEl.EnumerateArray())
                {
                    var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                    if (!string.IsNullOrWhiteSpace(s)) expectedValues.Add(s);
                }
            }
            else if (valEl.ValueKind != JsonValueKind.Null && valEl.ValueKind != JsonValueKind.Undefined)
            {
                expectedVal = valEl.ToString().Trim();
            }
        }
        if (pred.TryGetProperty("values", out var valsEl) && valsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in valsEl.EnumerateArray())
            {
                var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                if (!string.IsNullOrWhiteSpace(s)) expectedValues.Add(s);
            }
        }

        decimal? minVal = TryReadDecimalProperty(pred, "min");
        decimal? maxVal = TryReadDecimalProperty(pred, "max");

        var actualValues = ResolvePredicateValues(source, effectiveKey, fieldId, columnKey, request);
        if (actualValues.Count > 1)
        {
            return op switch
            {
                "is_empty" => actualValues.All(string.IsNullOrWhiteSpace),
                "is_not_empty" => actualValues.Any(v => !string.IsNullOrWhiteSpace(v)),
                "not_equals" => actualValues.All(v => !ValuesMatch(v, expectedVal)),
                "not_contains" => actualValues.All(v => string.IsNullOrWhiteSpace(v) || string.IsNullOrWhiteSpace(expectedVal) || !v.Contains(expectedVal, StringComparison.OrdinalIgnoreCase)),
                _ => actualValues.Any(v => EvaluateSingleActual(v, op, expectedVal, expectedValues, minVal, maxVal))
            };
        }

        var actual = actualValues.Count == 1 ? actualValues[0] : null;
        return EvaluateSingleActual(actual, op, expectedVal, expectedValues, minVal, maxVal);
    }

    private static bool EvaluateSingleActual(
        string? actual,
        string op,
        string? expectedVal,
        List<string> expectedValues,
        decimal? minVal,
        decimal? maxVal)
    {
        return op switch
        {
            "is_empty" => string.IsNullOrWhiteSpace(actual),
            "is_not_empty" => !string.IsNullOrWhiteSpace(actual),
            "equals" => ValuesMatch(actual, expectedVal),
            "not_equals" => !ValuesMatch(actual, expectedVal),
            "in" => expectedValues.Count > 0
                ? expectedValues.Any(ev => ValuesMatch(actual, ev))
                : (!string.IsNullOrWhiteSpace(expectedVal) &&
                   expectedVal.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                       .Any(ev => ValuesMatch(actual, ev))),
            "contains" => !string.IsNullOrWhiteSpace(actual) && !string.IsNullOrWhiteSpace(expectedVal) &&
                          actual.Contains(expectedVal, StringComparison.OrdinalIgnoreCase),
            "not_contains" => string.IsNullOrWhiteSpace(actual) || string.IsNullOrWhiteSpace(expectedVal) ||
                              !actual.Contains(expectedVal, StringComparison.OrdinalIgnoreCase),
            "gt" => TryParseNumeric(actual, out var aGt) && TryParseNumeric(expectedVal, out var eGt) && aGt > eGt,
            "gte" => TryParseNumeric(actual, out var aGte) && TryParseNumeric(expectedVal, out var eGte) && aGte >= eGte,
            "lt" => TryParseNumeric(actual, out var aLt) && TryParseNumeric(expectedVal, out var eLt) && aLt < eLt,
            "lte" => TryParseNumeric(actual, out var aLte) && TryParseNumeric(expectedVal, out var eLte) && aLte <= eLte,
            "between" => TryParseNumeric(actual, out var aBet) &&
                         (!minVal.HasValue || aBet >= minVal.Value) &&
                         (!maxVal.HasValue || aBet <= maxVal.Value),
            _ => ValuesMatch(actual, expectedVal)
        };
    }

    private static List<string> ResolvePredicateValues(
        string source,
        string? key,
        string? fieldId,
        string? columnKey,
        FeeCalculationRequest request)
    {
        if (source == "field" && !string.IsNullOrWhiteSpace(columnKey))
        {
            var rawField = ResolvePredicateValue(source, key, fieldId, request);
            if (!string.IsNullOrWhiteSpace(rawField))
            {
                if (EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.IsSpreadsheetEnvelope(rawField) &&
                    EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.TryExtractColumnValues(
                        rawField,
                        columnKey,
                        maxValues: 500,
                        out var sheetValues) &&
                    sheetValues.Count > 0)
                {
                    return sheetValues;
                }

                if (rawField.TrimStart().StartsWith("[", StringComparison.Ordinal))
                {
                    var extracted = ExtractRepeaterColumnValues(rawField, columnKey);
                    if (extracted.Count > 0) return extracted;
                }
            }
            // Fallback to rawFieldValuesByKey if column value was already projected per-particular group
            var ctx = request.TechnicalContext;
            if (ctx?.RawFieldValuesByKey != null)
            {
                var normCol = NormalizeAlphaNum(columnKey);
                foreach (var kvp in ctx.RawFieldValuesByKey)
                {
                    if (NormalizeAlphaNum(kvp.Key) == normCol && !string.IsNullOrWhiteSpace(kvp.Value))
                    {
                        return new List<string> { kvp.Value };
                    }
                }
            }
            return new List<string>();
        }

        var single = ResolvePredicateValue(source, key, fieldId, request);
        return single != null ? new List<string> { single } : new List<string>();
    }

    private static List<string> ExtractRepeaterColumnValues(string repeaterJson, string columnKey)
    {
        var list = new List<string>();
        var normTarget = NormalizeAlphaNum(columnKey);
        try
        {
            using var doc = JsonDocument.Parse(repeaterJson.Trim());
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return list;

            foreach (var row in doc.RootElement.EnumerateArray())
            {
                if (row.ValueKind != JsonValueKind.Object) continue;
                foreach (var prop in row.EnumerateObject())
                {
                    if (string.Equals(prop.Name, columnKey, StringComparison.OrdinalIgnoreCase) ||
                        NormalizeAlphaNum(prop.Name) == normTarget)
                    {
                        var val = prop.Value.ValueKind == JsonValueKind.String
                            ? prop.Value.GetString()?.Trim()
                            : prop.Value.ValueKind != JsonValueKind.Null && prop.Value.ValueKind != JsonValueKind.Undefined
                                ? prop.Value.ToString().Trim()
                                : null;
                        if (!string.IsNullOrWhiteSpace(val))
                        {
                            list.Add(val);
                        }
                        break;
                    }
                }
            }
        }
        catch
        {
            // Ignore malformed JSON
        }
        return list;
    }

    private static string? ResolvePredicateValue(string source, string? key, string? fieldId, FeeCalculationRequest request)
    {
        var ctx = request.TechnicalContext;

        if (source == "field")
        {
            if (!string.IsNullOrWhiteSpace(key) && ctx?.RawFieldValuesByKey != null)
            {
                if (ctx.RawFieldValuesByKey.TryGetValue(key, out var byKey)) return byKey;
            }
            if (!string.IsNullOrWhiteSpace(fieldId) && ctx?.RawFieldValuesById != null &&
                ctx.RawFieldValuesById.TryGetValue(fieldId, out var byId))
            {
                return byId;
            }
            if (!string.IsNullOrWhiteSpace(key) && ctx?.RawFieldValuesByKey != null)
            {
                var norm = NormalizeAlphaNum(key);
                foreach (var kvp in ctx.RawFieldValuesByKey)
                {
                    if (NormalizeAlphaNum(kvp.Key) == norm) return kvp.Value;
                }
            }
            return null;
        }

        // source == "signal"
        var normalizedKey = (key ?? string.Empty).Trim().ToLowerInvariant();
        return normalizedKey switch
        {
            "stationclass" or "station_class" => ctx?.StationClassCode ?? InferStationClassFromElement(request.Element),
            "powertier" or "power_tier" => ctx?.PowerTier ?? InferPowerTierFromContext(ctx, request.Element),
            "powerwatts" or "power_watts" or "power" => ctx?.PowerWatts?.ToString(CultureInfo.InvariantCulture),
            "operationmode" or "operation_mode" or "mode" or "configuration" => ctx?.OperationMode ?? InferOperationModeFromElement(request.Element),
            "transmissionmode" or "transmission_mode" or "bandmode" => ctx?.TransmissionMode ?? InferTransmissionModeFromElement(request.Element),
            "amateurclass" or "amateur_class" => ctx?.AmateurClass ?? InferAmateurClassFromElement(request.Element),
            "modificationscope" or "modification_scope" or "modscope" => ctx?.ModificationScope ?? "Technical",
            "hasoriginalequipment" or "has_original_equipment" => ctx?.HasOriginalEquipment.HasValue == true
                ? (ctx.HasOriginalEquipment.Value ? "true" : "false")
                : null,
            "element" => request.Element,
            "applicationtype" or "application_type" => request.ApplicationType,
            "validityyears" or "years" => request.ValidityYears.ToString(CultureInfo.InvariantCulture),
            "noofunits" or "units" => request.NoOfUnits.ToString(CultureInfo.InvariantCulture),
            "noofchannels" or "channels" => request.NoOfChannels.ToString(CultureInfo.InvariantCulture),
            "noofcopies" or "copies" or "pages" => request.NoOfCopies.ToString(CultureInfo.InvariantCulture),
            "bandwidthkhz" or "bandwidth" => request.BandwidthKHz?.ToString(CultureInfo.InvariantCulture),
            "spectrumareatier" or "areatier" => request.SpectrumAreaTier,
            "frequencyband" or "freqband" => request.FrequencyBand,
            _ => !string.IsNullOrWhiteSpace(key) && ctx?.RawFieldValuesByKey != null && ctx.RawFieldValuesByKey.TryGetValue(key, out var rawVal)
                ? rawVal
                : null
        };
    }

    private static FeeCalculationResultDto BuildResultFromRule(
        FeeCalculationRequest request,
        ServiceVariantComputationRule primaryRule,
        string formulaExpr,
        Dictionary<string, decimal> feeRates,
        bool applySurcharge,
        bool applySuf,
        List<string> appliedAddons)
    {
        var lineItems = new List<CalculatedFeeLineItemDto>();
        var years = Math.Max(1, request.ValidityYears > 0 ? request.ValidityYears : 1);
        var units = Math.Max(1, request.NoOfUnits);
        var channels = Math.Max(1, request.NoOfChannels);
        var copies = Math.Max(1, request.NoOfCopies);
        var asOfDate = request.AsOfDate ?? DateTime.UtcNow;

        var hasFirstCopy = feeRates.ContainsKey(FeeConstants.Codes.FirstCopy);
        decimal subTotal = 0m;
        decimal surchargeAmount = 0m;
        decimal totalAnnualSurchargeableBase = 0m;
        decimal totalAnnualSufBase = 0m;
        var hasExplicitSuf = false;
        var hasExplicitDst = false;

        // Preserve canonical statutory ordering
        var orderedCodes = OrderFeeCodes(feeRates.Keys);
        foreach (var rawCode in orderedCodes)
        {
            var rate = feeRates[rawCode];
            if (rate <= 0m) continue;

            var code = FeeConstants.Codes.NormalizeCanonicalCode(rawCode);
            var isDst = code == FeeConstants.Codes.Dst;
            if (isDst) hasExplicitDst = true;
            if (code == FeeConstants.Codes.SpectrumUsage) hasExplicitSuf = true;

            var label = GetCanonicalParticularLabel(code);

            // Succeeding copies: (COPY - 1)
            if (code == FeeConstants.Codes.SucceedingCopies && hasFirstCopy)
            {
                var succeeding = Math.Max(0, copies - 1);
                if (succeeding <= 0) continue;
                var scAmt = SurchargeCalculator.RoundCurrency(rate * succeeding);
                lineItems.Add(new CalculatedFeeLineItemDto(
                    Particular: label,
                    ItemCode: code,
                    Description: $"{primaryRule.RuleName} ({succeeding} succeeding page(s)/copy)",
                    ValidityYears: 0,
                    NoOfUnits: succeeding,
                    FeeRate: rate,
                    Amount: scAmt,
                    CalculationNote: $"₱{rate:N2} × {succeeding} succeeding copy/copies = ₱{scAmt:N2}"
                ));
                subTotal += scAmt;
                continue;
            }

            if (isDst)
            {
                var dstAmt = SurchargeCalculator.RoundCurrency(rate);
                lineItems.Add(new CalculatedFeeLineItemDto(
                    Particular: "Documentary Stamp Tax (DST)",
                    ItemCode: FeeConstants.Codes.Dst,
                    Description: "Documentary Stamp Tax (BIR TRAIN Law)",
                    ValidityYears: 0,
                    NoOfUnits: 1,
                    FeeRate: rate,
                    Amount: dstAmt,
                    IsSurcharge: false,
                    IsTax: true,
                    CalculationNote: $"₱{dstAmt:N2} statutory DST"
                ));
                continue;
            }

            var usesYears = request.ValidityYears > 0 &&
                            FeeConstants.FormulaTokens.FeeUsesYears(formulaExpr, code, label, formExplicitlyAsksForYears: false);
            var usesUnits = FeeConstants.FormulaTokens.FeeUsesUnits(formulaExpr, code, label);
            var usesChannels = FeeConstants.FormulaTokens.FeeUsesChannels(formulaExpr, code, label);
            var usesPages = FeeConstants.FormulaTokens.FeeUsesPages(formulaExpr, code, label);

            var effYears = usesYears ? years : 0;
            var yearFactor = usesYears ? years : 1;
            var unitFactor = usesUnits ? units : 1;
            var channelFactor = usesChannels ? channels : 1;
            var pageFactor = usesPages ? copies : 1;
            var combinedQty = unitFactor * channelFactor * pageFactor;

            var amount = SurchargeCalculator.RoundCurrency(rate * yearFactor * combinedQty);
            var noteParts = new List<string> { $"₱{rate:N2}" };
            if (combinedQty > 1) noteParts.Add($"{combinedQty} unit/ch");
            if (usesYears) noteParts.Add($"{years} yr(s)");
            var note = noteParts.Count > 1 ? $"{string.Join(" × ", noteParts)} = ₱{amount:N2}" : $"₱{amount:N2} flat";

            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: label,
                ItemCode: code,
                Description: primaryRule.RuleName,
                ValidityYears: effYears,
                NoOfUnits: combinedQty,
                FeeRate: rate,
                Amount: amount,
                IsSurcharge: false,
                IsTax: false,
                CalculationNote: note
            ));
            subTotal += amount;

            var annualBase = SurchargeCalculator.RoundCurrency(rate * combinedQty);
            if (code == FeeConstants.Codes.SpectrumUsage)
            {
                totalAnnualSufBase += annualBase;
            }
            else if (FeeConstants.FormulaTokens.IsSurchargeableFee(code, label))
            {
                totalAnnualSurchargeableBase += annualBase;
            }
        }

        // Statutory Spectrum User Fee (SUF)
        if (!hasExplicitSuf && (applySuf || request.OverrideAnnualSufRate > 0m || request.BandwidthKHz > 0m))
        {
            var sufResult = SpectrumUserFeeCalculator.Calculate(
                request.Activity,
                request.ApplicationType,
                request.TechnicalContext?.StationClassCode ?? request.Element,
                years,
                channels,
                units,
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
                    ValidityYears: years,
                    NoOfUnits: channels * units,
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
            !lineItems.Any(li => li.ItemCode == FeeConstants.Codes.Roc))
        {
            var rocAmount = SurchargeCalculator.RoundCurrency(FeeConstants.Amounts.AmateurRocAnnualRate * years);
            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: "Amateur ROC Fee (Co-Collected)",
                ItemCode: FeeConstants.Codes.Roc,
                Description: "Amateur Radio Operator Certificate Fee (CCT 3rd Ed. p. 24)",
                ValidityYears: years,
                NoOfUnits: 1,
                FeeRate: FeeConstants.Amounts.AmateurRocAnnualRate,
                Amount: rocAmount,
                CalculationNote: $"₱{FeeConstants.Amounts.AmateurRocAnnualRate:N2} × {years} yr(s) = ₱{rocAmount:N2}"
            ));
            subTotal += rocAmount;
            totalAnnualSurchargeableBase += FeeConstants.Amounts.AmateurRocAnnualRate;
        }

        // Late-Renewal Surcharges against ANNUAL base only
        var shouldEvaluateSurcharge = (applySurcharge ||
                                       FeeConstants.FormulaTokens.HasSurcharge(formulaExpr) ||
                                       request.ApplicationType.SafeContains("RENEWAL"))
                                      && request.ExpirationDate.HasValue;

        if (shouldEvaluateSurcharge && request.ExpirationDate.HasValue)
        {
            if (totalAnnualSurchargeableBase > 0m)
            {
                var tier = SurchargeCalculator.CalculateSurchargeTierDetailed(request.ExpirationDate.Value, asOfDate);
                if (tier.RateMultiplier > 0m)
                {
                    var surAmt = SurchargeCalculator.RoundCurrency(totalAnnualSurchargeableBase * tier.RateMultiplier);
                    surchargeAmount += surAmt;
                    lineItems.Add(new CalculatedFeeLineItemDto(
                        Particular: "Surcharge (Late Renewal Penalty)",
                        ItemCode: FeeConstants.Codes.Surcharge,
                        Description: tier.Description,
                        ValidityYears: 0,
                        NoOfUnits: 1,
                        FeeRate: surAmt,
                        Amount: surAmt,
                        IsSurcharge: true,
                        IsTax: false,
                        CalculationNote: $"Annual Base ₱{totalAnnualSurchargeableBase:N2} × {tier.RateMultiplier:0.##} ({tier.Percentage:0.##}%) = ₱{surAmt:N2}",
                        Percentage: tier.Percentage
                    ));
                }
            }

            if (totalAnnualSufBase > 0m)
            {
                var (sufMult, _, sufDesc) = SurchargeCalculator.CalculateSufSurcharge(request.ExpirationDate.Value, asOfDate);
                if (sufMult > 0m)
                {
                    var surSufAmt = SurchargeCalculator.RoundCurrency(totalAnnualSufBase * sufMult);
                    var sufPct = Math.Round(sufMult * 100m, 2, MidpointRounding.AwayFromZero);
                    surchargeAmount += surSufAmt;
                    lineItems.Add(new CalculatedFeeLineItemDto(
                        Particular: "SUF Surcharge (Late Renewal Penalty)",
                        ItemCode: FeeConstants.Codes.SurchargeSuf,
                        Description: sufDesc,
                        ValidityYears: 0,
                        NoOfUnits: 1,
                        FeeRate: surSufAmt,
                        Amount: surSufAmt,
                        IsSurcharge: true,
                        IsTax: false,
                        CalculationNote: $"Annual SUF Base ₱{totalAnnualSufBase:N2} × {sufMult:P0} = ₱{surSufAmt:N2}",
                        Percentage: sufPct
                    ));
                }
            }
        }

        // Ensure statutory DST is included if formula includes DST and wasn't explicitly listed in FeeRatesJson
        if (!hasExplicitDst && FeeConstants.FormulaTokens.HasDst(formulaExpr))
        {
            lineItems.Add(new CalculatedFeeLineItemDto(
                Particular: "Documentary Stamp Tax (DST)",
                ItemCode: FeeConstants.Codes.Dst,
                Description: "Documentary Stamp Tax (BIR TRAIN Law)",
                ValidityYears: 0,
                NoOfUnits: 1,
                FeeRate: FeeConstants.Amounts.DocumentaryStampTax,
                Amount: FeeConstants.Amounts.DocumentaryStampTax,
                IsSurcharge: false,
                IsTax: true,
                CalculationNote: $"₱{FeeConstants.Amounts.DocumentaryStampTax:N2} statutory DST"
            ));
        }

        subTotal = SurchargeCalculator.RoundCurrency(lineItems.Where(li => !li.IsSurcharge && !li.IsTax).Sum(li => li.Amount));
        surchargeAmount = SurchargeCalculator.RoundCurrency(lineItems.Where(li => li.IsSurcharge).Sum(li => li.Amount));
        var taxAmount = SurchargeCalculator.RoundCurrency(lineItems.Where(li => li.IsTax).Sum(li => li.Amount));
        var totalAmount = SurchargeCalculator.RoundCurrency(lineItems.Sum(li => li.Amount));

        var advisories = new List<string>();
        if (appliedAddons.Count > 0)
        {
            advisories.Add($"Conditional add-on rule(s) applied: {string.Join(", ", appliedAddons)}.");
        }

        return new FeeCalculationResultDto(
            Activity: request.Activity,
            ApplicationType: request.ApplicationType,
            Element: request.Element,
            FormulaApplied: formulaExpr,
            SubTotal: subTotal,
            SurchargeAmount: surchargeAmount,
            TaxAmount: taxAmount,
            TotalAmount: totalAmount,
            LineItems: lineItems,
            Category: request.Category,
            Advisories: advisories.Count > 0 ? advisories : null,
            MatchedRuleName: primaryRule.RuleName,
            MatchedRuleId: primaryRule.Id
        );
    }

    public static Dictionary<string, decimal> ParseFeeRates(string? feeRatesJson)
    {
        var dict = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(feeRatesJson)) return dict;

        try
        {
            using var doc = JsonDocument.Parse(feeRatesJson.Trim());
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return dict;

            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                var canonical = FeeConstants.Codes.NormalizeCanonicalCode(prop.Name);
                if (prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetDecimal(out var decVal))
                {
                    dict[canonical] = decVal;
                }
                else if (prop.Value.ValueKind == JsonValueKind.String &&
                         decimal.TryParse(prop.Value.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var parsed))
                {
                    dict[canonical] = parsed;
                }
            }
        }
        catch
        {
            // Ignore malformed JSON
        }

        return dict;
    }

    private static string MergeAddonFormula(string baseFormula, string addonFormula)
    {
        var baseTrim = (baseFormula ?? string.Empty).Trim();
        var addonRhs = addonFormula.Contains('=') ? addonFormula.Split('=', 2)[1].Trim() : addonFormula.Trim();
        if (string.IsNullOrWhiteSpace(addonRhs)) return baseTrim;
        if (string.IsNullOrWhiteSpace(baseTrim)) return addonFormula.Trim();

        // Insert addon terms before "+ DST" if present
        var dstIdx = baseTrim.LastIndexOf("+ DST", StringComparison.OrdinalIgnoreCase);
        if (dstIdx >= 0)
        {
            return $"{baseTrim[..dstIdx].TrimEnd()} + {addonRhs} {baseTrim[dstIdx..].TrimStart()}";
        }

        return $"{baseTrim} + {addonRhs}";
    }

    private static IEnumerable<string> OrderFeeCodes(IEnumerable<string> codes)
    {
        static int Rank(string c) => FeeConstants.Codes.NormalizeCanonicalCode(c) switch
        {
            FeeConstants.Codes.FilingFee => 1,
            FeeConstants.Codes.ApplicationFee => 2,
            FeeConstants.Codes.Purchase => 3,
            FeeConstants.Codes.Possess => 4,
            FeeConstants.Codes.ConstructionPermit => 5,
            FeeConstants.Codes.LicenseFee => 6,
            FeeConstants.Codes.InspectionFee => 7,
            FeeConstants.Codes.Modification => 8,
            FeeConstants.Codes.SpectrumUsage => 9,
            FeeConstants.Codes.FirstCopy => 10,
            FeeConstants.Codes.SucceedingCopies => 11,
            FeeConstants.Codes.Duplicate => 12,
            FeeConstants.Codes.Dst => 99,
            _ => 50
        };

        return codes.OrderBy(Rank).ThenBy(c => c, StringComparer.OrdinalIgnoreCase);
    }

    private static string GetCanonicalParticularLabel(string code) => code switch
    {
        FeeConstants.Codes.FilingFee => "Filing Fee",
        FeeConstants.Codes.ApplicationFee => "Application Fee",
        FeeConstants.Codes.Purchase => "Purchase Permit Fee",
        FeeConstants.Codes.Possess => "Possess Permit Fee",
        FeeConstants.Codes.ConstructionPermit => "Construction Permit Fee",
        FeeConstants.Codes.LicenseFee => "License Fee",
        FeeConstants.Codes.InspectionFee => "Inspection Fee",
        FeeConstants.Codes.Modification => "Modification Fee",
        FeeConstants.Codes.SpectrumUsage => "Spectrum User Fee (SUF)",
        FeeConstants.Codes.FirstCopy => "First Copy Fee",
        FeeConstants.Codes.SucceedingCopies => "Succeeding Copies Fee",
        FeeConstants.Codes.Duplicate => "Duplicate Copy Fee",
        FeeConstants.Codes.Dst => "Documentary Stamp Tax (DST)",
        _ => code
    };

    private static bool ValuesMatch(string? actual, string? expected)
    {
        if (string.IsNullOrWhiteSpace(actual) && string.IsNullOrWhiteSpace(expected)) return true;
        if (string.IsNullOrWhiteSpace(actual) || string.IsNullOrWhiteSpace(expected)) return false;
        var aTrim = actual.Trim();
        var eTrim = expected.Trim();
        if (string.Equals(aTrim, eTrim, StringComparison.OrdinalIgnoreCase)) return true;
        // Support multi-select checkbox comma-separated values
        if (aTrim.Contains(','))
        {
            var tokens = aTrim.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            return tokens.Any(t => string.Equals(t, eTrim, StringComparison.OrdinalIgnoreCase));
        }
        return false;
    }

    private static bool TryParseNumeric(string? raw, out decimal val)
    {
        val = 0m;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        if (decimal.TryParse(raw.Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out val)) return true;
        var m = Regex.Match(raw, @"(-?\d+(?:\.\d+)?)");
        return m.Success && decimal.TryParse(m.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out val);
    }

    private static decimal? TryReadDecimalProperty(JsonElement obj, string propName)
    {
        if (!obj.TryGetProperty(propName, out var el)) return null;
        if (el.ValueKind == JsonValueKind.Number && el.TryGetDecimal(out var d)) return d;
        if (el.ValueKind == JsonValueKind.String && decimal.TryParse(el.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var parsed)) return parsed;
        return null;
    }

    private static string NormalizeAlphaNum(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return string.Empty;
        return new string(s.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
    }

    public static string? InferStationClassFromElement(string? element)
    {
        if (string.IsNullOrWhiteSpace(element)) return null;
        var up = element.Trim().ToUpperInvariant();
        if (Regex.IsMatch(up, @"\bFX\s*/\s*FB\b") || up.Contains("FX/FB")) return "FX/FB";
        if (Regex.IsMatch(up, @"\bRT\b") || up.Contains("REPEATER")) return "RT";
        if (Regex.IsMatch(up, @"\bFB\b") || up.Contains("BASE")) return "FB";
        if (Regex.IsMatch(up, @"\bML\b") || up.Contains("LAND MOBILE") || up.Contains("MOBILE")) return "ML";
        if (Regex.IsMatch(up, @"\bP\b") || up.Contains("PORTABLE") || up.Contains("HANDHELD")) return "P";
        if (Regex.IsMatch(up, @"\bFX\b") || up.Contains("FIXED")) return "FX";
        return null;
    }

    public static string? InferPowerTierFromContext(ExtractedTechnicalContext? ctx, string? element)
    {
        if (!string.IsNullOrWhiteSpace(ctx?.PowerTier)) return ctx.PowerTier;
        if (ctx?.PowerWatts.HasValue == true)
        {
            return ctx.PowerWatts.Value <= 25m ? "Low" : (ctx.PowerWatts.Value <= 100m ? "Medium" : "High");
        }
        if (string.IsNullOrWhiteSpace(element)) return null;
        var up = element.Trim().ToUpperInvariant();
        if (up.Contains("LOW") || up.Contains("<=25") || up.Contains("25W AND BELOW")) return "Low";
        if (up.Contains("MEDIUM") || up.Contains("MED ") || up.Contains("25W-100W") || up.Contains("25-100")) return "Medium";
        if (up.Contains("HIGH") || up.Contains(">100")) return "High";
        return null;
    }

    public static string? InferOperationModeFromElement(string? element)
    {
        if (string.IsNullOrWhiteSpace(element)) return null;
        var up = element.Trim().ToUpperInvariant();
        if (up.Contains("DUPLEX") || up.Contains("SEMI-DUPLEX")) return "Duplex";
        if (up.Contains("SIMPLEX")) return "Simplex";
        if (up.Contains("REPEATER")) return "Repeater";
        return null;
    }

    public static string? InferTransmissionModeFromElement(string? element)
    {
        if (string.IsNullOrWhiteSpace(element)) return null;
        var up = element.Trim().ToUpperInvariant();
        if (up.Contains("VHF") && (up.Contains("TELEPHON") || up.Contains("VOICE") || !up.Contains("CW"))) return "VHF Telephony";
        if (up.Contains("HF") && (up.Contains("TELEPHON") || up.Contains("VOICE") || !up.Contains("CW"))) return "HF Telephony";
        if (up.Contains("TELEGRAPH") || up.Contains("CW")) return "CW";
        return null;
    }

    public static string? InferAmateurClassFromElement(string? element)
    {
        if (string.IsNullOrWhiteSpace(element)) return null;
        var up = element.Trim().ToUpperInvariant();
        if (up.Contains("CLASS D") || up == "D") return "Class D";
        if (up.Contains("CLASS C") || up == "C") return "Class C";
        if (up.Contains("CLASS B") || up == "B") return "Class B";
        if (up.Contains("CLASS A") || up == "A") return "Class A";
        return null;
    }
}
