using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using EDGE.Application.Common.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Fees.Calculations;

public record ApplicationFeeExtractOverrides(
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
);

public record ExtractedParticularGroup(
    int ColumnIndex,
    string HeaderLabel,
    string ElementHint,
    int NoOfUnits,
    int? NoOfChannels = null,
    ExtractedTechnicalContext? TechnicalContext = null
);

public record ExtractedApplicationFeeInputs(
    Guid? ElementId,
    string? ElementCode,
    string? ElementName,
    bool AsksForYears,
    int ValidityYears,
    int NoOfUnits,
    int NoOfCopies,
    int NoOfChannels,
    int AdditionalServicesCount,
    DateTime? ExpirationDate,
    decimal? BandwidthKHz,
    string? SpectrumAreaTier,
    string? FrequencyBand,
    decimal? OverrideAnnualSufRate,
    bool IncludeAmateurRocCoCollection,
    bool IsRenewalVariant,
    string? PaymentStage,
    IReadOnlyDictionary<string, string> ExtractedParameters,
    IReadOnlyList<string> Advisories,
    ExtractedTechnicalContext? TechnicalContext = null
);

/// <summary>
/// Pure, deterministic extractor that derives every fee-driving input from an Application's
/// FormSubmissions (including repeatable section instances and equipment/device JSON repeaters),
/// ServiceVariant metadata, and explicit caller overrides.
/// Shared by both Fee Preview (CalculateApplicationFees) and SOA Creation (CreateSoa).
/// </summary>
public static class ApplicationFeeInputExtractor
{
    public static ExtractedApplicationFeeInputs Extract(
        Domain.Entities.Application app,
        Guid? targetApplicantId,
        Service? primaryService,
        ServiceVariant? primaryVariant,
        Form? activeServiceForm,
        ApplicationFeeExtractOverrides? overrides = null,
        DateTime? asOfDate = null,
        DateTime? priorIssuedExpiryDate = null)
    {
        var opts = overrides ?? new ApplicationFeeExtractOverrides();
        var evalDate = asOfDate ?? DateTime.UtcNow;
        var parameters = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var advisories = new List<string>();

        var targetApplicant = targetApplicantId.HasValue && targetApplicantId.Value != Guid.Empty
            ? app.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == targetApplicantId.Value)?.Applicant
            : null;

        var submissions = CollectRelevantSubmissions(app, targetApplicant);
        var rawFieldValues = submissions
            .Where(s => s.FieldValues != null)
            .SelectMany(s => s.FieldValues)
            .Where(fv => fv != null && !string.IsNullOrWhiteSpace(fv.Value))
            .ToList();

        // Branch-aware filter: ignore submitted values from sections/fields hidden by active Form Builder conditions
        var visibleFieldIds = FormConditionRuntimeEvaluator.ResolveVisibleFieldIds(
            activeServiceForm ?? submissions.FirstOrDefault(s => s.Form != null)?.Form,
            primaryVariant,
            rawFieldValues);
        var fieldValues = visibleFieldIds != null && visibleFieldIds.Count > 0
            ? rawFieldValues.Where(fv => fv.FieldId == Guid.Empty || visibleFieldIds.Contains(fv.FieldId)).ToList()
            : rawFieldValues;

        // 1. Resolve selected Element from explicit override or FormFieldValues before falling back to FirstOrDefault
        var (elementId, elementCode, elementName, elementSource) = ResolveElement(primaryVariant, fieldValues, opts.Element);
        if (!string.IsNullOrWhiteSpace(elementCode ?? elementName))
        {
            parameters["Element"] = $"{elementCode ?? elementName} ({elementSource})";
        }

        // 1b. Extract structured multi-dimensional technical signals (Station Class, Power Watts/Tier, Mode, Band, Amateur Class, Mod Scope)
        var technicalContext = ExtractTechnicalContext(fieldValues, elementCode ?? elementName, parameters);

        // 2. Resolve Validity Years via FormBuilderYearsHelper
        var (asksForYears, years) = FormBuilderYearsHelper.ResolveFormBuilderYears(
            app: app,
            targetApplicantId: targetApplicant?.Id ?? targetApplicantId,
            requestedValidityYears: opts.ValidityYears,
            category: primaryService?.ServiceCategory?.Type,
            activeServiceForm: activeServiceForm);

        // Enforce CCT 3rd Ed. p. 25 hard 1-year cap on Foreign Visitor Amateur Temporary Permit
        var variantDesc = primaryVariant?.Description ?? primaryVariant?.Type.ToString() ?? string.Empty;
        var serviceName = primaryService?.Name ?? string.Empty;
        if ((serviceName.Contains("Foreign Visitor", StringComparison.OrdinalIgnoreCase) ||
             variantDesc.Contains("Foreign Visitor", StringComparison.OrdinalIgnoreCase) ||
             variantDesc.Contains("Temporary Permit to Operate", StringComparison.OrdinalIgnoreCase)) &&
            years > 1)
        {
            years = 1;
            advisories.Add("Foreign Visitor Amateur Temporary Permit validity is capped at 1 year per NTC CCT 3rd Ed. (p. 25).");
        }

        parameters["ValidityYears"] = years > 0 ? $"{years} yr(s)" : "N/A (one-time)";

        // 3. Resolve No. of Units (explicit override -> form numeric/equipment repeater -> eligible applicants for bulk)
        var (units, unitsSource) = ResolveUnits(app, targetApplicantId, fieldValues, opts.NoOfUnits);
        parameters["NoOfUnits"] = $"{units} ({unitsSource})";

        // 4. Resolve No. of Copies
        var (copies, copiesSource) = ResolveCopies(fieldValues, opts.NoOfCopies);
        if (copies > 1 || opts.NoOfCopies.HasValue)
        {
            parameters["NoOfCopies"] = $"{copies} ({copiesSource})";
        }

