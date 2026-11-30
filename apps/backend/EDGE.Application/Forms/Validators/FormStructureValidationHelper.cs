using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Application.Forms.Validators;

/// <summary>
/// Shared validation logic for form section/field payloads (JSON integrity & circular dependency prevention).
/// </summary>
public static class FormStructureValidationHelper
{
    public static bool IsNullOrValidJson(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return true;
        var trimmed = raw.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal) && !trimmed.StartsWith("[", StringComparison.Ordinal))
        {
            // Allow legacy non-JSON condition strings (e.g. "variant:Renewal")
            return true;
        }
        try
        {
            using var _ = JsonDocument.Parse(trimmed);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static bool IsStrictJsonObjectOrNull(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return true;
        var trimmed = raw.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return false;
        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            return doc.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// Detects cycles in fieldDependencies (e.g., A depends on B and B depends on A).
    /// Returns true if no circular dependency exists; false if a cycle is detected.
    /// </summary>
    public static bool HasNoCircularFieldDependencies(List<FormSectionDto>? sections)
    {
        if (sections == null || sections.Count == 0) return true;

        var adjacency = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);

        foreach (var sec in sections)
        {
            if (sec?.Fields == null) continue;
            foreach (var field in sec.Fields)
            {
                if (field == null || field.FieldId == Guid.Empty) continue;
                var fieldIdStr = field.FieldId.ToString();
                var deps = ExtractDependencyFieldIds(field.VisibilityCondition);
                if (deps.Count > 0)
                {
                    if (!adjacency.TryGetValue(fieldIdStr, out var list))
                    {
                        list = new List<string>();
                        adjacency[fieldIdStr] = list;
                    }
                    list.AddRange(deps);
                }
            }
        }

        if (adjacency.Count == 0) return true;

        // 3-color DFS cycle detection (0 = unvisited, 1 = visiting, 2 = visited)
        var state = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        bool DfsHasCycle(string node)
        {
            state[node] = 1;
            if (adjacency.TryGetValue(node, out var neighbors))
            {
                foreach (var next in neighbors)
                {
                    if (string.Equals(next, node, StringComparison.OrdinalIgnoreCase))
                        return true;
                    state.TryGetValue(next, out var nextState);
                    if (nextState == 1) return true;
                    if (nextState == 0 && adjacency.ContainsKey(next) && DfsHasCycle(next))
                        return true;
                }
            }
            state[node] = 2;
            return false;
        }

        foreach (var node in adjacency.Keys)
        {
            state.TryGetValue(node, out var s);
            if (s == 0 && DfsHasCycle(node))
            {
                return false;
            }
        }

        return true;
    }

    private static List<string> ExtractDependencyFieldIds(string? conditionJson)
    {
        var result = new List<string>();
        if (string.IsNullOrWhiteSpace(conditionJson)) return result;
        var trimmed = conditionJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return result;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return result;

            CollectDepsFromObject(doc.RootElement, result);

            if (doc.RootElement.TryGetProperty("behaviorRules", out var rulesEl) &&
                rulesEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var rule in rulesEl.EnumerateArray())
                {
                    if (rule.ValueKind == JsonValueKind.Object)
                    {
                        CollectDepsFromObject(rule, result);
                    }
                }
            }
        }
        catch
        {
            // Ignore parse errors (validated separately)
        }

        return result;
    }

    private static void CollectDepsFromObject(JsonElement obj, List<string> target)
    {
        if (obj.TryGetProperty("fieldDependencies", out var depsEl) && depsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var dep in depsEl.EnumerateArray())
            {
                if (dep.ValueKind == JsonValueKind.Object &&
                    dep.TryGetProperty("fieldId", out var fidEl) &&
                    fidEl.ValueKind == JsonValueKind.String)
                {
                    var id = fidEl.GetString()?.Trim();
                    if (!string.IsNullOrEmpty(id)) target.Add(id);
                }
            }
        }
    }
}
