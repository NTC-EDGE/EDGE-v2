using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using EDGE.Application.Common.Helpers;
using EDGE.Domain.Entities;

namespace EDGE.Application.Applications.Common;

/// <summary>
/// Extracts a clean, human-readable Element / Station Class display string from
/// raw FormFieldValue payloads (plain text, GUIDs, JSON arrays, option/element objects,
/// __sectionInstances envelopes, or repeater rows) so raw Form Builder structures
/// never leak into API summary/detail DTOs.
/// </summary>
public static class ElementDisplayResolver
{
    private static readonly HashSet<string> PlaceholderValues = new(StringComparer.OrdinalIgnoreCase)
    {
        "n/a", "na", "none", "null", "undefined", "-", "--", "[]", "{}", "[{}]", "[object object]"
    };

    private static readonly HashSet<string> MetadataKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "id", "_id", "key", "uid", "rowid", "fieldid", "optionid", "storedfileid",
        "contenttype", "mimetype", "filesize", "filesizebytes", "servicevariantid",
        "elementid", "orderindex", "displayorder", "isrequired", "validationrules",
        "visibilitycondition", "accesspolicy", "type", "fieldtype", "options",
        "placeholder", "defaultvalue", "standardvalue", "sectionkey", "sectionid"
    };

    private static readonly HashSet<string> WrapperKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "label", "displaylabel", "displayname", "text", "title", "name", "value",
        "code", "description", "elementcode", "elementname", "selected", "checked",
        "disabled", "fee", "amount", "price", "sortorder", "order"
    };

    private static readonly string[] RepeaterElementKeys =
    [
        "element", "elements", "elementName", "elementCode", "examElement", "examElements",
        "stationClass", "classOfStation", "station_class", "class_of_station",
        "selectedElement", "selectedElements"
    ];

    public static string? FormatVariantElement(ServiceVariantElement? element)
    {
        if (element == null) return null;
        if (!string.IsNullOrWhiteSpace(element.Code) && !string.IsNullOrWhiteSpace(element.Description))
        {
            return element.Description.Contains(element.Code, StringComparison.OrdinalIgnoreCase)
                ? element.Description.Trim()
                : $"{element.Code.Trim()} — {element.Description.Trim()}";
        }
        if (!string.IsNullOrWhiteSpace(element.Description)) return element.Description.Trim();
        if (!string.IsNullOrWhiteSpace(element.Code)) return element.Code.Trim();
        return null;
    }

    public static string? Resolve(string? rawValue, IEnumerable<ServiceVariantElement>? variantElements = null)
    {
        if (string.IsNullOrWhiteSpace(rawValue)) return null;

        var elementLookup = variantElements?
            .Where(e => e != null && e.Id != Guid.Empty)
            .GroupBy(e => e.Id)
            .ToDictionary(g => g.Key, g => g.First());

        var collected = new List<string>();
        CollectFromRawString(rawValue, elementLookup, collected, depth: 0);
        return collected.Count > 0 ? string.Join(", ", collected) : null;
    }

    public static List<Guid> ExtractReferencedGuids(IEnumerable<string?> rawValues)
    {
        var guids = new HashSet<Guid>();
        foreach (var raw in rawValues)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            CollectGuids(raw.Trim(), guids, depth: 0);
        }
        return guids.ToList();
    }

    private static void CollectGuids(string value, HashSet<Guid> guids, int depth)
    {
        if (depth > 3 || string.IsNullOrWhiteSpace(value)) return;
        if (TabularFieldPayloadHelper.IsSpreadsheetEnvelope(value)) return;
        if (Guid.TryParse(value, out var directGuid))
        {
            guids.Add(directGuid);
            return;
        }

        if ((value.StartsWith('{') && value.EndsWith('}')) ||
            (value.StartsWith('[') && value.EndsWith(']')) ||
            (value.StartsWith('"') && value.EndsWith('"')))
        {
            try
            {
                using var doc = JsonDocument.Parse(value);
                CollectGuidsFromElement(doc.RootElement, guids, depth + 1);
                return;
            }
            catch
            {
                // fall through
            }
        }

        if (value.Contains(','))
        {
            foreach (var part in value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (Guid.TryParse(part, out var g)) guids.Add(g);
            }
        }
    }

    private static void CollectGuidsFromElement(JsonElement el, HashSet<Guid> guids, int depth)
    {
        if (depth > 3) return;
        switch (el.ValueKind)
        {
            case JsonValueKind.String:
                var s = el.GetString();
                if (!string.IsNullOrWhiteSpace(s)) CollectGuids(s.Trim(), guids, depth + 1);
                break;
            case JsonValueKind.Array:
                foreach (var item in el.EnumerateArray())
                {
                    CollectGuidsFromElement(item, guids, depth + 1);
                }
                break;
            case JsonValueKind.Object:
                foreach (var prop in el.EnumerateObject())
                {
                    if (prop.Name.Equals("id", StringComparison.OrdinalIgnoreCase) ||
                        prop.Name.Equals("elementId", StringComparison.OrdinalIgnoreCase) ||
                        prop.Name.Equals("value", StringComparison.OrdinalIgnoreCase) ||
                        prop.Name.Equals("__sectionInstances", StringComparison.OrdinalIgnoreCase))
                    {
                        CollectGuidsFromElement(prop.Value, guids, depth + 1);
                    }
                }
                break;
        }
    }

    private static void CollectFromRawString(
        string raw,
        Dictionary<Guid, ServiceVariantElement>? lookup,
        List<string> collected,
        int depth)
    {
        if (depth > 6 || string.IsNullOrWhiteSpace(raw)) return;
        if (TabularFieldPayloadHelper.IsSpreadsheetEnvelope(raw)) return;
        var trimmed = raw.Trim();
        if (PlaceholderValues.Contains(trimmed)) return;

        if (Guid.TryParse(trimmed, out var directGuid))
        {
            if (lookup != null && lookup.TryGetValue(directGuid, out var matched))
            {
                AddClean(FormatVariantElement(matched), collected);
            }
            return;
        }

        if ((trimmed.StartsWith('{') && trimmed.EndsWith('}')) ||
            (trimmed.StartsWith('[') && trimmed.EndsWith(']')) ||
            (trimmed.StartsWith('"') && trimmed.EndsWith('"')))
        {
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                CollectFromJsonElement(doc.RootElement, lookup, collected, depth + 1);
                return;
            }
            catch
            {
                // Not valid JSON; avoid returning raw bracketed JSON-like garbage
                if ((trimmed.StartsWith('{') && trimmed.EndsWith('}')) ||
                    (trimmed.StartsWith('[') && trimmed.EndsWith(']')))
                {
                    return;
                }
            }
        }

        if (trimmed.Contains(','))
        {
            var tokens = trimmed.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (tokens.Length > 1 && tokens.Any(t => Guid.TryParse(t, out _)))
            {
                foreach (var token in tokens)
                {
                    CollectFromRawString(token, lookup, collected, depth + 1);
                }
                return;
            }
        }

        AddClean(trimmed, collected);
    }

    private static void CollectFromJsonElement(
        JsonElement el,
        Dictionary<Guid, ServiceVariantElement>? lookup,
        List<string> collected,
        int depth)
    {
        if (depth > 6) return;

        switch (el.ValueKind)
        {
            case JsonValueKind.String:
                var s = el.GetString();
                if (!string.IsNullOrWhiteSpace(s))
                {
                    CollectFromRawString(s, lookup, collected, depth + 1);
                }
                break;

            case JsonValueKind.Number:
                AddClean(el.GetRawText(), collected);
                break;

            case JsonValueKind.Array:
                foreach (var item in el.EnumerateArray())
                {
                    CollectFromJsonElement(item, lookup, collected, depth + 1);
                }
                break;

            case JsonValueKind.Object:
                CollectFromJsonObject(el, lookup, collected, depth + 1);
                break;
        }
    }

    private static void CollectFromJsonObject(
        JsonElement obj,
        Dictionary<Guid, ServiceVariantElement>? lookup,
        List<string> collected,
        int depth)
    {
        // 1. Unwrap __sectionInstances
        foreach (var prop in obj.EnumerateObject())
        {
            if (prop.Name.Equals("__sectionInstances", StringComparison.OrdinalIgnoreCase))
            {
                CollectFromJsonElement(prop.Value, lookup, collected, depth + 1);
                return;
            }
        }

        var meaningfulProps = obj.EnumerateObject()
            .Where(p => !p.Name.StartsWith('_') && !MetadataKeys.Contains(p.Name))
            .Where(p => p.Value.ValueKind != JsonValueKind.Null && p.Value.ValueKind != JsonValueKind.Undefined)
            .ToList();

        if (meaningfulProps.Count == 0)
        {
            // Fallback: check if `id` / `elementId` references a known ServiceVariantElement
            var idText = TryGetCaseInsensitiveString(obj, "id", "elementId");
            if (!string.IsNullOrWhiteSpace(idText) && Guid.TryParse(idText, out var parsedId) &&
                lookup != null && lookup.TryGetValue(parsedId, out var matchedById))
            {
                AddClean(FormatVariantElement(matchedById), collected);
            }
            return;
        }

        bool allWrapperKeys = meaningfulProps.All(p => WrapperKeys.Contains(p.Name));
        if (allWrapperKeys)
        {
            var code = TryGetCaseInsensitiveString(obj, "elementCode", "code");
            var desc = TryGetCaseInsensitiveString(obj, "elementName", "description", "name");
            var label = TryGetCaseInsensitiveString(obj, "label", "displayLabel", "displayName", "text", "title");
            var val = TryGetCaseInsensitiveString(obj, "value");

            if (!string.IsNullOrWhiteSpace(code) && !string.IsNullOrWhiteSpace(desc))
            {
                var combined = desc.Contains(code, StringComparison.OrdinalIgnoreCase)
                    ? desc
                    : $"{code} — {desc}";
                AddClean(combined, collected);
                return;
            }
            if (!string.IsNullOrWhiteSpace(label) && !Guid.TryParse(label, out _))
            {
                AddClean(label, collected);
                return;
            }
            if (!string.IsNullOrWhiteSpace(desc) && !Guid.TryParse(desc, out _))
            {
                AddClean(desc, collected);
                return;
            }
            if (!string.IsNullOrWhiteSpace(code) && !Guid.TryParse(code, out _))
            {
                AddClean(code, collected);
                return;
            }
            if (!string.IsNullOrWhiteSpace(val))
            {
                CollectFromRawString(val, lookup, collected, depth + 1);
                return;
            }
            return;
        }

        // Multi-column repeater row -> ONLY extract targeted element / stationClass columns!
        var targeted = TryGetCaseInsensitiveString(obj, RepeaterElementKeys);
        if (!string.IsNullOrWhiteSpace(targeted))
        {
            CollectFromRawString(targeted, lookup, collected, depth + 1);
        }
    }

    private static string? TryGetCaseInsensitiveString(JsonElement obj, params string[] names)
    {
        foreach (var target in names)
        {
            foreach (var prop in obj.EnumerateObject())
            {
                if (!prop.Name.Equals(target, StringComparison.OrdinalIgnoreCase)) continue;
                if (prop.Value.ValueKind == JsonValueKind.String)
                {
                    var s = prop.Value.GetString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(s) && !PlaceholderValues.Contains(s))
                    {
                        return s;
                    }
                }
                else if (prop.Value.ValueKind == JsonValueKind.Number)
                {
                    return prop.Value.GetRawText();
                }
            }
        }
        return null;
    }

    private static void AddClean(string? candidate, List<string> collected)
    {
        if (string.IsNullOrWhiteSpace(candidate)) return;
        var trimmed = candidate.Trim();
        if (PlaceholderValues.Contains(trimmed) || Guid.TryParse(trimmed, out _)) return;
        if ((trimmed.StartsWith('{') && trimmed.EndsWith('}')) ||
            (trimmed.StartsWith('[') && trimmed.EndsWith(']')))
        {
            return;
        }

        if (!collected.Any(existing => existing.Equals(trimmed, StringComparison.OrdinalIgnoreCase)))
        {
            collected.Add(trimmed);
        }
    }
}
