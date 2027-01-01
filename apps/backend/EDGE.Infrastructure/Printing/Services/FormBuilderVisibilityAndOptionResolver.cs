using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Enforces Form Builder -> Application Preview -> Accountable Form data parity on the backend:
/// 1. Filters out FormFieldValues belonging to hidden conditional branches (section/field VisibilityCondition).
/// 2. Resolves stored Form Builder option codes (e.g. "fx_fixed") to human-readable labels ("FX - Fixed Station")
///    using Field.ValidationRules options definitions.
/// 3. Evaluates per-row conditional repeater column visibility and maps repeater column option codes to labels.
/// </summary>
public static class FormBuilderVisibilityAndOptionResolver
{
    public static List<FormFieldValue> FilterActiveFieldValues(
        List<FormFieldValue> fieldValues,
        Form? formSchema,
        ServiceVariant? activeVariant)
    {
        if (fieldValues.Count == 0 || formSchema?.Sections == null || formSchema.Sections.Count == 0)
        {
            return fieldValues;
        }

        // Build lookup of submitted field values by FieldKey, FieldId (and label fallback) for dependency checks
        var valuesByFieldId = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var valuesByLabel = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var fv in fieldValues)
        {
            if (fv.Value == null) continue;
            var key = fv.FieldId.ToString();
            if (!valuesByFieldId.ContainsKey(key) || !string.IsNullOrWhiteSpace(fv.Value))
            {
                valuesByFieldId[key] = fv.Value;
            }
            var fKey = (fv.Field?.FieldKey ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(fKey) && (!valuesByFieldId.ContainsKey(fKey) || !string.IsNullOrWhiteSpace(fv.Value)))
            {
                valuesByFieldId[fKey] = fv.Value;
            }
            var lbl = (fv.CustomLabel ?? fv.Field?.Label ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(lbl) && (!valuesByLabel.ContainsKey(lbl) || !string.IsNullOrWhiteSpace(fv.Value)))
            {
                valuesByLabel[lbl] = fv.Value;
            }
        }

        var visibleFieldIds = new HashSet<Guid>();
        var schemaFieldIds = new HashSet<Guid>();

        foreach (var section in formSchema.Sections)
        {
            if (section == null) continue;
            var sectionFields = section.SectionFields ?? Enumerable.Empty<SectionField>();

            string? sectionCondJson = ExtractSectionVisibilityCondition(section);
            bool sectionVisible = IsConditionVisible(sectionCondJson, activeVariant, valuesByFieldId, valuesByLabel);

            foreach (var sf in sectionFields)
            {
                if (sf == null) continue;
                schemaFieldIds.Add(sf.FieldId);
                if (!sectionVisible) continue;

                string? fieldCondJson = !string.IsNullOrWhiteSpace(sf.VisibilityCondition)
                    ? sf.VisibilityCondition
                    : ExtractNestedJsonProperty(sf.Field?.ValidationRules, "visibilityCondition");

                if (IsConditionVisible(fieldCondJson, activeVariant, valuesByFieldId, valuesByLabel))
                {
                    visibleFieldIds.Add(sf.FieldId);
                }
            }
        }

