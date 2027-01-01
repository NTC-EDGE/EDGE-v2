using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Forms.Dtos;

public sealed record FormFieldKeyEntryDto(Guid FieldId, string FieldKey, string Label);

public class FormFieldOptionDto
{
    public string? Id { get; set; }
    public string Label { get; set; } = string.Empty;
    public string Value { get; set; } = string.Empty;
}

public class FormFieldDto
{
    /// <summary>
    /// The FieldId (GUID) — relational database identifier for form submission values.
    /// </summary>
    public Guid FieldId { get; set; }
    /// <summary>
    /// Deterministic, human-readable, conflict-free key (lowercase snake_case) referenced by validation & visibility rules.
    /// </summary>
    public string FieldKey { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty;
    public bool IsRequired { get; set; }
    public int OrderIndex { get; set; }
    public string? ValidationRules { get; set; }
    public string? VisibilityCondition { get; set; }
    public List<FormFieldOptionDto>? Options { get; set; }

    public static FormFieldDto FromSectionField(
        SectionField sf,
        ServiceVariant? activeVariant = null,
        Guid? formId = null,
        bool stripEmbeddedConditions = false)
    {
        var label = sf.Field?.Label ?? string.Empty;
        var type = sf.Field?.FieldType ?? string.Empty;
        var isRequired = sf.IsRequired;
        var validationRules = sf.Field?.ValidationRules;

        if (!string.IsNullOrWhiteSpace(validationRules) &&
            validationRules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(validationRules.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                    doc.RootElement.TryGetProperty("variantOverrides", out var overridesEl) &&
                    overridesEl.ValueKind == JsonValueKind.Object)
                {
                    JsonElement? matchedOv = null;
                    bool isBaseDraftProjection = activeVariant == null && formId.HasValue && formId.Value != Guid.Empty;
                    string formScopedSuffix = formId.HasValue && formId.Value != Guid.Empty
                        ? $"::form::{formId.Value}"
                        : string.Empty;

                    if (isBaseDraftProjection)
                    {
                        var baseDraftKey = $"__base__::form::{formId!.Value}";
                        foreach (var prop in overridesEl.EnumerateObject())
                        {
                            if (string.Equals(prop.Name.Trim(), baseDraftKey, StringComparison.OrdinalIgnoreCase) &&
                                prop.Value.ValueKind == JsonValueKind.Object)
                            {
                                matchedOv = prop.Value;
                                break;
                            }
                        }
                    }
                    else if (activeVariant != null)
                    {
                        // 1. Prefer version-specific override if loading a specific Draft variant version
                        if (!string.IsNullOrEmpty(formScopedSuffix))
                        {
                            foreach (var prop in overridesEl.EnumerateObject())
                            {
                                if (prop.Name.EndsWith(formScopedSuffix, StringComparison.OrdinalIgnoreCase) &&
                                    !prop.Name.StartsWith("__base__::", StringComparison.OrdinalIgnoreCase) &&
                                    prop.Value.ValueKind == JsonValueKind.Object)
                                {
                                    matchedOv = prop.Value;
                                    break;
                                }
                            }
                        }

                        // 2. Prefer exact ServiceVariant.Id (GUID) override so identically named variants across
                        //    sibling services (e.g. NTC 1-21 Certified True Copy: Certificates vs Permits vs Licenses)
                        //    never collide.
                        var variantIdStr = activeVariant.Id.ToString();
                        if (!matchedOv.HasValue)
                        {
                            foreach (var prop in overridesEl.EnumerateObject())
                            {
                                if (prop.Name.Contains("::form::", StringComparison.OrdinalIgnoreCase)) continue;
                                if (string.Equals(prop.Name.Trim(), variantIdStr, StringComparison.OrdinalIgnoreCase) &&
                                    prop.Value.ValueKind == JsonValueKind.Object)
                                {
                                    matchedOv = prop.Value;
                                    break;
                                }
                            }
                        }

                        // 3. Otherwise fall back to legacy display-name override matching
                        if (!matchedOv.HasValue)
                        {
                            foreach (var prop in overridesEl.EnumerateObject())
                            {
                                if (prop.Name.Contains("::form::", StringComparison.OrdinalIgnoreCase)) continue;
                                if (MatchesServiceVariant(prop.Name, activeVariant) && prop.Value.ValueKind == JsonValueKind.Object)
                                {
                                    matchedOv = prop.Value;
                                    break;
                                }
                            }
                        }
                    }

                    if (matchedOv.HasValue)
                    {
                        var ov = matchedOv.Value;
                        if (ov.TryGetProperty("label", out var lblEl) && lblEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(lblEl.GetString()))
                        {
                            label = lblEl.GetString()!;
                        }
                        if (ov.TryGetProperty("type", out var typeEl) && typeEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(typeEl.GetString()))
                        {
                            type = typeEl.GetString()!;
                        }
                        if (ov.TryGetProperty("required", out var reqEl) && (reqEl.ValueKind == JsonValueKind.True || reqEl.ValueKind == JsonValueKind.False))
                        {
                            isRequired = reqEl.GetBoolean();
                        }

                        var updatedNode = JsonNode.Parse(validationRules.Trim()) as JsonObject;
                        if (updatedNode != null)
                        {
                            if (ov.TryGetProperty("placeholder", out var phEl) && phEl.ValueKind == JsonValueKind.String)
                                updatedNode["placeholder"] = phEl.GetString();
                            if (ov.TryGetProperty("defaultValue", out var dvEl) && dvEl.ValueKind == JsonValueKind.String)
                                updatedNode["defaultValue"] = dvEl.GetString();
                            if (ov.TryGetProperty("helpText", out var htEl) && htEl.ValueKind == JsonValueKind.String)
                                updatedNode["helpText"] = htEl.GetString();
                            if (ov.TryGetProperty("options", out var optEl) && optEl.ValueKind == JsonValueKind.Array)
                                updatedNode["options"] = JsonNode.Parse(optEl.GetRawText());
                            if (ov.TryGetProperty("accessPolicy", out var apEl) && apEl.ValueKind == JsonValueKind.Object)
                                updatedNode["accessPolicy"] = JsonNode.Parse(apEl.GetRawText());
                            if (ov.TryGetProperty("repeaterColumns", out var rcEl) && rcEl.ValueKind == JsonValueKind.Array)
                                updatedNode["repeaterColumns"] = JsonNode.Parse(rcEl.GetRawText());
                            if (ov.TryGetProperty("addButtonLabel", out var ablEl) && ablEl.ValueKind == JsonValueKind.String)
                                updatedNode["addButtonLabel"] = ablEl.GetString();
                            if (ov.TryGetProperty("minRows", out var minR) && minR.ValueKind == JsonValueKind.Number)
                                updatedNode["minRows"] = minR.GetInt32();
                            if (ov.TryGetProperty("maxRows", out var maxR) && maxR.ValueKind == JsonValueKind.Number)
                                updatedNode["maxRows"] = maxR.GetInt32();
                            if (ov.TryGetProperty("allowCsvImport", out var aciEl) && (aciEl.ValueKind == JsonValueKind.True || aciEl.ValueKind == JsonValueKind.False))
                                updatedNode["allowCsvImport"] = aciEl.GetBoolean();
                            if (ov.TryGetProperty("allowDuplicateRows", out var adrEl) && (adrEl.ValueKind == JsonValueKind.True || adrEl.ValueKind == JsonValueKind.False))
                                updatedNode["allowDuplicateRows"] = adrEl.GetBoolean();
                            if (ov.TryGetProperty("feeCountTarget", out var fctEl) && fctEl.ValueKind == JsonValueKind.String)
                                updatedNode["feeCountTarget"] = fctEl.GetString();
                            if (ov.TryGetProperty("minLength", out var minL) && minL.ValueKind == JsonValueKind.Number)
                                updatedNode["minLength"] = minL.GetInt32();
                            if (ov.TryGetProperty("maxLength", out var maxL) && maxL.ValueKind == JsonValueKind.Number)
                                updatedNode["maxLength"] = maxL.GetInt32();
                            if (ov.TryGetProperty("min", out var minV) && minV.ValueKind == JsonValueKind.Number)
                                updatedNode["min"] = minV.GetDouble();
                            if (ov.TryGetProperty("max", out var maxV) && maxV.ValueKind == JsonValueKind.Number)
                                updatedNode["max"] = maxV.GetDouble();
                            if (ov.TryGetProperty("pattern", out var patEl) && patEl.ValueKind == JsonValueKind.String)
                                updatedNode["pattern"] = patEl.GetString();

                            if (activeVariant != null)
                            {
                                updatedNode.Remove("variantOverrides");
                                updatedNode.Remove("sectionVariantTitles");
                            }
                            else if (updatedNode["variantOverrides"] is JsonObject remainingOvs)
                            {
                                // Keep real variant overrides intact on Base Forms while stripping internal draft keys
                                var draftKeys = new List<string>();
                                foreach (var kvp in remainingOvs)
                                {
                                    if (kvp.Key.Contains("::form::", StringComparison.OrdinalIgnoreCase))
                                    {
                                        draftKeys.Add(kvp.Key);
                                    }
                                }
                                foreach (var dk in draftKeys) remainingOvs.Remove(dk);
                                if (remainingOvs.Count == 0) updatedNode.Remove("variantOverrides");
                            }

                            validationRules = updatedNode.ToJsonString();
                        }
                    }
                }
            }
            catch
            {
                // Ignore JSON parse errors
            }
        }

        // Preserve effective visibility condition (including legacy ValidationRules.condition / visibilityCondition
        // fallback when sf.VisibilityCondition is null) BEFORE stripping embedded copies from ValidationRules.
        var effectiveVisibilityCondition = ExtractEffectiveFieldCondition(sf);

        // When projecting for a specific Service Variant, strip stale embedded visibility conditions
        // from shared Field.ValidationRules so SectionField.VisibilityCondition and FormSection.VisibilityCondition
        // remain the unambiguous single source of truth on Client and Evaluator renderers.
        if ((activeVariant != null || stripEmbeddedConditions) && !string.IsNullOrWhiteSpace(validationRules) &&
            validationRules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                if (JsonNode.Parse(validationRules.Trim()) is JsonObject rulesNode)
                {
                    bool removedAny =
                        rulesNode.Remove("condition") |
                        rulesNode.Remove("visibilityCondition") |
                        rulesNode.Remove("sectionVisibilityCondition");
                    if (removedAny)
                    {
                        validationRules = rulesNode.ToJsonString();
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON
            }
        }

        return new FormFieldDto
        {
            FieldId = sf.FieldId,
            FieldKey = sf.Field?.FieldKey ?? string.Empty,
            Label = label,
            Type = type,
            IsRequired = isRequired,
            OrderIndex = sf.OrderIndex,
            ValidationRules = validationRules,
            VisibilityCondition = effectiveVisibilityCondition,
            Options = ExtractOptions(validationRules)
        };
    }

    public static string? ExtractEffectiveFieldCondition(SectionField sf)
    {
        if (!string.IsNullOrWhiteSpace(sf.VisibilityCondition))
        {
            return sf.VisibilityCondition;
        }

        var rules = sf.Field?.ValidationRules;
        if (!string.IsNullOrWhiteSpace(rules) && rules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(rules.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    foreach (var propName in new[] { "condition", "visibilityCondition" })
                    {
                        if (!doc.RootElement.TryGetProperty(propName, out var condEl)) continue;
                        if (condEl.ValueKind == JsonValueKind.Object)
                        {
                            var raw = condEl.GetRawText();
                            if (!string.IsNullOrWhiteSpace(raw) && raw != "{}") return raw;
                        }
                        if (condEl.ValueKind == JsonValueKind.String)
                        {
                            var str = condEl.GetString();
                            if (!string.IsNullOrWhiteSpace(str)) return str;
                        }
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON
            }
        }

        return null;
    }

    /// <summary>
    /// Computes the set of FieldIds whose content (Label, Type, IsRequired, or canonical ValidationRules)
    /// actually changed between a pre-save projected snapshot and the incoming sections payload.
    /// </summary>
    public static HashSet<Guid> ComputeChangedFieldIds(
        IReadOnlyDictionary<Guid, FormFieldDto> previousById,
        IEnumerable<FormSectionDto>? incomingSections)
    {
        var changed = new HashSet<Guid>();
        if (incomingSections == null) return changed;

        var metaKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "condition",
            "visibilityCondition",
            "sectionVisibilityCondition",
            "variantOverrides",
            "sectionVariantTitles",
            "sectionAccessPolicy",
            "sectionRepeatConfig",
            "formMetadata"
        };

        JsonObject ParseContentRules(string? raw)
        {
            var content = new JsonObject();
            if (string.IsNullOrWhiteSpace(raw) || !raw.Trim().StartsWith("{", StringComparison.Ordinal))
            {
                return content;
            }
            try
            {
                if (JsonNode.Parse(raw.Trim()) is JsonObject obj)
                {
                    foreach (var prop in obj)
                    {
                        if (metaKeys.Contains(prop.Key) || prop.Value == null) continue;
                        content[prop.Key] = prop.Value.DeepClone();
                    }
                }
            }
            catch { /* ignore */ }
            return content;
        }

        foreach (var sec in incomingSections)
        {
            if (sec?.Fields == null) continue;
            foreach (var dto in sec.Fields)
            {
                if (dto == null || dto.FieldId == Guid.Empty) continue;
                if (!previousById.TryGetValue(dto.FieldId, out var prev))
                {
                    changed.Add(dto.FieldId);
                    continue;
                }

                bool labelDiff = !string.Equals((dto.Label ?? string.Empty).Trim(), (prev.Label ?? string.Empty).Trim(), StringComparison.Ordinal);
                bool typeDiff = !string.Equals((dto.Type ?? string.Empty).Trim(), (prev.Type ?? string.Empty).Trim(), StringComparison.OrdinalIgnoreCase);
                bool reqDiff = dto.IsRequired != prev.IsRequired;

                if (labelDiff || typeDiff || reqDiff)
                {
                    changed.Add(dto.FieldId);
                    continue;
                }

                // If the caller omitted ValidationRules on a partial DTO update, MergeVariantFieldDtoDiffIntoValidationRules
                // leaves existing rules untouched — do not falsely treat null ValidationRules as a rule change.
                if (string.IsNullOrWhiteSpace(dto.ValidationRules))
                {
                    continue;
                }

                var prevContent = ParseContentRules(prev.ValidationRules);
                var nextContent = ParseContentRules(dto.ValidationRules);
                var allKeys = new HashSet<string>(StringComparer.Ordinal);
                foreach (var p in prevContent) allKeys.Add(p.Key);
                foreach (var p in nextContent) allKeys.Add(p.Key);

                foreach (var key in allKeys)
                {
                    var pRaw = prevContent[key]?.ToJsonString() ?? string.Empty;
                    var nRaw = nextContent[key]?.ToJsonString() ?? string.Empty;
                    if (!string.Equals(pRaw, nRaw, StringComparison.Ordinal))
                    {
                        changed.Add(dto.FieldId);
                        break;
                    }
                }
            }
        }

        return changed;
    }

    internal static bool IsConditionApplicableToVariant(string? visibilityCondition, ServiceVariant? variant)
    {
        if (variant == null || string.IsNullOrWhiteSpace(visibilityCondition)) return true;
        var trimmed = visibilityCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return true;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return true;

            var excluded = ReadStringList(root, "excludedVariants");
            if (excluded.Exists(tok => string.Equals(tok, "ALL", StringComparison.OrdinalIgnoreCase) || MatchesServiceVariant(tok, variant)))
            {
                return false;
            }

            var variants = ReadStringList(root, "variants");
            variants.AddRange(ReadStringList(root, "variantType"));
            var appTypes = ReadStringList(root, "applicationTypes");
            appTypes.AddRange(ReadStringList(root, "variantDescription"));

            if (variants.Count == 0 && appTypes.Count == 0) return true;
            if (variants.Count > 0 && variants.TrueForAll(v => string.Equals(v, "__NONE__", StringComparison.OrdinalIgnoreCase)))
            {
                return false;
            }

            bool matchesVar = variants.Count == 0 || variants.Exists(tok => MatchesServiceVariant(tok, variant));
            bool matchesApp = appTypes.Count == 0 || appTypes.Exists(tok => MatchesServiceVariant(tok, variant));

            return variants.Count > 0 && appTypes.Count > 0
                ? (matchesVar || matchesApp)
                : (variants.Count > 0 ? matchesVar : matchesApp);
        }
        catch
        {
            return true;
        }
    }

