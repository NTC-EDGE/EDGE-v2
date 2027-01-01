using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace EDGE.Application.Forms.Helpers;

/// <summary>
/// Normalizes, rewrites, and extracts cross-field references inside Form Builder JSON rules
/// (Field.ValidationRules, SectionField.VisibilityCondition, FormSection.MetadataJson).
/// Canonical target reference is "fieldKey"; legacy "fieldId" references are rewritten to "fieldKey" on save/seed.
/// </summary>
public static class FieldRuleReferenceHelper
{
    public sealed record DependencyTargetRef(string Target, bool IsFieldKey);

    public static List<DependencyTargetRef> ExtractDependencyTargets(string? rawJson)
    {
        var results = new List<DependencyTargetRef>();
        if (string.IsNullOrWhiteSpace(rawJson)) return results;

        var trimmed = rawJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return results;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return results;
            CollectTargetsFromElement(doc.RootElement, results, depth: 0);
        }
        catch
        {
            // Malformed JSON is validated separately
        }

        return results;
    }

    private static void CollectTargetsFromElement(JsonElement obj, List<DependencyTargetRef> results, int depth)
    {
        if (depth > 4 || obj.ValueKind != JsonValueKind.Object) return;

        TryAddSingleDepTarget(obj, results);
        CollectFromDepArrayProp(obj, "fieldDependencies", results);
        CollectFromDepArrayProp(obj, "dependsOn", results);
        CollectFromDepArrayProp(obj, "when", results);
        CollectFromDepArrayProp(obj, "conditions", results);

        if (obj.TryGetProperty("behaviorRules", out var behaviorRulesEl) &&
            behaviorRulesEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var rule in behaviorRulesEl.EnumerateArray())
            {
                if (rule.ValueKind == JsonValueKind.Object)
                {
                    CollectTargetsFromElement(rule, results, depth + 1);
                }
            }
        }

        foreach (var nestedProp in new[] { "condition", "visibilityCondition", "sectionVisibilityCondition" })
        {
            if (!obj.TryGetProperty(nestedProp, out var nestedEl)) continue;
            if (nestedEl.ValueKind == JsonValueKind.Object)
            {
                CollectTargetsFromElement(nestedEl, results, depth + 1);
            }
            else if (nestedEl.ValueKind == JsonValueKind.String)
            {
                var nestedStr = nestedEl.GetString();
                if (!string.IsNullOrWhiteSpace(nestedStr) && nestedStr.TrimStart().StartsWith("{", StringComparison.Ordinal))
                {
                    try
                    {
                        using var innerDoc = JsonDocument.Parse(nestedStr);
                        if (innerDoc.RootElement.ValueKind == JsonValueKind.Object)
                        {
                            CollectTargetsFromElement(innerDoc.RootElement, results, depth + 1);
                        }
                    }
                    catch
                    {
                        // Ignore unparseable nested string
                    }
                }
            }
        }
    }

    private static void CollectFromDepArrayProp(JsonElement obj, string propName, List<DependencyTargetRef> results)
    {
        if (!obj.TryGetProperty(propName, out var el)) return;

        if (el.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in el.EnumerateArray())
            {
                TryAddSingleDepTarget(item, results);
            }
        }
        else if (el.ValueKind == JsonValueKind.Object)
        {
            TryAddSingleDepTarget(el, results);
        }
    }

    private static void TryAddSingleDepTarget(JsonElement dep, List<DependencyTargetRef> results)
    {
        if (dep.ValueKind != JsonValueKind.Object) return;

        if (dep.TryGetProperty("fieldKey", out var fkEl) && fkEl.ValueKind == JsonValueKind.String)
        {
            var fk = fkEl.GetString()?.Trim();
            if (!string.IsNullOrEmpty(fk))
            {
                results.Add(new DependencyTargetRef(fk, IsFieldKey: true));
                return;
            }
        }

        if (dep.TryGetProperty("fieldId", out var fidEl) && fidEl.ValueKind == JsonValueKind.String)
        {
            var fid = fidEl.GetString()?.Trim();
            if (!string.IsNullOrEmpty(fid))
            {
                results.Add(new DependencyTargetRef(fid, IsFieldKey: false));
                return;
            }
        }

        if (dep.TryGetProperty("field", out var fEl) && fEl.ValueKind == JsonValueKind.String)
        {
            var f = fEl.GetString()?.Trim();
            if (!string.IsNullOrEmpty(f))
            {
                results.Add(new DependencyTargetRef(f, IsFieldKey: !Guid.TryParse(f, out _)));
            }
        }
    }

    /// <summary>
    /// Rewrites rule references inside VisibilityCondition, ValidationRules, or Section MetadataJson
    /// from legacy fieldId (UUID) to canonical fieldKey, and optionally cascades fieldKey renames.
    /// Returns the original string if unchanged or not a JSON object.
    /// </summary>
    public static string? RewriteRuleReferencesToFieldKeys(
        string? rawJson,
        IReadOnlyDictionary<Guid, string> fieldIdToKeyMap,
        IReadOnlyDictionary<string, string>? keyRenameMap = null)
    {
        if (string.IsNullOrWhiteSpace(rawJson)) return rawJson;
        var trimmed = rawJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return rawJson;

        try
        {
            var node = JsonNode.Parse(trimmed);
            if (node is not JsonObject rootObj) return rawJson;

            bool changed = RewriteJsonObject(rootObj, fieldIdToKeyMap, keyRenameMap, depth: 0);
            return changed ? rootObj.ToJsonString() : rawJson;
        }
        catch
        {
            return rawJson;
        }
    }

    private static bool RewriteJsonObject(
        JsonObject obj,
        IReadOnlyDictionary<Guid, string> fieldIdToKeyMap,
        IReadOnlyDictionary<string, string>? keyRenameMap,
        int depth)
    {
        if (depth > 4) return false;
        bool changed = RewriteSingleDependency(obj, fieldIdToKeyMap, keyRenameMap);

        foreach (var depProp in new[] { "fieldDependencies", "dependsOn", "when", "conditions" })
        {
            if (obj.TryGetPropertyValue(depProp, out var depNode))
            {
                if (depNode is JsonArray arr)
                {
                    foreach (var item in arr)
                    {
                        if (item is JsonObject depObj && RewriteSingleDependency(depObj, fieldIdToKeyMap, keyRenameMap))
                        {
                            changed = true;
                        }
                    }
                }
                else if (depNode is JsonObject singleDepObj && RewriteSingleDependency(singleDepObj, fieldIdToKeyMap, keyRenameMap))
                {
                    changed = true;
                }
            }
        }

        if (obj.TryGetPropertyValue("behaviorRules", out var rulesNode) && rulesNode is JsonArray rulesArr)
        {
            foreach (var item in rulesArr)
            {
                if (item is JsonObject ruleObj && RewriteJsonObject(ruleObj, fieldIdToKeyMap, keyRenameMap, depth + 1))
                {
                    changed = true;
                }
            }
        }

        foreach (var nestedProp in new[] { "condition", "visibilityCondition", "sectionVisibilityCondition" })
        {
            if (!obj.TryGetPropertyValue(nestedProp, out var nestedNode) || nestedNode == null) continue;

            if (nestedNode is JsonObject nestedObj)
            {
                if (RewriteJsonObject(nestedObj, fieldIdToKeyMap, keyRenameMap, depth + 1))
                {
                    changed = true;
                }
            }
            else if (nestedNode is JsonValue val && val.TryGetValue<string>(out var nestedStr) &&
                     !string.IsNullOrWhiteSpace(nestedStr) &&
                     nestedStr.TrimStart().StartsWith("{", StringComparison.Ordinal))
            {
                var rewrittenInner = RewriteRuleReferencesToFieldKeys(nestedStr, fieldIdToKeyMap, keyRenameMap);
                if (!string.Equals(rewrittenInner, nestedStr, StringComparison.Ordinal))
                {
                    obj[nestedProp] = rewrittenInner;
                    changed = true;
                }
            }
        }

        // Update repeaterColumns[].sourceFieldKey if present or derivable from sourceFieldId,
        // and recursively rewrite any nested condition/visibility rules inside repeater columns.
        if (obj.TryGetPropertyValue("repeaterColumns", out var colsNode) && colsNode is JsonArray colsArr)
        {
            foreach (var colItem in colsArr)
            {
                if (colItem is not JsonObject colObj) continue;

                if (RewriteJsonObject(colObj, fieldIdToKeyMap, keyRenameMap, depth + 1))
                {
                    changed = true;
                }

                string? existingSourceKey = null;
                if (colObj.TryGetPropertyValue("sourceFieldKey", out var sfkNode) &&
                    sfkNode is JsonValue sfkVal &&
                    sfkVal.TryGetValue<string>(out var sfkStr) &&
                    !string.IsNullOrWhiteSpace(sfkStr))
                {
                    existingSourceKey = sfkStr.Trim();
                }

                if (existingSourceKey != null &&
                    keyRenameMap != null &&
                    keyRenameMap.TryGetValue(existingSourceKey, out var renamedSourceKey) &&
                    !string.Equals(existingSourceKey, renamedSourceKey, StringComparison.Ordinal))
                {
                    colObj["sourceFieldKey"] = renamedSourceKey;
                    changed = true;
                }
                else if (existingSourceKey == null &&
                         colObj.TryGetPropertyValue("sourceFieldId", out var sfidNode) &&
                         sfidNode is JsonValue sfidVal &&
                         sfidVal.TryGetValue<string>(out var sfidStr) &&
                         Guid.TryParse(sfidStr, out var sfidGuid) &&
                         fieldIdToKeyMap.TryGetValue(sfidGuid, out var mappedSourceKey))
                {
                    colObj["sourceFieldKey"] = mappedSourceKey;
                    changed = true;
                }
            }
        }

        // Also recurse into variantOverrides so variant-overridden repeaterColumns / conditions stay synchronized
        if (obj.TryGetPropertyValue("variantOverrides", out var overridesNode) && overridesNode is JsonObject overridesObj)
        {
            foreach (var kvp in overridesObj)
            {
                if (kvp.Value is JsonObject ovObj && RewriteJsonObject(ovObj, fieldIdToKeyMap, keyRenameMap, depth + 1))
                {
                    changed = true;
                }
            }
        }

        return changed;
    }

    /// <summary>
    /// Rewrites fieldKey references inside ServiceVariantComputationRule.ConditionsJson
    /// (<c>predicates[]</c> where <c>source == "field"</c>) when a Form Builder FieldKey is renamed.
    /// </summary>
    public static string? RewriteComputationRuleConditionFieldKeys(
        string? conditionsJson,
        IReadOnlyDictionary<string, string>? keyRenameMap)
    {
        if (string.IsNullOrWhiteSpace(conditionsJson) || keyRenameMap == null || keyRenameMap.Count == 0)
        {
            return conditionsJson;
        }

        var trimmed = conditionsJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return conditionsJson;

        try
        {
            if (JsonNode.Parse(trimmed) is not JsonObject rootObj) return conditionsJson;
            if (rootObj["predicates"] is not JsonArray preds) return conditionsJson;

            bool changed = false;
            foreach (var item in preds)
            {
                if (item is not JsonObject pred) continue;
                var source = pred["source"]?.GetValue<string>()?.Trim().ToLowerInvariant() ?? "signal";
                if (source != "field") continue;

                if (pred["fieldKey"] is JsonValue fkVal &&
                    fkVal.TryGetValue<string>(out var fkStr) &&
                    !string.IsNullOrWhiteSpace(fkStr) &&
                    keyRenameMap.TryGetValue(fkStr.Trim(), out var renamedFk) &&
                    !string.Equals(fkStr.Trim(), renamedFk, StringComparison.Ordinal))
                {
                    pred["fieldKey"] = renamedFk;
                    changed = true;
                }

                if (pred["key"] is JsonValue keyVal &&
                    keyVal.TryGetValue<string>(out var keyStr) &&
                    !string.IsNullOrWhiteSpace(keyStr) &&
                    keyRenameMap.TryGetValue(keyStr.Trim(), out var renamedKey) &&
                    !string.Equals(keyStr.Trim(), renamedKey, StringComparison.Ordinal))
                {
                    pred["key"] = renamedKey;
                    changed = true;
                }
            }

            return changed ? rootObj.ToJsonString() : conditionsJson;
        }
        catch
        {
            return conditionsJson;
        }
    }

    /// <summary>
    /// Rewrites environment-specific ServiceVariant GUIDs inside VisibilityCondition, ValidationRules,
    /// and FormSection.MetadataJson (variants, excludedVariants, variantOverrides keys, sectionVariantTitles keys)
    /// into portable variant display names, and strips draft-only "::form::&lt;guid&gt;" override keys.
    /// </summary>
    public static string? RewriteVariantGuidReferencesToPortableNames(
        string? rawJson,
        IReadOnlyDictionary<Guid, string> variantIdToPortableNameMap)
    {
        if (string.IsNullOrWhiteSpace(rawJson)) return rawJson;
        var trimmed = rawJson.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return rawJson;

        try
        {
            var node = JsonNode.Parse(trimmed);
            if (node is not JsonObject rootObj) return rawJson;

            bool changed = RewriteVariantGuidsInObject(rootObj, variantIdToPortableNameMap, depth: 0);
            return changed ? rootObj.ToJsonString() : rawJson;
        }
        catch
        {
            return rawJson;
        }
    }

    private static bool RewriteVariantGuidsInObject(
        JsonObject obj,
        IReadOnlyDictionary<Guid, string> variantIdToPortableNameMap,
        int depth)
    {
        if (depth > 4) return false;
        bool changed = false;

        foreach (var arrayProp in new[] { "variants", "excludedVariants", "linkedVariants" })
        {
            if (obj.TryGetPropertyValue(arrayProp, out var arrNode) && arrNode is JsonArray arr)
            {
                for (int i = 0; i < arr.Count; i++)
                {
                    if (arr[i] is JsonValue val &&
                        val.TryGetValue<string>(out var token) &&
                        !string.IsNullOrWhiteSpace(token) &&
                        Guid.TryParse(token.Trim(), out var parsedId) &&
                        variantIdToPortableNameMap.TryGetValue(parsedId, out var portableName))
                    {
                        arr[i] = portableName;
                        changed = true;
                    }
                }
            }
        }

        foreach (var dictProp in new[] { "variantOverrides", "sectionVariantTitles" })
        {
            if (obj.TryGetPropertyValue(dictProp, out var dictNode) && dictNode is JsonObject dictObj)
            {
                var keysToProcess = new List<string>();
                foreach (var kvp in dictObj)
                {
                    keysToProcess.Add(kvp.Key);
                }

                bool dictChanged = false;
                var rebuilt = new JsonObject();
                foreach (var key in keysToProcess)
                {
                    // Drop draft-scoped "::form::<guid>" keys on export of active forms
                    if (key.Contains("::form::", StringComparison.OrdinalIgnoreCase))
                    {
                        dictChanged = true;
                        continue;
                    }

                    var targetKey = key;
                    if (Guid.TryParse(key.Trim(), out var parsedKeyId) &&
                        variantIdToPortableNameMap.TryGetValue(parsedKeyId, out var portableName))
                    {
                        targetKey = portableName;
                        dictChanged = true;
                    }

                    var valueClone = dictObj[key]?.DeepClone();
                    if (valueClone is JsonObject nestedOv && RewriteVariantGuidsInObject(nestedOv, variantIdToPortableNameMap, depth + 1))
                    {
                        dictChanged = true;
                    }

                    if (!rebuilt.ContainsKey(targetKey))
                    {
                        rebuilt[targetKey] = valueClone;
                    }
                    else
                    {
                        dictChanged = true;
                    }
                }

                if (dictChanged)
                {
                    if (rebuilt.Count > 0)
                    {
                        obj[dictProp] = rebuilt;
                    }
                    else
                    {
                        obj.Remove(dictProp);
                    }
                    changed = true;
                }
            }
        }

        if (obj.TryGetPropertyValue("behaviorRules", out var rulesNode) && rulesNode is JsonArray rulesArr)
        {
            foreach (var item in rulesArr)
            {
                if (item is JsonObject ruleObj && RewriteVariantGuidsInObject(ruleObj, variantIdToPortableNameMap, depth + 1))
                {
                    changed = true;
                }
            }
        }

        foreach (var nestedProp in new[] { "condition", "visibilityCondition", "sectionVisibilityCondition" })
        {
            if (!obj.TryGetPropertyValue(nestedProp, out var nestedNode) || nestedNode == null) continue;

            if (nestedNode is JsonObject nestedObj)
            {
                if (RewriteVariantGuidsInObject(nestedObj, variantIdToPortableNameMap, depth + 1))
                {
                    changed = true;
                }
            }
            else if (nestedNode is JsonValue val &&
                     val.TryGetValue<string>(out var nestedStr) &&
                     !string.IsNullOrWhiteSpace(nestedStr) &&
                     nestedStr.TrimStart().StartsWith("{", StringComparison.Ordinal))
            {
                var rewrittenInner = RewriteVariantGuidReferencesToPortableNames(nestedStr, variantIdToPortableNameMap);
                if (!string.Equals(rewrittenInner, nestedStr, StringComparison.Ordinal))
                {
                    obj[nestedProp] = rewrittenInner;
                    changed = true;
                }
            }
        }

        return changed;
    }

    private static bool RewriteSingleDependency(
        JsonObject depObj,
        IReadOnlyDictionary<Guid, string> fieldIdToKeyMap,
        IReadOnlyDictionary<string, string>? keyRenameMap)
    {
        bool changed = false;

        string? currentKey = null;
        if (depObj.TryGetPropertyValue("fieldKey", out var fkNode) &&
            fkNode is JsonValue fkVal &&
            fkVal.TryGetValue<string>(out var fkStr) &&
            !string.IsNullOrWhiteSpace(fkStr))
        {
            currentKey = fkStr.Trim();
        }

        string? currentId = null;
        if (depObj.TryGetPropertyValue("fieldId", out var fidNode) &&
            fidNode is JsonValue fidVal &&
            fidVal.TryGetValue<string>(out var fidStr) &&
            !string.IsNullOrWhiteSpace(fidStr))
        {
            currentId = fidStr.Trim();
        }

        string? currentFieldAlias = null;
        if (depObj.TryGetPropertyValue("field", out var fNode) &&
            fNode is JsonValue fVal &&
            fVal.TryGetValue<string>(out var fStr) &&
            !string.IsNullOrWhiteSpace(fStr))
        {
            currentFieldAlias = fStr.Trim();
        }

        string? resolvedKey = null;
        if (!string.IsNullOrEmpty(currentKey))
        {
            resolvedKey = (keyRenameMap != null && keyRenameMap.TryGetValue(currentKey, out var renamed))
                ? renamed
                : currentKey;
        }
        else if (!string.IsNullOrEmpty(currentId))
        {
            if (Guid.TryParse(currentId, out var parsedId) && fieldIdToKeyMap.TryGetValue(parsedId, out var mapped))
            {
                resolvedKey = mapped;
            }
            else if (keyRenameMap != null && keyRenameMap.TryGetValue(currentId, out var renamedFromId))
            {
                resolvedKey = renamedFromId;
            }
        }
        else if (!string.IsNullOrEmpty(currentFieldAlias))
        {
            if (Guid.TryParse(currentFieldAlias, out var parsedAliasId) && fieldIdToKeyMap.TryGetValue(parsedAliasId, out var mappedAlias))
            {
                resolvedKey = mappedAlias;
            }
            else if (keyRenameMap != null && keyRenameMap.TryGetValue(currentFieldAlias, out var renamedAlias))
            {
                resolvedKey = renamedAlias;
            }
        }

        if (!string.IsNullOrEmpty(resolvedKey))
        {
            if (!string.Equals(currentKey, resolvedKey, StringComparison.Ordinal))
            {
                depObj["fieldKey"] = resolvedKey;
                changed = true;
            }
            if (depObj.ContainsKey("fieldId"))
            {
                depObj.Remove("fieldId");
                changed = true;
            }
            if (currentFieldAlias != null && depObj.ContainsKey("field"))
            {
                depObj.Remove("field");
                changed = true;
            }
        }

        return changed;
    }
}
