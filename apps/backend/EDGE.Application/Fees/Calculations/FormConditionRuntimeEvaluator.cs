using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;

namespace EDGE.Application.Fees.Calculations;

/// <summary>
/// Evaluates Form Builder section-level and field-level visibility conditions
/// (variant scope + fieldDependencies AND/OR rules) against submitted FormFieldValues
/// so fee computation only consumes values from currently active/visible form branches.
/// </summary>
public static class FormConditionRuntimeEvaluator
{
    public static HashSet<Guid>? ResolveVisibleFieldIds(
        Form? form,
        ServiceVariant? activeVariant,
        IReadOnlyCollection<FormFieldValue> submittedFieldValues)
    {
        if (form?.Sections == null || form.Sections.Count == 0)
        {
            return null;
        }

        // Build lookup maps for submitted values by FieldId (string), deterministic FieldKey, and normalized Field label
        var valuesByFieldId = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var valuesByNormLabel = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var fv in submittedFieldValues)
        {
            if (fv == null) continue;
            var val = (fv.Value ?? string.Empty).Trim();
            var idKey = fv.FieldId.ToString();
            if (!valuesByFieldId.ContainsKey(idKey) || !string.IsNullOrWhiteSpace(val))
            {
                valuesByFieldId[idKey] = val;
            }

            if (!string.IsNullOrWhiteSpace(fv.Field?.FieldKey))
            {
                var fKey = fv.Field.FieldKey.Trim();
                if (!valuesByFieldId.ContainsKey(fKey) || !string.IsNullOrWhiteSpace(val))
                {
                    valuesByFieldId[fKey] = val;
                }
            }

            if (!string.IsNullOrWhiteSpace(fv.Field?.Label))
            {
                var norm = NormalizeKey(fv.Field.Label);
                if (!string.IsNullOrEmpty(norm) && (!valuesByNormLabel.ContainsKey(norm) || !string.IsNullOrWhiteSpace(val)))
                {
                    valuesByNormLabel[norm] = val;
                }
            }
        }

        var visibleFieldIds = new HashSet<Guid>();

        foreach (var section in form.Sections.Where(s => !s.IsDeleted))
        {
            var sectionVis = FormSectionDto.ExtractSectionVisibilityCondition(section);
            if (!EvaluateConditionJson(sectionVis, activeVariant, valuesByFieldId, valuesByNormLabel))
            {
                continue;
            }

            if (section.SectionFields == null) continue;

            foreach (var sf in section.SectionFields)
            {
                if (sf.FieldId == Guid.Empty) continue;
                if (EvaluateConditionJson(sf.VisibilityCondition, activeVariant, valuesByFieldId, valuesByNormLabel))
                {
                    visibleFieldIds.Add(sf.FieldId);
                }
            }
        }

        return visibleFieldIds;
    }

    public static bool EvaluateConditionJson(
        string? conditionJson,
        ServiceVariant? activeVariant,
        IReadOnlyDictionary<string, string> valuesByFieldId,
        IReadOnlyDictionary<string, string> valuesByNormLabel)
    {
        if (string.IsNullOrWhiteSpace(conditionJson))
        {
            return true;
        }

        var trimmed = conditionJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal))
        {
            return true;
        }

        if (!FormFieldDto.IsConditionApplicableToVariant(trimmed, activeVariant))
        {
            return false;
        }

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return true;
            }

            if (!root.TryGetProperty("fieldDependencies", out var depsEl) ||
                depsEl.ValueKind != JsonValueKind.Array ||
                depsEl.GetArrayLength() == 0)
            {
                return true;
            }

            var combinator = root.TryGetProperty("combinator", out var combEl) && combEl.ValueKind == JsonValueKind.String
                ? (combEl.GetString() ?? "AND").Trim().ToUpperInvariant()
                : "AND";

            var results = new List<bool>();
            foreach (var dep in depsEl.EnumerateArray())
            {
                if (dep.ValueKind != JsonValueKind.Object) continue;
                var targetFieldRef =
                    (dep.TryGetProperty("fieldKey", out var fkEl) && fkEl.ValueKind == JsonValueKind.String
                        ? fkEl.GetString()?.Trim()
                        : null) ??
                    (dep.TryGetProperty("fieldId", out var fEl) && fEl.ValueKind == JsonValueKind.String
                        ? fEl.GetString()?.Trim()
                        : null) ??
                    (dep.TryGetProperty("field", out var faEl) && faEl.ValueKind == JsonValueKind.String
                        ? faEl.GetString()?.Trim()
                        : null);
                if (string.IsNullOrWhiteSpace(targetFieldRef)) continue;

                var op = dep.TryGetProperty("operator", out var opEl) && opEl.ValueKind == JsonValueKind.String
                    ? (opEl.GetString() ?? "equals").Trim().ToLowerInvariant()
                    : "equals";
                var expected = dep.TryGetProperty("value", out var valEl)
                    ? (valEl.ValueKind == JsonValueKind.String ? valEl.GetString() : valEl.ToString())
                    : null;

                var actual = ResolveSubmittedValue(targetFieldRef, valuesByFieldId, valuesByNormLabel);
                results.Add(EvaluateOperator(actual, op, expected));
            }

            if (results.Count == 0)
            {
                return true;
            }

            return combinator == "OR" ? results.Any(r => r) : results.All(r => r);
        }
        catch
        {
            return true;
        }
    }

    private static string ResolveSubmittedValue(
        string targetFieldId,
        IReadOnlyDictionary<string, string> valuesByFieldId,
        IReadOnlyDictionary<string, string> valuesByNormLabel)
    {
        if (valuesByFieldId.TryGetValue(targetFieldId, out var direct))
        {
            return direct ?? string.Empty;
        }

        var norm = NormalizeKey(targetFieldId);
        if (!string.IsNullOrEmpty(norm) && valuesByNormLabel.TryGetValue(norm, out var byLabel))
        {
            return byLabel ?? string.Empty;
        }

        return string.Empty;
    }

    private static bool EvaluateOperator(string actual, string op, string? expected)
    {
        var act = (actual ?? string.Empty).Trim();
        var exp = (expected ?? string.Empty).Trim();

        return op switch
        {
            "is_empty" => string.IsNullOrWhiteSpace(act),
            "is_not_empty" => !string.IsNullOrWhiteSpace(act),
            "not_equals" => !string.Equals(act, exp, StringComparison.OrdinalIgnoreCase),
            "contains" => !string.IsNullOrWhiteSpace(exp) && act.Contains(exp, StringComparison.OrdinalIgnoreCase),
            _ => string.Equals(act, exp, StringComparison.OrdinalIgnoreCase)
        };
    }

    private static string NormalizeKey(string input)
    {
        return new string(input.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
    }
}