    private static List<string> ReadStringList(JsonElement obj, string propName)
    {
        var list = new List<string>();
        if (!obj.TryGetProperty(propName, out var el)) return list;
        if (el.ValueKind == JsonValueKind.String)
        {
            var s = el.GetString()?.Trim();
            if (!string.IsNullOrEmpty(s)) list.Add(s);
        }
        else if (el.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in el.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String)
                {
                    var s = item.GetString()?.Trim();
                    if (!string.IsNullOrEmpty(s)) list.Add(s);
                }
            }
        }
        return list;
    }

    public static bool MatchesServiceVariant(string ruleToken, ServiceVariant variant)
    {
        if (string.IsNullOrWhiteSpace(ruleToken)) return false;
        var trimmed = ruleToken.Trim();
        if (string.Equals(trimmed, "__NONE__", StringComparison.OrdinalIgnoreCase)) return false;
        if (string.Equals(trimmed, "ALL", StringComparison.OrdinalIgnoreCase)) return true;

        // Strict GUID matching: a GUID token ONLY matches the exact ServiceVariant.Id (never falls through)
        if (Guid.TryParse(trimmed, out var g))
        {
            return g == variant.Id;
        }

        static string Norm(string? s) => string.IsNullOrWhiteSpace(s)
            ? string.Empty
            : Regex.Replace(s.Trim().ToLowerInvariant(), "[^a-z0-9]", string.Empty);

        // If the rule carries a disambiguated service suffix ("Variant Name — SERVICE"), verify the service matches
        var effectiveToken = trimmed;
        var dashIdx = trimmed.IndexOf(" — ", StringComparison.Ordinal);
        if (dashIdx >= 0)
        {
            var basePart = trimmed.Substring(0, dashIdx).Trim();
            var serviceSuffix = trimmed.Substring(dashIdx + 3).Trim();
            var normSuffix = Norm(serviceSuffix);
            if (!string.IsNullOrEmpty(normSuffix) && variant.Service != null)
            {
                var normSvcName = Norm(variant.Service.Name);
                var normSvcCode = Norm(variant.Service.Code);
                bool svcMatches =
                    (!string.IsNullOrEmpty(normSvcName) && (normSvcName == normSuffix || normSvcName.Contains(normSuffix, StringComparison.Ordinal) || normSuffix.Contains(normSvcName, StringComparison.Ordinal))) ||
                    (!string.IsNullOrEmpty(normSvcCode) && normSvcCode == normSuffix);
                if (!svcMatches)
                {
                    return false;
                }
            }
            effectiveToken = basePart;
        }

        var typeLabel = variant.Type switch
        {
            ServiceVariantType.NA => string.Empty,
            ServiceVariantType.FirstTaker => "First Taker",
            ServiceVariantType.CivicActionGroup => "Civic Action Group",
            _ => variant.Type.ToString()
        };
        var rawType = variant.Type == ServiceVariantType.NA ? string.Empty : variant.Type.ToString();
        var desc = (variant.Description ?? string.Empty).Trim();
        var displayName = string.IsNullOrEmpty(desc)
            ? (string.IsNullOrEmpty(typeLabel) ? "Variant" : typeLabel)
            : (string.IsNullOrEmpty(typeLabel) ||
               desc.EndsWith($"({typeLabel})", StringComparison.OrdinalIgnoreCase) ||
               (!string.IsNullOrEmpty(rawType) && desc.EndsWith($"({rawType})", StringComparison.OrdinalIgnoreCase))
                ? desc
                : $"{desc} ({typeLabel})");

        var normRule = Norm(effectiveToken);
        if (string.IsNullOrEmpty(normRule)) return false;

        var normDisplay = Norm(displayName);
        var normRaw = Norm(!string.IsNullOrEmpty(desc) && variant.Type != ServiceVariantType.NA ? $"{desc} ({variant.Type})" : desc);
        var normDesc = Norm(desc);
        var normType = variant.Type == ServiceVariantType.NA ? string.Empty : Norm(variant.Type.ToString());

        if (normRule == normDisplay || normRule == normRaw) return true;
        if (!string.IsNullOrEmpty(normType) && normRule == normType) return true;
        if (!string.IsNullOrEmpty(normDesc) && normRule == normDesc && variant.Type == ServiceVariantType.NA) return true;

        if (effectiveToken.Contains('('))
        {
            var parenMatch = Regex.Match(effectiveToken, @"\(([^()]+)\)\s*$");
            var parenNorm = parenMatch.Success ? Norm(parenMatch.Groups[1].Value) : string.Empty;
            var baseNorm = Norm(Regex.Replace(effectiveToken, @"\([^()]*\)\s*$", string.Empty));

            // Strict exact base equality (never substring .Contains, which falsely matches
            // "MOBILE PHONES" <-> "NON-MOBILE PHONES", "Commercial" <-> "Non-Commercial",
            // and "Radio Station License" <-> "Radio Station License - Microwave").
            bool baseMatches = baseNorm.Length >= 3 && !string.IsNullOrEmpty(normDesc) && normDesc == baseNorm;
            bool typeMatches = (string.IsNullOrEmpty(normType) && (parenNorm == "na" || string.IsNullOrEmpty(parenNorm))) ||
                (!string.IsNullOrEmpty(normType) && parenNorm == normType);

            if (baseMatches && typeMatches) return true;
        }
        else if (normRule.Length >= 4 && !string.IsNullOrEmpty(normDesc) && normRule == normDesc)
        {
            return true;
        }

        return false;
    }

    public static List<FormFieldOptionDto>? ExtractOptions(string? validationRules)
    {
        if (string.IsNullOrWhiteSpace(validationRules)) return null;

        try
        {
            using var doc = JsonDocument.Parse(validationRules);
            JsonElement root = doc.RootElement;
            JsonElement optionsElement = default;

            if (root.ValueKind == JsonValueKind.Array)
            {
                optionsElement = root;
            }
            else if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("options", out var optProp) && optProp.ValueKind == JsonValueKind.Array)
            {
                optionsElement = optProp;
            }

            if (optionsElement.ValueKind == JsonValueKind.Array)
            {
                var options = new List<FormFieldOptionDto>();
                foreach (var item in optionsElement.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.String)
                    {
                        var str = item.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(str))
                        {
                            options.Add(new FormFieldOptionDto { Label = str, Value = str });
                        }
                    }
                    else if (item.ValueKind == JsonValueKind.Object)
                    {
                        string? id = item.TryGetProperty("id", out var idProp) && idProp.ValueKind == JsonValueKind.String ? idProp.GetString() : null;
                        string? label = item.TryGetProperty("label", out var lblProp) && lblProp.ValueKind == JsonValueKind.String ? lblProp.GetString() : null;
                        string? val = item.TryGetProperty("value", out var valProp) && valProp.ValueKind == JsonValueKind.String ? valProp.GetString() : null;

                        if (string.IsNullOrEmpty(label) && !string.IsNullOrEmpty(val)) label = val;
                        if (string.IsNullOrEmpty(val) && !string.IsNullOrEmpty(label)) val = label;
                        if (!string.IsNullOrEmpty(label) && !string.IsNullOrEmpty(val))
                        {
                            bool isDefaultLabel = System.Text.RegularExpressions.Regex.IsMatch(
                                label.Trim(),
                                @"^Option\s*\d+$",
                                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                            bool isDefaultVal = System.Text.RegularExpressions.Regex.IsMatch(
                                val.Trim(),
                                @"^option[_\s]*\d+$",
                                System.Text.RegularExpressions.RegexOptions.IgnoreCase);

                            if (isDefaultLabel && !isDefaultVal)
                            {
                                label = val;
                            }
                        }

                        if (!string.IsNullOrEmpty(label) || !string.IsNullOrEmpty(val))
                        {
                            options.Add(new FormFieldOptionDto
                            {
                                Id = id,
                                Label = label ?? string.Empty,
                                Value = val ?? string.Empty
                            });
                        }
                    }
                }
                return options.Count > 0 ? options : null;
            }
        }
        catch
        {
            // Ignore JSON parse errors
        }

        return null;
    }
}