        // 5. Resolve No. of Channels
        var (channels, channelsSource) = ResolveChannels(fieldValues, opts.NoOfChannels);
        if (channels > 1 || opts.NoOfChannels.HasValue)
        {
            parameters["NoOfChannels"] = $"{channels} ({channelsSource})";
        }

        // 6. Resolve Additional Services Count (VAS NAS)
        var additionalServices = opts.AdditionalServicesCount ?? ExtractAdditionalServicesCount(fieldValues) ?? 0;
        if (additionalServices > 0)
        {
            parameters["AdditionalServicesCount"] = $"{additionalServices}";
        }

        // 7. Resolve Expiration Date (Explicit override -> Form submission -> Prior renewed license ExpiryDate)
        var (expirationDate, expSource) = ResolveExpirationDate(fieldValues, opts.ExpirationDate);
        if (!expirationDate.HasValue && priorIssuedExpiryDate.HasValue)
        {
            expirationDate = priorIssuedExpiryDate.Value;
            expSource = "prior issued license";
        }
        if (expirationDate.HasValue)
        {
            parameters["ExpirationDate"] = $"{expirationDate.Value:yyyy-MM-dd} ({expSource})";
        }

        // 8. Resolve SUF inputs (Bandwidth kHz, Area Tier, Frequency Band, Engineer Override)
        var bandwidthKHz = opts.BandwidthKHz ?? ExtractBandwidthKHz(fieldValues);
        var areaTier = !string.IsNullOrWhiteSpace(opts.SpectrumAreaTier) ? opts.SpectrumAreaTier.Trim() : ExtractAreaTier(fieldValues);
        var frequencyBand = !string.IsNullOrWhiteSpace(opts.FrequencyBand) ? opts.FrequencyBand.Trim() : ExtractFrequencyBand(fieldValues);

        if (bandwidthKHz.HasValue && bandwidthKHz.Value > 0m)
        {
            parameters["BandwidthKHz"] = $"{bandwidthKHz.Value:0.##} kHz";
        }
        if (!string.IsNullOrWhiteSpace(areaTier))
        {
            parameters["SpectrumAreaTier"] = areaTier;
        }
        if (!string.IsNullOrWhiteSpace(frequencyBand))
        {
            parameters["FrequencyBand"] = frequencyBand;
        }
        if (opts.OverrideAnnualSufRate.HasValue && opts.OverrideAnnualSufRate.Value > 0m)
        {
            parameters["OverrideAnnualSufRate"] = $"₱{opts.OverrideAnnualSufRate.Value:N2}/yr";
        }

        var isRenewal = primaryVariant?.Type == ServiceVariantType.Renewal ||
                        variantDesc.Contains("RENEWAL", StringComparison.OrdinalIgnoreCase);

        var includeAmateurRoc = opts.IncludeAmateurRocCoCollection ?? false;

        // 9. Regulatory Advisories (NTC CCT 3rd Ed.)
        var combinedServiceText = $"{primaryService?.ServiceCategory?.Name} {serviceName} {variantDesc}";
        if (isRenewal && expirationDate.HasValue)
        {
            var (mult, desc) = SurchargeCalculator.CalculateSurchargeTier(expirationDate.Value, evalDate);
            if (mult > 0m)
            {
                parameters["LateRenewalSurcharge"] = desc;
            }

            if (combinedServiceText.Contains("AMATEUR", StringComparison.OrdinalIgnoreCase) &&
                SurchargeCalculator.IsExpiredOverFiveYears(expirationDate.Value, evalDate))
            {
                advisories.Add("Amateur certificate/license expired over 5 years: verify seminar/re-examination compliance per NTC MC 03-08-2012 (CCT 3rd Ed. pp. 16-17).");
            }
        }

        if (combinedServiceText.Contains("AMATEUR", StringComparison.OrdinalIgnoreCase) &&
            (combinedServiceText.Contains("STATION LICENSE", StringComparison.OrdinalIgnoreCase) || combinedServiceText.Contains("AT-RSL", StringComparison.OrdinalIgnoreCase)) &&
            !combinedServiceText.Contains("CLUB", StringComparison.OrdinalIgnoreCase) &&
            !combinedServiceText.Contains("LIFETIME", StringComparison.OrdinalIgnoreCase) &&
            !includeAmateurRoc)
        {
            advisories.Add("NTC CCT 3rd Ed. (p. 24) Note: Collect AT-ROC fee (₱60.00/yr) if applicant is applying/renewing AT-ROC together with AT-RSL.");
        }