        // Keep any field that is visible in the schema, OR not referenced in the schema at all (legacy/custom values)
        return fieldValues
            .Where(fv => !schemaFieldIds.Contains(fv.FieldId) || visibleFieldIds.Contains(fv.FieldId))
            .ToList();
    }

    /// <summary>
    /// Maps a stored Form Builder option value (or comma-separated values) to its configured
    /// human-readable label using <c>Field.ValidationRules</c> JSON <c>options</c>.
    /// </summary>
    public static string? ResolveOptionLabel(string? rawValue, string? validationRulesJson)
    {
        if (string.IsNullOrWhiteSpace(rawValue)) return rawValue;
        if (string.IsNullOrWhiteSpace(validationRulesJson)) return rawValue;

        var optionMap = ParseOptionsMap(validationRulesJson);
        if (optionMap.Count == 0) return rawValue;

        return MapValueUsingOptionMap(rawValue, optionMap);
    }

    /// <summary>
    /// Builds a normalized columnKey -> (optionsMap, visibilityCondition) map from a repeater field's ValidationRules.
    /// </summary>
    public static Dictionary<string, RepeaterColumnRuleInfo> ParseRepeaterColumnRules(string? validationRulesJson)
    {
        var result = new Dictionary<string, RepeaterColumnRuleInfo>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(validationRulesJson)) return result;

        try
        {
            using var doc = JsonDocument.Parse(validationRulesJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return result;

            JsonElement colsEl = default;
            if (!doc.RootElement.TryGetProperty("repeaterColumns", out colsEl) &&
                !doc.RootElement.TryGetProperty("columns", out colsEl))
            {
                return result;
            }
            if (colsEl.ValueKind != JsonValueKind.Array) return result;

            foreach (var col in colsEl.EnumerateArray())
            {
                if (col.ValueKind != JsonValueKind.Object) continue;
                var colKey = ReadString(col, "key") ?? ReadString(col, "id") ?? ReadString(col, "name");
                if (string.IsNullOrWhiteSpace(colKey)) continue;

                var optMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                if (col.TryGetProperty("options", out var optsEl) && optsEl.ValueKind == JsonValueKind.Array)
                {
                    IngestOptionsArray(optsEl, optMap);
                }

                string? visCond = null;
                if (col.TryGetProperty("visibilityCondition", out var visEl))
                {
                    visCond = visEl.ValueKind == JsonValueKind.String ? visEl.GetString() : visEl.GetRawText();
                }

                result[NormalizeKey(colKey)] = new RepeaterColumnRuleInfo(optMap, visCond);
            }
        }
        catch
        {
            // Ignore malformed validation rules
        }

        return result;
    }

    public static bool IsRepeaterColumnVisibleInRow(
        string? columnVisibilityConditionJson,
        JsonElement row)
    {
        if (string.IsNullOrWhiteSpace(columnVisibilityConditionJson)) return true;

        var rowValues = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (row.ValueKind == JsonValueKind.Object)
        {
            foreach (var p in row.EnumerateObject())
            {
                var v = p.Value.ValueKind == JsonValueKind.String ? p.Value.GetString() : p.Value.GetRawText();
                if (v != null)
                {
                    rowValues[p.Name] = v;
                    rowValues[NormalizeKey(p.Name)] = v;
                }
            }
        }

        return IsConditionVisible(columnVisibilityConditionJson, null, rowValues, rowValues);
    }

    public static string MapValueUsingOptionMap(string rawValue, Dictionary<string, string> optionMap)
    {
        if (optionMap.Count == 0 || string.IsNullOrWhiteSpace(rawValue)) return rawValue;
        var trimmed = rawValue.Trim();

        if (optionMap.TryGetValue(trimmed, out var directLabel))
        {
            return directLabel;
        }

        if (trimmed.Contains(',', StringComparison.Ordinal))
        {
            var parts = trimmed.Split(',', StringSplitOptions.RemoveEmptyEntries)
                .Select(p =>
                {
                    var token = p.Trim();
                    return optionMap.TryGetValue(token, out var lbl) ? lbl : token;
                })
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .ToList();
            if (parts.Count > 0) return string.Join(", ", parts);
        }

        return trimmed;
    }

    public sealed record RepeaterColumnRuleInfo(
        Dictionary<string, string> OptionMap,
        string? VisibilityConditionJson);

    private static string? ExtractSectionVisibilityCondition(FormSection section)
    {
        var fromMeta = ExtractNestedJsonProperty(section.MetadataJson, "visibilityCondition");
        if (!string.IsNullOrWhiteSpace(fromMeta)) return fromMeta;

        var firstField = section.SectionFields?.OrderBy(sf => sf.OrderIndex).FirstOrDefault()?.Field;
        return ExtractNestedJsonProperty(firstField?.ValidationRules, "sectionVisibilityCondition");
    }

    private static string? ExtractNestedJsonProperty(string? json, string propName)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return null;
            if (!doc.RootElement.TryGetProperty(propName, out var prop)) return null;
            if (prop.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
            return prop.ValueKind == JsonValueKind.String ? prop.GetString() : prop.GetRawText();
        }
        catch
        {
            return null;
        }
    }

    private static bool IsConditionVisible(
        string? conditionJson,
        ServiceVariant? activeVariant,
        Dictionary<string, string> valuesByFieldId,
        Dictionary<string, string> valuesByLabel)
    {
        if (string.IsNullOrWhiteSpace(conditionJson)) return true;
        var trimmed = conditionJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return true;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return true;

            // 1. Check variant applicability when activeVariant is known
            if (activeVariant != null)
            {
                var variantTokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if (activeVariant.Id != Guid.Empty) variantTokens.Add(activeVariant.Id.ToString());
                if (!string.IsNullOrWhiteSpace(activeVariant.Description)) variantTokens.Add(activeVariant.Description.Trim());
                variantTokens.Add(activeVariant.Type.ToString());

                if (root.TryGetProperty("applicableVariants", out var appVars) &&
                    appVars.ValueKind == JsonValueKind.Array &&
                    appVars.GetArrayLength() > 0)
                {
                    bool matchedAny = false;
                    foreach (var v in appVars.EnumerateArray())
                    {
                        var token = v.ValueKind == JsonValueKind.String ? v.GetString()?.Trim() : null;
                        if (!string.IsNullOrWhiteSpace(token) &&
                            variantTokens.Any(vt => vt.Equals(token, StringComparison.OrdinalIgnoreCase) ||
                                                    vt.Contains(token, StringComparison.OrdinalIgnoreCase)))
                        {
                            matchedAny = true;
                            break;
                        }
                    }
                    if (!matchedAny) return false;
                }

                if (root.TryGetProperty("excludedVariants", out var excVars) &&
                    excVars.ValueKind == JsonValueKind.Array &&
                    excVars.GetArrayLength() > 0)
                {
                    foreach (var v in excVars.EnumerateArray())
                    {
                        var token = v.ValueKind == JsonValueKind.String ? v.GetString()?.Trim() : null;
                        if (!string.IsNullOrWhiteSpace(token) &&
                            variantTokens.Any(vt => vt.Equals(token, StringComparison.OrdinalIgnoreCase)))
                        {
                            return false;
                        }
                    }
                }
            }

            // 2. Check fieldDependencies array
            if (root.TryGetProperty("fieldDependencies", out var deps) &&
                deps.ValueKind == JsonValueKind.Array &&
                deps.GetArrayLength() > 0)
            {
                var matchMode = ReadString(root, "matchMode") ?? ReadString(root, "logic") ?? "all";
                bool isAny = string.Equals(matchMode, "any", StringComparison.OrdinalIgnoreCase) ||
                             string.Equals(matchMode, "or", StringComparison.OrdinalIgnoreCase);

                bool anyPassed = false;
                bool allPassed = true;

                foreach (var dep in deps.EnumerateArray())
                {
                    if (dep.ValueKind != JsonValueKind.Object) continue;
                    bool depOk = EvaluateSingleDependency(dep, valuesByFieldId, valuesByLabel);
                    if (depOk) anyPassed = true;
                    else allPassed = false;
                }

                return isAny ? anyPassed : allPassed;
            }

            // 3. Direct single dependency object ({ fieldKey / fieldId / dependsOnFieldId, operator, value })
            if (root.TryGetProperty("fieldKey", out _) ||
                root.TryGetProperty("fieldId", out _) ||
                root.TryGetProperty("dependsOnFieldId", out _) ||
                root.TryGetProperty("columnKey", out _))
            {
                return EvaluateSingleDependency(root, valuesByFieldId, valuesByLabel);
            }

            return true;
        }
        catch
        {
            // Never hide data if condition JSON is malformed
            return true;
        }
    }

    private static bool EvaluateSingleDependency(
        JsonElement dep,
        Dictionary<string, string> valuesByFieldId,
        Dictionary<string, string> valuesByLabel)
    {
        var targetKey = ReadString(dep, "fieldKey")
            ?? ReadString(dep, "columnKey")
            ?? ReadString(dep, "fieldId")
            ?? ReadString(dep, "dependsOnFieldId");
        if (string.IsNullOrWhiteSpace(targetKey)) return true;

        string actualRaw = string.Empty;
        if (!valuesByFieldId.TryGetValue(targetKey, out actualRaw!))
        {
            if (!valuesByFieldId.TryGetValue(NormalizeKey(targetKey), out actualRaw!))
            {
                valuesByLabel.TryGetValue(targetKey, out actualRaw!);
            }
        }
        actualRaw ??= string.Empty;

        var actualTokens = ExpandActualTokens(actualRaw);
        var op = (ReadString(dep, "operator") ?? "equals").Trim().ToLowerInvariant();

        var expectedTokens = new List<string>();
        if (dep.TryGetProperty("values", out var valsEl) && valsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var v in valsEl.EnumerateArray())
            {
                var s = v.ValueKind == JsonValueKind.String ? v.GetString()?.Trim() : v.GetRawText().Trim('"');
                if (!string.IsNullOrWhiteSpace(s)) expectedTokens.Add(s);
            }
        }
        if (dep.TryGetProperty("value", out var valEl))
        {
            if (valEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var v in valEl.EnumerateArray())
                {
                    var s = v.ValueKind == JsonValueKind.String ? v.GetString()?.Trim() : v.GetRawText().Trim('"');
                    if (!string.IsNullOrWhiteSpace(s)) expectedTokens.Add(s);
                }
            }
            else if (valEl.ValueKind != JsonValueKind.Null && valEl.ValueKind != JsonValueKind.Undefined)
            {
                var s = valEl.ValueKind == JsonValueKind.String ? valEl.GetString()?.Trim() : valEl.GetRawText().Trim('"');
                if (!string.IsNullOrWhiteSpace(s)) expectedTokens.Add(s);
            }
        }

        return op switch
        {
            "not_empty" or "is_not_empty" or "filled" => actualTokens.Count > 0,
            "empty" or "is_empty" => actualTokens.Count == 0,
            "not_equals" or "not_in" or "neq" => expectedTokens.Count == 0 ||
                !actualTokens.Any(a => expectedTokens.Any(e => string.Equals(a, e, StringComparison.OrdinalIgnoreCase))),
            "contains" => expectedTokens.Count == 0 ||
                actualTokens.Any(a => expectedTokens.Any(e => a.Contains(e, StringComparison.OrdinalIgnoreCase))),
            _ => expectedTokens.Count == 0 ||
                actualTokens.Any(a => expectedTokens.Any(e => string.Equals(a, e, StringComparison.OrdinalIgnoreCase))),
        };
    }

    private static List<string> ExpandActualTokens(string raw)
    {
        var tokens = new List<string>();
        if (string.IsNullOrWhiteSpace(raw)) return tokens;
        var trimmed = raw.Trim();

        if (trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    foreach (var el in doc.RootElement.EnumerateArray())
                    {
                        if (el.ValueKind == JsonValueKind.String)
                        {
                            var s = el.GetString()?.Trim();
                            if (!string.IsNullOrWhiteSpace(s)) tokens.Add(s);
                        }
                        else if (el.ValueKind == JsonValueKind.Object)
                        {
                            var v = ReadString(el, "value") ?? ReadString(el, "label");
                            if (!string.IsNullOrWhiteSpace(v)) tokens.Add(v);
                        }
                    }
                    return tokens;
                }
            }
            catch { }
        }

        if (trimmed.Contains(',', StringComparison.Ordinal))
        {
            tokens.AddRange(trimmed.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(s => s.Trim()));
            tokens.Add(trimmed);
        }
        else
        {
            tokens.Add(trimmed);
        }

        return tokens;
    }

    private static Dictionary<string, string> ParseOptionsMap(string validationRulesJson)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var doc = JsonDocument.Parse(validationRulesJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return map;
            if (doc.RootElement.TryGetProperty("options", out var optsEl) && optsEl.ValueKind == JsonValueKind.Array)
            {
                IngestOptionsArray(optsEl, map);
            }
        }
        catch { }
        return map;
    }

    private static void IngestOptionsArray(JsonElement optsEl, Dictionary<string, string> map)
    {
        foreach (var item in optsEl.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object) continue;
            var label = ReadString(item, "label") ?? ReadString(item, "text") ?? ReadString(item, "name");
            var val = ReadString(item, "value") ?? ReadString(item, "id") ?? ReadString(item, "code");
            if (!string.IsNullOrWhiteSpace(val) && !string.IsNullOrWhiteSpace(label))
            {
                map[val] = label;
            }
        }
    }

    private static string? ReadString(JsonElement obj, string propName)
    {
        if (obj.ValueKind != JsonValueKind.Object) return null;
        if (!obj.TryGetProperty(propName, out var el)) return null;
        if (el.ValueKind == JsonValueKind.String)
        {
            var s = el.GetString()?.Trim();
            return string.IsNullOrWhiteSpace(s) ? null : s;
        }
        if (el.ValueKind == JsonValueKind.Number)
        {
            return el.GetRawText();
        }
        return null;
    }

    private static string NormalizeKey(string key)
    {
        var chars = key.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray();
        return new string(chars);
    }
}
