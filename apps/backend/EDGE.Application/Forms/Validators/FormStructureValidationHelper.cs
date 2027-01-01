using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Domain.Helpers;

namespace EDGE.Application.Forms.Validators;

/// <summary>
/// Shared validation logic for form section/field payloads (JSON integrity, FieldKey validity/uniqueness,
/// and circular dependency prevention across VisibilityCondition, ValidationRules, and MetadataJson).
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
    /// Validates that any explicitly provided FieldKey matches lowercase snake_case ^[a-z][a-z0-9_]{0,99}$.
    /// Empty/omitted FieldKeys are auto-generated deterministically on save.
    /// </summary>
    public static bool IsNullOrValidFieldKey(string? fieldKey)
    {
        if (string.IsNullOrWhiteSpace(fieldKey)) return true;
        return FieldKeyHelper.IsValid(fieldKey);
    }

    /// <summary>
    /// Validates that no two distinct fields within the submitted form share the same FieldKey.
    /// </summary>
    public static bool HasUniqueFieldKeys(List<FormSectionDto>? sections)
    {
        return FindDuplicateFieldKeys(sections).Count == 0;
    }

    public static List<string> FindDuplicateFieldKeys(List<FormSectionDto>? sections)
    {
        var duplicates = new List<string>();
        if (sections == null || sections.Count == 0) return duplicates;

        var seenKeyToFieldId = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);

        foreach (var sec in sections)
        {
            if (sec?.Fields == null) continue;
            foreach (var field in sec.Fields)
            {
                if (field == null || string.IsNullOrWhiteSpace(field.FieldKey)) continue;
                var normalized = field.FieldKey.Trim().ToLowerInvariant();
                if (seenKeyToFieldId.TryGetValue(normalized, out var existingFieldId))
                {
                    // Same FieldId repeated inside payload is deduplicated; distinct fields sharing a key is a conflict
                    if (existingFieldId != field.FieldId || field.FieldId == Guid.Empty)
                    {
                        if (!duplicates.Contains(normalized, StringComparer.OrdinalIgnoreCase))
                        {
                            duplicates.Add(normalized);
                        }
                    }
                }
                else
                {
                    seenKeyToFieldId[normalized] = field.FieldId;
                }
            }
        }

        return duplicates;
    }

    /// <summary>
    /// Detects cycles in fieldDependencies (e.g., A depends on B and B depends on A) across
    /// SectionField.VisibilityCondition, Field.ValidationRules, and FormSection.MetadataJson.
    /// Resolves nodes canonically by FieldKey (with legacy FieldId fallback).
    /// Returns true if no circular dependency exists; false if a cycle is detected.
    /// </summary>
    public static bool HasNoCircularFieldDependencies(List<FormSectionDto>? sections)
    {
        if (sections == null || sections.Count == 0) return true;

        // Build canonical node lookup: both FieldId (string) and FieldKey resolve to the same canonical node id
        var aliasToCanonicalNode = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var sec in sections)
        {
            if (sec?.Fields == null) continue;
            foreach (var field in sec.Fields)
            {
                if (field == null) continue;
                var canonical = ResolveCanonicalNodeId(field);
                if (string.IsNullOrEmpty(canonical)) continue;

                aliasToCanonicalNode[canonical] = canonical;
                if (field.FieldId != Guid.Empty)
                {
                    aliasToCanonicalNode[field.FieldId.ToString()] = canonical;
                }
                if (!string.IsNullOrWhiteSpace(field.FieldKey))
                {
                    aliasToCanonicalNode[field.FieldKey.Trim()] = canonical;
                }
            }
        }

        var adjacency = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);

        foreach (var sec in sections)
        {
            if (sec?.Fields == null) continue;
            var sectionDeps = new List<FieldRuleReferenceHelper.DependencyTargetRef>();
            sectionDeps.AddRange(FieldRuleReferenceHelper.ExtractDependencyTargets(sec.VisibilityCondition));
            sectionDeps.AddRange(FieldRuleReferenceHelper.ExtractDependencyTargets(sec.MetadataJson));

            foreach (var field in sec.Fields)
            {
                if (field == null) continue;
                var node = ResolveCanonicalNodeId(field);
                if (string.IsNullOrEmpty(node)) continue;

                var fieldDeps = new List<FieldRuleReferenceHelper.DependencyTargetRef>();
                fieldDeps.AddRange(FieldRuleReferenceHelper.ExtractDependencyTargets(field.VisibilityCondition));
                fieldDeps.AddRange(FieldRuleReferenceHelper.ExtractDependencyTargets(field.ValidationRules));
                fieldDeps.AddRange(sectionDeps);

                if (fieldDeps.Count > 0)
                {
                    if (!adjacency.TryGetValue(node, out var list))
                    {
                        list = new List<string>();
                        adjacency[node] = list;
                    }
                    foreach (var dep in fieldDeps)
                    {
                        var mappedTarget = aliasToCanonicalNode.TryGetValue(dep.Target, out var resolved)
                            ? resolved
                            : dep.Target;
                        list.Add(mappedTarget);
                    }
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

    private static string ResolveCanonicalNodeId(FormFieldDto field)
    {
        if (!string.IsNullOrWhiteSpace(field.FieldKey))
        {
            return field.FieldKey.Trim().ToLowerInvariant();
        }
        return field.FieldId != Guid.Empty ? field.FieldId.ToString() : string.Empty;
    }
}