        return new ExtractedApplicationFeeInputs(
            ElementId: elementId,
            ElementCode: elementCode,
            ElementName: elementName,
            AsksForYears: asksForYears,
            ValidityYears: years,
            NoOfUnits: Math.Max(1, units),
            NoOfCopies: Math.Max(1, copies),
            NoOfChannels: Math.Max(1, channels),
            AdditionalServicesCount: Math.Max(0, additionalServices),
            ExpirationDate: expirationDate,
            BandwidthKHz: bandwidthKHz,
            SpectrumAreaTier: areaTier,
            FrequencyBand: frequencyBand,
            OverrideAnnualSufRate: opts.OverrideAnnualSufRate,
            IncludeAmateurRocCoCollection: includeAmateurRoc,
            IsRenewalVariant: isRenewal,
            PaymentStage: opts.PaymentStage,
            ExtractedParameters: parameters,
            Advisories: advisories,
            TechnicalContext: technicalContext
        );
    }

    public static ExtractedTechnicalContext ExtractTechnicalContext(
        IReadOnlyCollection<FormFieldValue> fieldValues,
        string? elementHint,
        IDictionary<string, string>? auditParameters = null)
    {
        var rawById = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var rawByKey = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        string? stationClass = null;
        decimal? powerWatts = null;
        string? powerTier = null;
        string? operationMode = null;
        string? transmissionMode = null;
        string? amateurClass = null;
        string? modificationScope = null;
        bool? hasOrigEquip = null;

        foreach (var fv in fieldValues)
        {
            if (fv == null || string.IsNullOrWhiteSpace(fv.Value)) continue;
            var val = fv.Value.Trim();
            if (fv.FieldId != Guid.Empty && !rawById.ContainsKey(fv.FieldId.ToString()))
            {
                rawById[fv.FieldId.ToString()] = val;
            }

            var fieldKey = (fv.Field?.FieldKey ?? string.Empty).Trim();
            if (!string.IsNullOrEmpty(fieldKey) && !rawByKey.ContainsKey(fieldKey))
            {
                rawByKey[fieldKey] = val;
            }

            var label = (fv.Field?.Label ?? string.Empty).Trim();
            if (!string.IsNullOrEmpty(label) && !rawByKey.ContainsKey(label))
            {
                rawByKey[label] = val;
            }

            if (val.StartsWith("[") || val.StartsWith("{")) continue;

            var l = label.ToLowerInvariant();
            if (stationClass == null && (l.Contains("station class") || l.Contains("class of station") || l.Contains("type of station") || l.Contains("station type")))
            {
                stationClass = NormalizeStationClassCode(val);
            }
            else if (powerWatts == null && powerTier == null && (l.Contains("power") || l.Contains("erp") || l.Contains("watt")))
            {
                var parsedW = TryParsePowerWatts(val);
                if (parsedW.HasValue)
                {
                    powerWatts = parsedW.Value;
                    powerTier = parsedW.Value <= 25m ? "Low" : (parsedW.Value <= 100m ? "Medium" : "High");
                }
                else
                {
                    powerTier = ConditionalComputationRuleEvaluator.InferPowerTierFromContext(null, val);
                }
            }
            else if (operationMode == null && (l.Contains("configuration") || l.Contains("operation mode") || l.Contains("simplex") || l.Contains("duplex") || l == "mode"))
            {
                operationMode = ConditionalComputationRuleEvaluator.InferOperationModeFromElement(val) ?? val;
            }
            else if (transmissionMode == null && (l.Contains("transmission") || l.Contains("emission") || l.Contains("coastal") || l.Contains("telephony") || l.Contains("telegraphy") || l.Contains("hf/vhf")))
            {
                transmissionMode = ConditionalComputationRuleEvaluator.InferTransmissionModeFromElement(val) ?? val;
            }
            else if (amateurClass == null && (l.Contains("amateur class") || l.Contains("operator class") || l == "class"))
            {
                amateurClass = ConditionalComputationRuleEvaluator.InferAmateurClassFromElement(val);
            }
            else if (modificationScope == null && (l.Contains("modification") && (l.Contains("due to") || l.Contains("type") || l.Contains("scope") || l.Contains("reason") || l.Contains("nature"))))
            {
                modificationScope = NormalizeModificationScope(val);
            }
            else if (!hasOrigEquip.HasValue && l.Contains("originally installed"))
            {
                hasOrigEquip = val.Contains("with", StringComparison.OrdinalIgnoreCase) && !val.Contains("without", StringComparison.OrdinalIgnoreCase);
            }
        }

        // Fallback inference from elementHint when dedicated fields weren't filled
        stationClass ??= ConditionalComputationRuleEvaluator.InferStationClassFromElement(elementHint);
        if (powerWatts == null && string.IsNullOrWhiteSpace(powerTier))
        {
            var hintW = TryParsePowerWatts(elementHint);
            if (hintW.HasValue)
            {
                powerWatts = hintW.Value;
                powerTier = hintW.Value <= 25m ? "Low" : (hintW.Value <= 100m ? "Medium" : "High");
            }
            else
            {
                powerTier = ConditionalComputationRuleEvaluator.InferPowerTierFromContext(null, elementHint);
            }
        }
        operationMode ??= ConditionalComputationRuleEvaluator.InferOperationModeFromElement(elementHint);
        transmissionMode ??= ConditionalComputationRuleEvaluator.InferTransmissionModeFromElement(elementHint);
        amateurClass ??= ConditionalComputationRuleEvaluator.InferAmateurClassFromElement(elementHint);

        if (auditParameters != null)
        {
            if (!string.IsNullOrWhiteSpace(stationClass)) auditParameters["StationClass"] = stationClass;
            if (powerWatts.HasValue) auditParameters["PowerOutput"] = $"{powerWatts.Value:0.##}W ({powerTier})";
            else if (!string.IsNullOrWhiteSpace(powerTier)) auditParameters["PowerTier"] = powerTier;
            if (!string.IsNullOrWhiteSpace(operationMode)) auditParameters["OperationMode"] = operationMode;
            if (!string.IsNullOrWhiteSpace(transmissionMode)) auditParameters["TransmissionMode"] = transmissionMode;
            if (!string.IsNullOrWhiteSpace(amateurClass)) auditParameters["AmateurClass"] = amateurClass;
            if (!string.IsNullOrWhiteSpace(modificationScope)) auditParameters["ModificationScope"] = modificationScope;
        }

        return new ExtractedTechnicalContext(
            StationClassCode: stationClass,
            PowerWatts: powerWatts,
            PowerTier: powerTier,
            OperationMode: operationMode,
            TransmissionMode: transmissionMode,
            AmateurClass: amateurClass,
            ModificationScope: modificationScope,
            HasOriginalEquipment: hasOrigEquip,
            RawFieldValuesById: rawById,
            RawFieldValuesByKey: rawByKey
        );
    }

    public static string? NormalizeStationClassCode(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var inferred = ConditionalComputationRuleEvaluator.InferStationClassFromElement(raw);
        return inferred ?? raw.Trim().ToUpperInvariant();
    }

    public static decimal? TryParsePowerWatts(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        // Skip range strings like "25W-100W" or ">100W" so they fall through to keyword tier matching
        if (trimmed.Contains('-') || trimmed.Contains('>') || trimmed.Contains('<') || trimmed.Contains('–'))
        {
            return null;
        }
        if (decimal.TryParse(trimmed, NumberStyles.Any, CultureInfo.InvariantCulture, out var direct) && direct > 0m)
        {
            return direct;
        }
        var match = Regex.Match(trimmed, @"^(\d+(?:\.\d+)?)\s*(?:w|watt|watts)?$", RegexOptions.IgnoreCase);
        if (match.Success && decimal.TryParse(match.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out var watts) && watts > 0m)
        {
            return watts;
        }
        return null;
    }

    public static string NormalizeModificationScope(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "Technical";
        var up = raw.Trim().ToUpperInvariant();
        if (up.Contains("ADMIN") ||
            (up.Contains("NAME") && !up.Contains("LOCATION") && !up.Contains("EQUIPMENT") && !up.Contains("FREQUENCY")) ||
            (up.Contains("OWNERSHIP") && !up.Contains("LOCATION") && !up.Contains("EQUIPMENT")) ||
            up.Contains("ADDRESS ONLY") ||
            up.Contains("CLERICAL") ||
            up.Contains("NO CPF") ||
            up.Contains("WITHOUT CPF"))
        {
            return "Administrative";
        }
        return "Technical";
    }

    private static List<FormSubmission> CollectRelevantSubmissions(Domain.Entities.Application app, Applicant? targetApplicant)
    {
        var submissions = new List<FormSubmission>();
        if (targetApplicant?.FormSubmission != null)
        {
            submissions.Add(targetApplicant.FormSubmission);
        }

        if (app.FormSubmissions != null)
        {
            if (targetApplicant != null)
            {
                submissions.AddRange(app.FormSubmissions.Where(fs => fs.ApplicantId == targetApplicant.Id && !submissions.Contains(fs)));
            }
            else
            {
                submissions.AddRange(app.FormSubmissions.Where(fs => !submissions.Contains(fs)));
            }
        }

        if (targetApplicant == null && app.ApplicationApplicants != null)
        {
            foreach (var aa in app.ApplicationApplicants)
            {
                if (aa.Applicant?.FormSubmission != null && !submissions.Contains(aa.Applicant.FormSubmission))
                {
                    submissions.Add(aa.Applicant.FormSubmission);
                }
            }
        }

        return submissions;
    }

    private static (Guid? Id, string? Code, string? Name, string Source) ResolveElement(
        ServiceVariant? variant,
        List<FormFieldValue> fieldValues,
        string? explicitElementOverride = null)
    {
        var variantElements = variant?.ServiceVariantElements?
            .Where(e => e != null && !e.IsDeleted)
            .ToList() ?? new List<ServiceVariantElement>();

        if (!string.IsNullOrWhiteSpace(explicitElementOverride))
        {
            var trimmedOverride = explicitElementOverride.Trim();
            var exactOverride = variantElements.FirstOrDefault(ve =>
                (Guid.TryParse(trimmedOverride, out var gid) && ve.Id == gid) ||
                string.Equals(ve.Code, trimmedOverride, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(ve.Description, trimmedOverride, StringComparison.OrdinalIgnoreCase));
            if (exactOverride != null)
            {
                return (exactOverride.Id, exactOverride.Code, exactOverride.Description ?? exactOverride.Code, "Override");
            }

            var partialOverride = variantElements.FirstOrDefault(ve =>
                (!string.IsNullOrWhiteSpace(ve.Code) && trimmedOverride.Contains(ve.Code, StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrWhiteSpace(ve.Description) && trimmedOverride.Contains(ve.Description, StringComparison.OrdinalIgnoreCase)));
            if (partialOverride != null)
            {
                return (partialOverride.Id, partialOverride.Code, partialOverride.Description ?? partialOverride.Code, "Override");
            }

            return (null, trimmedOverride, trimmedOverride, "Override");
        }

        if (variantElements.Count > 0 && fieldValues.Count > 0)
        {
            // Pass 1: Prioritize fields whose label explicitly indicates class/element/category/power/station type
            var prioritizedValues = fieldValues
                .OrderByDescending(fv => IsElementFieldLabel(fv.Field?.Label))
                .ToList();

            foreach (var fv in prioritizedValues)
            {
                var raw = (fv.Value ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(raw)) continue;

                // Exact match on Guid, Code, or Description
                var exact = variantElements.FirstOrDefault(ve =>
                    (Guid.TryParse(raw, out var gid) && ve.Id == gid) ||
                    string.Equals(ve.Code, raw, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(ve.Description, raw, StringComparison.OrdinalIgnoreCase));

                if (exact != null)
                {
                    return (
                        exact.Id,
                        exact.Code,
                        exact.Description ?? exact.Code,
                        $"Form: {fv.Field?.Label ?? "Field"}"
                    );
                }

                // Partial / contains match on element-labeled fields (e.g., "1RTG - First Class" matches "1RTG")
                if (IsElementFieldLabel(fv.Field?.Label))
                {
                    var partial = variantElements.FirstOrDefault(ve =>
                        (!string.IsNullOrWhiteSpace(ve.Code) && raw.Contains(ve.Code, StringComparison.OrdinalIgnoreCase)) ||
                        (!string.IsNullOrWhiteSpace(ve.Description) && raw.Contains(ve.Description, StringComparison.OrdinalIgnoreCase)));

                    if (partial != null)
                    {
                        return (
                            partial.Id,
                            partial.Code,
                            partial.Description ?? partial.Code,
                            $"Form: {fv.Field?.Label ?? "Field"}"
                        );
                    }
                }
            }
        }

        // Pass 2: Even if variant has no ServiceVariantElements seeded, extract station/power/class hint from form
        foreach (var fv in fieldValues.Where(v => IsElementFieldLabel(v.Field?.Label)))
        {
            var raw = (fv.Value ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(raw) && raw.Length <= 120 && !raw.StartsWith("[") && !raw.StartsWith("{"))
            {
                return (null, raw, raw, $"Form: {fv.Field?.Label}");
            }
        }

        // Pass 3: Fallback to primaryVariant's first element
        var first = variantElements.FirstOrDefault();
        if (first != null)
        {
            return (
                first.Id,
                first.Code,
                first.Description ?? first.Code,
                "Variant Default"
            );
        }

        return (null, null, null, "None");
    }

    private static (int Units, string Source) ResolveUnits(
        Domain.Entities.Application app,
        Guid? targetApplicantId,
        List<FormFieldValue> fieldValues,
        int? explicitOverride)
    {
        if (explicitOverride.HasValue && explicitOverride.Value > 0)
        {
            return (explicitOverride.Value, "Override");
        }

        // Bulk consolidated (no specific applicantId and multiple eligible applicants)
        var completeApplicantsCount = app.ApplicationApplicants?.Count(aa =>
            aa.Applicant == null ||
            aa.Applicant.Status != ApplicantStatus.Incomplete ||
            string.IsNullOrWhiteSpace(aa.Applicant.EvaluationRemarks)) ?? 0;
        var applicantsCount = completeApplicantsCount > 0
            ? completeApplicantsCount
            : (app.ApplicationApplicants?.Count ?? 1);

        var isSingleApplicantScope = (targetApplicantId.HasValue && targetApplicantId.Value != Guid.Empty) || applicantsCount <= 1;

        if (isSingleApplicantScope)
        {
            // 1. Explicit numeric unit/quantity field in form
            foreach (var fv in fieldValues)
            {
                if (IsUnitsFieldLabel(fv.Field?.Label))
                {
                    var parsed = TryParsePositiveInt(fv.Value);
                    if (parsed.HasValue && parsed.Value > 0)
                    {
                        return (parsed.Value, $"Form: {fv.Field?.Label}");
                    }
                }
            }

            // 2. Count rows in equipment/radio/device repeater arrays OR bulk spreadsheet envelopes
            var maxRepeaterRows = 0;
            string? repeaterLabel = null;
            foreach (var fv in fieldValues)
            {
                var val = (fv.Value ?? string.Empty).Trim();
                var isSpreadsheet = TabularFieldPayloadHelper.IsSpreadsheetEnvelope(val);
                var isJsonArray = val.StartsWith("[") && val.EndsWith("]");
                if (!isSpreadsheet && !isJsonArray) continue;

                var feeTarget = TabularFieldPayloadHelper.ExtractFeeCountTarget(fv.Field?.ValidationRules);
                if (feeTarget == TabularFieldPayloadHelper.FeeTargetNone ||
                    feeTarget == TabularFieldPayloadHelper.FeeTargetChannels)
                {
                    continue;
                }

                var eligibleForUnits =
                    feeTarget == TabularFieldPayloadHelper.FeeTargetUnits ||
                    IsEquipmentRepeaterLabel(fv.Field?.Label, fv.FieldId);
                if (!eligibleForUnits) continue;

                var count = isSpreadsheet
                    ? (TabularFieldPayloadHelper.TryCountNonEmptyRows(val, out var sheetCount) ? sheetCount : 0)
                    : TryCountNonEmptyJsonArrayItems(val);
                if (count > maxRepeaterRows)
                {
                    maxRepeaterRows = count;
                    repeaterLabel = fv.Field?.Label;
                }
            }

            if (maxRepeaterRows > 0)
            {
                return (maxRepeaterRows, $"Equipment / Bulk Table: {repeaterLabel ?? "Units"}");
            }

            // 3. Count distinct repeatable section instances on equipment-labeled fields (if present)
            var equipmentValuesByField = fieldValues
                .Where(fv => IsEquipmentInstanceFieldLabel(fv.Field?.Label))
                .GroupBy(fv => fv.FieldId)
                .Select(g => g.Count())
                .DefaultIfEmpty(0)
                .Max();

            if (equipmentValuesByField > 1)
            {
                return (equipmentValuesByField, "Repeatable Equipment Sections");
            }

            return (1, "Default");
        }

        return (Math.Max(1, applicantsCount), "Bulk Eligible Applicants");
    }

    private static (int Copies, string Source) ResolveCopies(List<FormFieldValue> fieldValues, int? explicitOverride)
    {
        if (explicitOverride.HasValue && explicitOverride.Value > 0)
        {
            return (explicitOverride.Value, "Override");
        }

        foreach (var fv in fieldValues)
        {
            if (IsCopiesFieldLabel(fv.Field?.Label))
            {
                var parsed = TryParsePositiveInt(fv.Value);
                if (parsed.HasValue && parsed.Value > 0)
                {
                    return (parsed.Value, $"Form: {fv.Field?.Label}");
                }
            }
        }

        return (1, "Default");
    }

    private static (int Channels, string Source) ResolveChannels(List<FormFieldValue> fieldValues, int? explicitOverride)
    {
        if (explicitOverride.HasValue && explicitOverride.Value > 0)
        {
            return (explicitOverride.Value, "Override");
        }

        foreach (var fv in fieldValues)
        {
            if (IsChannelsFieldLabel(fv.Field?.Label))
            {
                var parsed = TryParsePositiveInt(fv.Value);
                if (parsed.HasValue && parsed.Value > 0)
                {
                    return (parsed.Value, $"Form: {fv.Field?.Label}");
                }
            }
        }

        // Fallback: count rows in Bulk Spreadsheet (or repeater) fields explicitly configured as Channels/Frequencies
        var maxChannelRows = 0;
        string? channelFieldLabel = null;
        foreach (var fv in fieldValues)
        {
            var val = (fv.Value ?? string.Empty).Trim();
            var isSpreadsheet = TabularFieldPayloadHelper.IsSpreadsheetEnvelope(val);
            var isJsonArray = val.StartsWith("[") && val.EndsWith("]");
            if (!isSpreadsheet && !isJsonArray) continue;

            var feeTarget = TabularFieldPayloadHelper.ExtractFeeCountTarget(fv.Field?.ValidationRules);
            if (feeTarget == TabularFieldPayloadHelper.FeeTargetNone ||
                feeTarget == TabularFieldPayloadHelper.FeeTargetUnits)
            {
                continue;
            }

            var eligibleForChannels =
                feeTarget == TabularFieldPayloadHelper.FeeTargetChannels ||
                (isSpreadsheet && IsFrequencyOrChannelSpreadsheetLabel(fv.Field?.Label));
            if (!eligibleForChannels) continue;

            if (TabularFieldPayloadHelper.TryCountNonEmptyRows(val, out var rowCount) && rowCount > maxChannelRows)
            {
                maxChannelRows = rowCount;
                channelFieldLabel = fv.Field?.Label;
            }
        }

        if (maxChannelRows > 0)
        {
            return (maxChannelRows, $"Bulk Spreadsheet: {channelFieldLabel ?? "Channels"}");
        }

        return (1, "Default");
    }

    private static int? ExtractAdditionalServicesCount(List<FormFieldValue> fieldValues)
    {
        foreach (var fv in fieldValues)
        {
            var label = (fv.Field?.Label ?? string.Empty).Trim().ToLowerInvariant();
            if (label.Contains("additional service") || label.Contains("excess service") || label == "nas")
            {
                var parsed = TryParseNonNegativeInt(fv.Value);
                if (parsed.HasValue) return parsed.Value;
            }
            if (label.Contains("no. of services") || label.Contains("number of services") || label.Contains("total services"))
            {
                var parsed = TryParsePositiveInt(fv.Value);
                if (parsed.HasValue) return Math.Max(0, parsed.Value - 5);
            }
        }

        return null;
    }

    private static (DateTime? ExpirationDate, string Source) ResolveExpirationDate(List<FormFieldValue> fieldValues, DateTime? explicitOverride)
    {
        if (explicitOverride.HasValue)
        {
            return (explicitOverride.Value, "Override");
        }

        foreach (var fv in fieldValues)
        {
            if (IsExpirationDateFieldLabel(fv.Field?.Label))
            {
                if (DateTime.TryParse(fv.Value?.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var dt) ||
                    DateTime.TryParse(fv.Value?.Trim(), out dt))
                {
                    return (dt, $"Form: {fv.Field?.Label}");
                }
            }
        }

        return (null, "None");
    }

    private static decimal? ExtractBandwidthKHz(List<FormFieldValue> fieldValues)
    {
        foreach (var fv in fieldValues)
        {
            var label = (fv.Field?.Label ?? string.Empty).Trim().ToLowerInvariant();
            if (!label.Contains("bandwidth") && !label.Contains("bw")) continue;

            var raw = (fv.Value ?? string.Empty).Trim();
            var match = Regex.Match(raw, @"(\d+(?:\.\d+)?)");
            if (!match.Success) continue;
            if (!decimal.TryParse(match.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out var val) || val <= 0m) continue;

            // Convert MHz to kHz when unit explicitly says MHz
            if (raw.Contains("mhz", StringComparison.OrdinalIgnoreCase) || label.Contains("mhz"))
            {
                return val * 1000m;
            }

            return val;
        }

        return null;
    }

    private static string? ExtractAreaTier(List<FormFieldValue> fieldValues)
    {
        foreach (var fv in fieldValues)
        {
            var label = (fv.Field?.Label ?? string.Empty).Trim().ToLowerInvariant();
            if (label.Contains("area tier") || label.Contains("spectrum area") || label.Contains("service area") || label.Contains("station location") || label.Contains("city/municipality") || label.Contains("province"))
            {
                var raw = (fv.Value ?? string.Empty).Trim();
                if (!string.IsNullOrWhiteSpace(raw)) return raw;
            }
        }

        return null;
    }

    private static string? ExtractFrequencyBand(List<FormFieldValue> fieldValues)
    {
        foreach (var fv in fieldValues)
        {
            var label = (fv.Field?.Label ?? string.Empty).Trim().ToLowerInvariant();
            if (label.Contains("frequency band") || label.Contains("freq band") || label.Contains("operating band"))
            {
                var raw = (fv.Value ?? string.Empty).Trim();
                if (!string.IsNullOrWhiteSpace(raw)) return raw;
            }
        }

        return null;
    }

    public static bool IsFeeDrivingFieldLabel(string? label)
    {
        return FormBuilderYearsHelper.IsYearsFieldLabel(label) ||
               IsElementFieldLabel(label) ||
               IsUnitsFieldLabel(label) ||
               IsEquipmentRepeaterLabel(label) ||
               IsCopiesFieldLabel(label) ||
               IsChannelsFieldLabel(label) ||
               IsExpirationDateFieldLabel(label) ||
               (!string.IsNullOrWhiteSpace(label) && (
                   label.Contains("bandwidth", StringComparison.OrdinalIgnoreCase) ||
                   label.Contains("additional service", StringComparison.OrdinalIgnoreCase) ||
                   label.Contains("frequency band", StringComparison.OrdinalIgnoreCase)));
    }

    private static bool IsElementFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l.Contains("element") ||
               l.Contains("class of") ||
               l.Contains("operator class") ||
               l.Contains("amateur class") ||
               l.Contains("station class") ||
               l.Contains("station type") ||
               l.Contains("type of station") ||
               l.Contains("type of certificate") ||
               l.Contains("certificate type") ||
               l.Contains("power") ||
               l.Contains("erp") ||
               l.Contains("branch") ||
               l.Contains("main / branch") ||
               l.Contains("duplex") ||
               l.Contains("simplex") ||
               l.Contains("device type") ||
               l == "class" ||
               l == "category";
    }

    private static bool IsUnitsFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l == "no. of units" ||
               l == "no of units" ||
               l == "number of units" ||
               l == "units" ||
               l == "quantity" ||
               l.Contains("no. of units") ||
               l.Contains("no of units") ||
               l.Contains("number of units") ||
               l.Contains("no. of equipment") ||
               l.Contains("number of equipment") ||
               l.Contains("no. of devices") ||
               l.Contains("number of devices") ||
               l.Contains("no. of stations") ||
               l.Contains("number of stations") ||
               l.Contains("total units");
    }

    private static bool IsEquipmentRepeaterLabel(string? label, Guid? fieldId = null)
    {
        if (fieldId.HasValue && fieldId.Value == Guid.Parse("fd000000-0000-0000-0000-000000000340"))
        {
            return true;
        }
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l == "particulars" ||
               l.Contains("equipment") ||
               l.Contains("transceiver") ||
               l.Contains("radio") ||
               l.Contains("device") ||
               l.Contains("station") ||
               l.Contains("unit") ||
               l.Contains("serial");
    }

    private static bool IsEquipmentInstanceFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l.Contains("serial number") ||
               l.Contains("serial no") ||
               l.Contains("make/model") ||
               l.Contains("make / model") ||
               l.Contains("equipment model") ||
               l.Contains("transceiver model");
    }

    private static bool IsCopiesFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l == "no. of copies" ||
               l == "no of copies" ||
               l == "number of copies" ||
               l == "copies" ||
               l == "pages" ||
               l.Contains("no. of copies") ||
               l.Contains("no of copies") ||
               l.Contains("number of copies") ||
               l.Contains("no. of pages") ||
               l.Contains("number of pages");
    }

    private static bool IsChannelsFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l == "no. of channels" ||
               l == "no of channels" ||
               l == "number of channels" ||
               l == "channels" ||
               l.Contains("no. of channels") ||
               l.Contains("no of channels") ||
               l.Contains("number of channels");
    }

    private static bool IsFrequencyOrChannelSpreadsheetLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        return l.Contains("frequenc") || l.Contains("channel");
    }

    private static bool IsExpirationDateFieldLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return false;
        var l = label.Trim().ToLowerInvariant();
        if (l.Contains("birth") || l.Contains("issue")) return false;
        return l.Contains("expiration date") ||
               l.Contains("date of expiration") ||
               l.Contains("expiry date") ||
               l.Contains("valid until") ||
               l.Contains("validity date") ||
               l.Contains("license expiry") ||
               l.Contains("permit expiry") ||
               l.Contains("certificate expiry");
    }

    private static int? TryParsePositiveInt(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        if (int.TryParse(trimmed, out var direct) && direct > 0) return direct;
        var match = Regex.Match(trimmed, @"\b(\d+)\b");
        if (match.Success && int.TryParse(match.Groups[1].Value, out var extracted) && extracted > 0) return extracted;
        return null;
    }

    private static int? TryParseNonNegativeInt(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var trimmed = raw.Trim();
        if (int.TryParse(trimmed, out var direct) && direct >= 0) return direct;
        var match = Regex.Match(trimmed, @"\b(\d+)\b");
        if (match.Success && int.TryParse(match.Groups[1].Value, out var extracted) && extracted >= 0) return extracted;
        return null;
    }

    private static int TryCountNonEmptyJsonArrayItems(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return 0;

            int count = 0;
            foreach (var elem in doc.RootElement.EnumerateArray())
            {
                if (elem.ValueKind == JsonValueKind.Object)
                {
                    var hasAnyValue = elem.EnumerateObject().Any(p =>
                        p.Value.ValueKind != JsonValueKind.Null &&
                        !string.IsNullOrWhiteSpace(p.Value.ToString()));
                    if (hasAnyValue) count++;
                }
                else if (elem.ValueKind != JsonValueKind.Null && !string.IsNullOrWhiteSpace(elem.ToString()))
                {
                    count++;
                }
            }
            return count;
        }
        catch
        {
            return 0;
        }
    }

    /// <summary>
    /// Detects distinct station/equipment particular groups from Licensing equipment repeaters
    /// (e.g., Fixed Base, Mobile, Portable, Repeater rows) when 2+ distinct particular classes exist.
    /// </summary>
    public static IReadOnlyList<ExtractedParticularGroup> ExtractMultiParticularGroups(
        Domain.Entities.Application app,
        Guid? targetApplicantId,
        Service? primaryService,
        ServiceVariant? primaryVariant = null,
        Form? activeServiceForm = null)
    {
        if (primaryService?.ServiceCategory?.Type != ServiceCategoryType.License)
        {
            return Array.Empty<ExtractedParticularGroup>();
        }

        var targetApplicant = targetApplicantId.HasValue && targetApplicantId.Value != Guid.Empty
            ? app.ApplicationApplicants?.FirstOrDefault(aa => aa.ApplicantId == targetApplicantId.Value)?.Applicant
            : null;

        var submissions = CollectRelevantSubmissions(app, targetApplicant);
        var rawFieldValues = submissions
            .Where(s => s.FieldValues != null)
            .SelectMany(s => s.FieldValues)
            .Where(fv => fv != null && !string.IsNullOrWhiteSpace(fv.Value))
            .ToList();

        var visibleFieldIds = FormConditionRuntimeEvaluator.ResolveVisibleFieldIds(
            activeServiceForm ?? submissions.FirstOrDefault(s => s.Form != null)?.Form,
            primaryVariant,
            rawFieldValues);
        var fieldValues = visibleFieldIds != null && visibleFieldIds.Count > 0
            ? rawFieldValues.Where(fv => fv.FieldId == Guid.Empty || visibleFieldIds.Contains(fv.FieldId)).ToList()
            : rawFieldValues;

        var groups = new List<(string Key, string Label, string ElementHint, int Units, int? Channels, ExtractedTechnicalContext TechCtx)>();
        var groupIndex = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        foreach (var fv in fieldValues)
        {
            var raw = (fv.Value ?? string.Empty).Trim();
            if (!raw.StartsWith("[") || !raw.EndsWith("]")) continue;
            if (!IsEquipmentRepeaterLabel(fv.Field?.Label, fv.FieldId)) continue;

            try
            {
                using var doc = JsonDocument.Parse(raw);
                if (doc.RootElement.ValueKind != JsonValueKind.Array) continue;

                foreach (var item in doc.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object) continue;

                    string? stationClass = null;
                    string? powerClass = null;
                    string? configMode = null;
                    string? callSign = null;
                    int rowUnits = 1;
                    int? rowChannels = null;

                    foreach (var prop in item.EnumerateObject())
                    {
                        var k = prop.Name.Trim().ToLowerInvariant();

                        // Nested equipments array inside NTC 1-11 Particulars repeater
                        if (prop.Value.ValueKind == JsonValueKind.Array && (k == "equipments" || k.Contains("serial")))
                        {
                            var nestedCount = prop.Value.GetArrayLength();
                            if (nestedCount > 0) rowUnits = Math.Max(rowUnits, nestedCount);
                            continue;
                        }

                        var v = prop.Value.ValueKind == JsonValueKind.String
                            ? prop.Value.GetString()?.Trim()
                            : (prop.Value.ValueKind != JsonValueKind.Null && prop.Value.ValueKind != JsonValueKind.Undefined
                                ? prop.Value.ToString().Trim()
                                : null);
                        if (string.IsNullOrWhiteSpace(v)) continue;

                        if (stationClass == null && (k.Contains("stationclass") || k.Contains("station_class") || k.Contains("stationtype") || k.Contains("station_type") || k.Contains("classofstation") || k == "class" || k == "station" || k == "element" || k.Contains("type_of_station")))
                        {
                            stationClass = v;
                        }
                        else if (powerClass == null && (k.Contains("power") || k.Contains("watt") || k.Contains("erp")))
                        {
                            powerClass = v;
                        }
                        else if (configMode == null && (k.Contains("configuration") || k.Contains("mode") || k.Contains("simplex") || k.Contains("duplex")))
                        {
                            configMode = v;
                        }
                        else if (callSign == null && (k.Contains("callsign") || k.Contains("call_sign")))
                        {
                            callSign = v;
                        }
                        else if (k.Contains("unit") || k == "qty" || k.Contains("quantity"))
                        {
                            var parsedU = TryParsePositiveInt(v);
                            if (parsedU.HasValue) rowUnits = parsedU.Value;
                        }
                        else if (k.Contains("channel"))
                        {
                            var parsedCh = TryParsePositiveInt(v);
                            if (parsedCh.HasValue) rowChannels = parsedCh.Value;
                        }
                    }

                    if (string.IsNullOrWhiteSpace(stationClass)) continue;

                    var normStationClass = NormalizeStationClassCode(stationClass) ?? stationClass;
                    var parsedWatts = TryParsePowerWatts(powerClass);
                    var resolvedTier = parsedWatts.HasValue
                        ? (parsedWatts.Value <= 25m ? "Low" : (parsedWatts.Value <= 100m ? "Medium" : "High"))
                        : ConditionalComputationRuleEvaluator.InferPowerTierFromContext(null, powerClass);
                    var resolvedMode = ConditionalComputationRuleEvaluator.InferOperationModeFromElement(configMode)
                        ?? ConditionalComputationRuleEvaluator.InferOperationModeFromElement(powerClass);

                    var descriptorParts = new List<string>();
                    if (!string.IsNullOrWhiteSpace(resolvedTier)) descriptorParts.Add($"{resolvedTier} Power");
                    else if (!string.IsNullOrWhiteSpace(powerClass)) descriptorParts.Add(powerClass);
                    if (!string.IsNullOrWhiteSpace(resolvedMode)) descriptorParts.Add(resolvedMode);

                    var label = descriptorParts.Count > 0
                        ? $"{normStationClass} ({string.Join(", ", descriptorParts)})"
                        : (!string.IsNullOrWhiteSpace(callSign) ? $"{normStationClass} - {callSign}" : normStationClass);
                    var elementHint = descriptorParts.Count > 0
                        ? $"{normStationClass} {string.Join(" ", descriptorParts)}"
                        : normStationClass;
                    var key = label.Trim();

                    var groupTechCtx = new ExtractedTechnicalContext(
                        StationClassCode: normStationClass,
                        PowerWatts: parsedWatts,
                        PowerTier: resolvedTier,
                        OperationMode: resolvedMode
                    );

                    if (groupIndex.TryGetValue(key, out var idx))
                    {
                        var cur = groups[idx];
                        groups[idx] = (cur.Key, cur.Label, cur.ElementHint, cur.Units + rowUnits, cur.Channels ?? rowChannels, cur.TechCtx);
                    }
                    else
                    {
                        groupIndex[key] = groups.Count;
                        groups.Add((key, label, elementHint, rowUnits, rowChannels, groupTechCtx));
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON
            }
        }

        if (groups.Count < 2)
        {
            return Array.Empty<ExtractedParticularGroup>();
        }

        return groups
            .Select((g, i) => new ExtractedParticularGroup(
                ColumnIndex: i + 1,
                HeaderLabel: g.Label.Length > 200 ? g.Label[..200] : g.Label,
                ElementHint: g.ElementHint,
                NoOfUnits: Math.Max(1, g.Units),
                NoOfChannels: g.Channels,
                TechnicalContext: g.TechCtx))
            .ToList();
    }
}
