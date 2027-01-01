using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;

namespace EDGE.Application.Forms.Helpers;

/// <summary>
/// Shared helper for conditional branching visibility rules:
/// 1. Detects Master-Pool-only markers (<c>variants: ["__NONE__"]</c>) and runtime field dependencies.
/// 2. Auto-heals conditional branch sections/fields accidentally stamped with <c>__NONE__</c>
///    when they depend on an active/applicable parent field or reside inside an active branch section,
///    while keeping standalone Master-Pool-only items excluded from Service Variants.
/// 3. Strips static variant filters already evaluated server-side while preserving runtime rules
///    (<c>fieldDependencies</c>, <c>combinator</c>, <c>behaviorRules</c>, <c>applicantTypes</c>, <c>elements</c>).
/// </summary>
public static class BranchConditionHelper
{
    public static bool IsMasterPoolOnlyCondition(string? rawCondition)
    {
        if (string.IsNullOrWhiteSpace(rawCondition)) return false;
        var trimmed = rawCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return false;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;

            var variants = ReadStringList(root, "variants");
            if (variants.Count == 0) return false;
            if (!variants.TrueForAll(v => string.Equals(v, "__NONE__", StringComparison.OrdinalIgnoreCase)))
            {
                return false;
            }

            var variantTypes = ReadStringList(root, "variantType");
            var appTypes = ReadStringList(root, "applicationTypes");
            var variantDescriptions = ReadStringList(root, "variantDescription");
            return variantTypes.Count == 0 && appTypes.Count == 0 && variantDescriptions.Count == 0;
        }
        catch
        {
            return false;
        }
    }

    public static bool HasRuntimeFieldDependencies(string? rawCondition)
    {
        if (string.IsNullOrWhiteSpace(rawCondition)) return false;
        var trimmed = rawCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return false;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;

            if (HasNonEmptyDepProperty(root, "fieldDependencies") ||
                HasNonEmptyDepProperty(root, "dependsOn"))
            {
                return true;
            }

            if ((root.TryGetProperty("fieldKey", out var fk) && fk.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(fk.GetString())) ||
                (root.TryGetProperty("field", out var f) && f.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(f.GetString())))
            {
                return true;
            }

            return false;
        }
        catch
        {
            return false;
        }
    }

    public static HashSet<string> ExtractDependencyTargetTokens(string? rawCondition)
    {
        var tokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(rawCondition)) return tokens;

        var targets = FieldRuleReferenceHelper.ExtractDependencyTargets(rawCondition);
        foreach (var t in targets)
        {
            if (!string.IsNullOrWhiteSpace(t.Target))
            {
                tokens.Add(t.Target.Trim());
            }
        }

        // Also support top-level single-dependency shorthand (`fieldKey` / `field`)
        var trimmed = rawCondition.Trim();
        if (trimmed.StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (doc.RootElement.TryGetProperty("fieldKey", out var fk) && fk.ValueKind == JsonValueKind.String)
                    {
                        var val = fk.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(val)) tokens.Add(val);
                    }
                    if (doc.RootElement.TryGetProperty("field", out var f) && f.ValueKind == JsonValueKind.String)
                    {
                        var val = f.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(val)) tokens.Add(val);
                    }
                }
            }
            catch
            {
                // ignore malformed JSON
            }
        }

        return tokens;
    }

    public static string? StripMasterPoolMarker(string? rawCondition)
    {
        if (string.IsNullOrWhiteSpace(rawCondition)) return rawCondition;
        var trimmed = rawCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return rawCondition;

        try
        {
            if (JsonNode.Parse(trimmed) is not JsonObject obj) return rawCondition;
            if (!obj.TryGetPropertyValue("variants", out var variantsNode) || variantsNode == null)
            {
                return rawCondition;
            }

            bool mutated = false;
            if (variantsNode is JsonArray arr)
            {
                var remaining = new JsonArray();
                foreach (var item in arr)
                {
                    var s = item?.GetValue<string>()?.Trim();
                    if (string.Equals(s, "__NONE__", StringComparison.OrdinalIgnoreCase))
                    {
                        mutated = true;
                        continue;
                    }
                    if (!string.IsNullOrEmpty(s))
                    {
                        remaining.Add(s);
                    }
                }

                if (!mutated) return rawCondition;

                if (remaining.Count > 0)
                {
                    obj["variants"] = remaining;
                }
                else
                {
                    obj.Remove("variants");
                }
            }
            else if (variantsNode is JsonValue val &&
                     val.TryGetValue<string>(out var singleStr) &&
                     string.Equals(singleStr?.Trim(), "__NONE__", StringComparison.OrdinalIgnoreCase))
            {
                obj.Remove("variants");
                mutated = true;
            }

            if (!mutated) return rawCondition;
            return obj.Count > 0 ? obj.ToJsonString() : null;
        }
        catch
        {
            return rawCondition;
        }
    }

    public static string? StripMasterPoolMarkerInMetadataJson(string? metadataJson)
    {
        if (string.IsNullOrWhiteSpace(metadataJson)) return metadataJson;
        var trimmed = metadataJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return metadataJson;

        try
        {
            if (JsonNode.Parse(trimmed) is not JsonObject obj) return metadataJson;
            bool changed = false;

            foreach (var prop in new[] { "visibilityCondition", "sectionVisibilityCondition" })
            {
                if (!obj.TryGetPropertyValue(prop, out var node) || node == null) continue;
                if (node is JsonValue v && v.TryGetValue<string>(out var s))
                {
                    var stripped = StripMasterPoolMarker(s);
                    if (!string.Equals(stripped, s, StringComparison.Ordinal))
                    {
                        if (string.IsNullOrWhiteSpace(stripped)) obj.Remove(prop);
                        else obj[prop] = stripped;
                        changed = true;
                    }
                }
                else if (node is JsonObject innerObj)
                {
                    var raw = innerObj.ToJsonString();
                    var stripped = StripMasterPoolMarker(raw);
                    if (!string.Equals(stripped, raw, StringComparison.Ordinal))
                    {
                        if (string.IsNullOrWhiteSpace(stripped)) obj.Remove(prop);
                        else obj[prop] = stripped;
                        changed = true;
                    }
                }
            }

            if (!changed) return metadataJson;
            return obj.Count > 0 ? obj.ToJsonString() : null;
        }
        catch
        {
            return metadataJson;
        }
    }

    public static string? StripMasterPoolMarkerInValidationRules(string? validationRules)
    {
        if (string.IsNullOrWhiteSpace(validationRules)) return validationRules;
        var trimmed = validationRules.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return validationRules;

        try
        {
            if (JsonNode.Parse(trimmed) is not JsonObject obj) return validationRules;
            bool changed = false;

            foreach (var prop in new[] { "condition", "visibilityCondition", "sectionVisibilityCondition" })
            {
                if (!obj.TryGetPropertyValue(prop, out var node) || node == null) continue;
                if (node is JsonObject innerObj)
                {
                    var raw = innerObj.ToJsonString();
                    var stripped = StripMasterPoolMarker(raw);
                    if (!string.Equals(stripped, raw, StringComparison.Ordinal))
                    {
                        if (string.IsNullOrWhiteSpace(stripped)) obj.Remove(prop);
                        else obj[prop] = JsonNode.Parse(stripped);
                        changed = true;
                    }
                }
                else if (node is JsonValue v && v.TryGetValue<string>(out var s))
                {
                    var stripped = StripMasterPoolMarker(s);
                    if (!string.Equals(stripped, s, StringComparison.Ordinal))
                    {
                        if (string.IsNullOrWhiteSpace(stripped)) obj.Remove(prop);
                        else obj[prop] = stripped;
                        changed = true;
                    }
                }
            }

            return changed ? obj.ToJsonString() : validationRules;
        }
        catch
        {
            return validationRules;
        }
    }

    /// <summary>
    /// Strips static variant filters (<c>variants</c>, <c>variantType</c>, <c>excludedVariants</c>,
    /// <c>applicationTypes</c>, <c>variantDescription</c>) that have already been resolved server-side
    /// for a specific Service Variant, while preserving runtime rules (<c>fieldDependencies</c>,
    /// <c>combinator</c>, <c>behaviorRules</c>, <c>applicantTypes</c>, <c>elements</c>, <c>services</c>).
    /// </summary>
    public static string? PreserveRuntimeCondition(string? rawCondition)
    {
        if (string.IsNullOrWhiteSpace(rawCondition))
        {
            return null;
        }

        var trimmed = rawCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal))
        {
            // Non-JSON legacy shorthand (e.g. "variant:NEW;applicantType:individual"):
            // drop static variant clauses while preserving runtime applicantType clauses.
            var parts = trimmed.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(p => !p.StartsWith("variant:", StringComparison.OrdinalIgnoreCase))
                .ToList();
            return parts.Count > 0 ? string.Join(";", parts) : null;
        }

        try
        {
            if (JsonNode.Parse(trimmed) is not JsonObject obj) return null;

            bool hasRuntimeRule =
                obj.ContainsKey("fieldDependencies") ||
                obj.ContainsKey("dependsOn") ||
                obj.ContainsKey("field") ||
                obj.ContainsKey("fieldKey") ||
                obj.ContainsKey("behaviorRules") ||
                obj.ContainsKey("applicantTypes") ||
                obj.ContainsKey("applicantType") ||
                obj.ContainsKey("elements") ||
                obj.ContainsKey("services") ||
                obj.ContainsKey("serviceCodes");

            if (!hasRuntimeRule) return null;

            obj.Remove("variants");
            obj.Remove("variantType");
            obj.Remove("excludedVariants");
            obj.Remove("applicationTypes");
            obj.Remove("variantDescription");

            return obj.Count > 0 ? obj.ToJsonString() : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// Computes which sections and fields in a Base Form are applicable to <paramref name="variant"/>,
    /// auto-healing already-saved conditional branch sections and child fields accidentally stamped with
    /// <c>variants: ["__NONE__"]</c> when their parent dropdown is applicable to <paramref name="variant"/>.
    /// Standalone Master-Pool-only items (no <c>fieldDependencies</c>, outside branch sections) stay excluded.
    /// </summary>
    public static (HashSet<Guid> ApplicableSectionIds, HashSet<Guid> ApplicableFieldIds) ResolveApplicableItemsForVariant(
        IEnumerable<FormSection> sections,
        ServiceVariant variant,
        Func<SectionField, string?> extractFieldCondition,
        Func<string?, ServiceVariant, bool> isConditionApplicable)
    {
        var sectionList = sections.Where(s => !s.IsDeleted).ToList();
        var applicableSections = new HashSet<Guid>();
        var applicableFieldIds = new HashSet<Guid>();
        var applicableParentTokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        static void RegisterFieldTokens(SectionField sf, HashSet<string> tokens)
        {
            if (sf.FieldId != Guid.Empty)
            {
                tokens.Add(sf.FieldId.ToString());
            }
            var fk = sf.Field?.FieldKey?.Trim();
            if (!string.IsNullOrEmpty(fk))
            {
                tokens.Add(fk);
            }
        }

        // Pass 0: Naturally applicable sections and fields
        foreach (var sec in sectionList)
        {
            var secVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
            if (!isConditionApplicable(secVis, variant)) continue;

            applicableSections.Add(sec.Id);
            foreach (var sf in sec.SectionFields ?? Enumerable.Empty<SectionField>())
            {
                var fieldVis = extractFieldCondition(sf);
                if (isConditionApplicable(fieldVis, variant))
                {
                    applicableFieldIds.Add(sf.FieldId);
                    RegisterFieldTokens(sf, applicableParentTokens);
                }
            }
        }

        // Fixed-point passes: auto-heal __NONE__ branch sections & child fields whose parent is applicable
        for (int pass = 0; pass < 6; pass++)
        {
            bool changed = false;

            foreach (var sec in sectionList)
            {
                var secVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
                bool secIsApplicable = applicableSections.Contains(sec.Id);

                if (!secIsApplicable &&
                    IsMasterPoolOnlyCondition(secVis) &&
                    HasRuntimeFieldDependencies(secVis))
                {
                    var depTargets = ExtractDependencyTargetTokens(secVis);
                    if (depTargets.Any(tok => applicableParentTokens.Contains(tok)))
                    {
                        applicableSections.Add(sec.Id);
                        secIsApplicable = true;
                        changed = true;
                    }
                }

                if (!secIsApplicable) continue;

                bool sectionIsBranchSection = HasRuntimeFieldDependencies(secVis);
                foreach (var sf in sec.SectionFields ?? Enumerable.Empty<SectionField>())
                {
                    if (applicableFieldIds.Contains(sf.FieldId)) continue;

                    var fieldVis = extractFieldCondition(sf);
                    if (isConditionApplicable(fieldVis, variant))
                    {
                        applicableFieldIds.Add(sf.FieldId);
                        RegisterFieldTokens(sf, applicableParentTokens);
                        changed = true;
                        continue;
                    }

                    if (!IsMasterPoolOnlyCondition(fieldVis)) continue;

                    bool hasDeps = HasRuntimeFieldDependencies(fieldVis);
                    bool healedByParentDep = hasDeps &&
                        ExtractDependencyTargetTokens(fieldVis).Any(tok => applicableParentTokens.Contains(tok));
                    bool healedByBranchSection = !hasDeps && sectionIsBranchSection;

                    if (healedByParentDep || healedByBranchSection)
                    {
                        applicableFieldIds.Add(sf.FieldId);
                        RegisterFieldTokens(sf, applicableParentTokens);
                        changed = true;
                    }
                }
            }

            if (!changed) break;
        }

        return (applicableSections, applicableFieldIds);
    }

    /// <summary>
    /// Heals incoming save payloads by stripping <c>"__NONE__"</c> from conditional branch sections
    /// and branch fields whose parent field is active (not Master-Pool-only), as well as child fields
    /// inside active conditional branch sections. Standalone Master-Pool-only items are left untouched.
    /// </summary>
    public static void HealIncomingBranchConditionsOnSave(
        IList<FormSectionDto>? incomingSections,
        IReadOnlyDictionary<Guid, string>? fieldIdToKeyMap = null)
    {
        if (incomingSections == null || incomingSections.Count == 0) return;

        var activeParentTokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var activeSectionIndices = new HashSet<int>();

        void RegisterDtoTokens(FormFieldDto f)
        {
            if (f.FieldId != Guid.Empty)
            {
                activeParentTokens.Add(f.FieldId.ToString());
            }
            if (!string.IsNullOrWhiteSpace(f.FieldKey))
            {
                activeParentTokens.Add(f.FieldKey.Trim());
            }
            if (fieldIdToKeyMap != null &&
                fieldIdToKeyMap.TryGetValue(f.FieldId, out var mappedKey) &&
                !string.IsNullOrWhiteSpace(mappedKey))
            {
                activeParentTokens.Add(mappedKey.Trim());
            }
        }

        static string? GetEffectiveSectionVis(FormSectionDto sec)
        {
            if (!string.IsNullOrWhiteSpace(sec.VisibilityCondition)) return sec.VisibilityCondition;
            if (!string.IsNullOrWhiteSpace(sec.MetadataJson) && sec.MetadataJson.Trim().StartsWith("{", StringComparison.Ordinal))
            {
                try
                {
                    using var doc = JsonDocument.Parse(sec.MetadataJson.Trim());
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        if (doc.RootElement.TryGetProperty("visibilityCondition", out var v))
                        {
                            return v.ValueKind == JsonValueKind.String ? v.GetString() : v.GetRawText();
                        }
                        if (doc.RootElement.TryGetProperty("sectionVisibilityCondition", out var sv))
                        {
                            return sv.ValueKind == JsonValueKind.String ? sv.GetString() : sv.GetRawText();
                        }
                    }
                }
                catch { /* ignore */ }
            }
            return null;
        }

        // Pass 0: Naturally active (non-__NONE__) sections & fields
        for (int i = 0; i < incomingSections.Count; i++)
        {
            var sec = incomingSections[i];
            if (sec == null) continue;
            var secVis = GetEffectiveSectionVis(sec);
            if (IsMasterPoolOnlyCondition(secVis)) continue;

            activeSectionIndices.Add(i);
            foreach (var f in sec.Fields ?? Enumerable.Empty<FormFieldDto>())
            {
                if (f == null || IsMasterPoolOnlyCondition(f.VisibilityCondition)) continue;
                RegisterDtoTokens(f);
            }
        }

        // Fixed-point passes: strip __NONE__ from linked branch sections & their child fields
        for (int pass = 0; pass < 6; pass++)
        {
            bool changed = false;

            for (int i = 0; i < incomingSections.Count; i++)
            {
                var sec = incomingSections[i];
                if (sec == null) continue;

                var secVis = GetEffectiveSectionVis(sec);
                bool secIsActive = activeSectionIndices.Contains(i);

                if (!secIsActive &&
                    IsMasterPoolOnlyCondition(secVis) &&
                    HasRuntimeFieldDependencies(secVis) &&
                    ExtractDependencyTargetTokens(secVis).Any(tok => activeParentTokens.Contains(tok)))
                {
                    sec.VisibilityCondition = StripMasterPoolMarker(sec.VisibilityCondition);
                    sec.MetadataJson = StripMasterPoolMarkerInMetadataJson(sec.MetadataJson);
                    activeSectionIndices.Add(i);
                    secIsActive = true;
                    secVis = GetEffectiveSectionVis(sec);
                    changed = true;
                }

                if (!secIsActive) continue;

                bool sectionIsBranchSection = HasRuntimeFieldDependencies(secVis);
                foreach (var f in sec.Fields ?? Enumerable.Empty<FormFieldDto>())
                {
                    if (f == null) continue;
                    if (!IsMasterPoolOnlyCondition(f.VisibilityCondition))
                    {
                        if (!activeParentTokens.Contains(f.FieldId.ToString()))
                        {
                            RegisterDtoTokens(f);
                            changed = true;
                        }
                        continue;
                    }

                    bool hasDeps = HasRuntimeFieldDependencies(f.VisibilityCondition);
                    bool healByDep = hasDeps &&
                        ExtractDependencyTargetTokens(f.VisibilityCondition).Any(tok => activeParentTokens.Contains(tok));
                    bool healByBranchSection = !hasDeps && sectionIsBranchSection;

                    if (healByDep || healByBranchSection)
                    {
                        f.VisibilityCondition = StripMasterPoolMarker(f.VisibilityCondition);
                        f.ValidationRules = StripMasterPoolMarkerInValidationRules(f.ValidationRules);
                        RegisterDtoTokens(f);
                        changed = true;
                    }
                }
            }

            if (!changed) break;
        }
    }

    private static bool HasNonEmptyDepProperty(JsonElement obj, string propName)
    {
        if (!obj.TryGetProperty(propName, out var el)) return false;
        if (el.ValueKind == JsonValueKind.Array)
        {
            return el.GetArrayLength() > 0;
        }
        return el.ValueKind == JsonValueKind.Object;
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
}
