using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;
using EDGE.Domain.Entities;

namespace EDGE.Application.Forms.Dtos;

public class FormSectionDto
{
    public string Key { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    /// <summary>
    /// Derived from the Service contract's requiredSections list.
    /// True when this section's key appears in contract.requiredSections with required=true.
    /// Justine's frontend uses this to mark sections mandatory before submission.
    /// </summary>
    public bool Required { get; set; }
    public int OrderIndex { get; set; }
    public string? VisibilityCondition { get; set; }
    public string? MetadataJson { get; set; }
    public List<FormFieldDto> Fields { get; set; } = new();

    public static string? BuildNormalizedMetadataJson(string? metadataJson, string? visibilityCondition)
    {
        JsonObject? obj = null;
        if (!string.IsNullOrWhiteSpace(metadataJson) && metadataJson.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                obj = JsonNode.Parse(metadataJson.Trim()) as JsonObject;
            }
            catch
            {
                obj = null;
            }
        }

        if (!string.IsNullOrWhiteSpace(visibilityCondition))
        {
            obj ??= new JsonObject();
            var trimmedVis = visibilityCondition.Trim();
            if (!obj.ContainsKey("visibilityCondition") && !obj.ContainsKey("sectionVisibilityCondition"))
            {
                obj["visibilityCondition"] = trimmedVis;
            }
        }

        return obj != null && obj.Count > 0 ? obj.ToJsonString() : null;
    }

    public static string? ExtractEffectiveMetadataJson(FormSection section)
    {
        if (!string.IsNullOrWhiteSpace(section.MetadataJson))
        {
            return section.MetadataJson;
        }

        // Legacy fallback: synthesize metadata from section's first field validationRules if present
        if (section.SectionFields == null) return null;
        JsonObject? legacyMeta = null;
        foreach (var sf in section.SectionFields)
        {
            var rules = sf.Field?.ValidationRules;
            if (string.IsNullOrWhiteSpace(rules) || !rules.Trim().StartsWith("{", StringComparison.Ordinal)) continue;
            try
            {
                using var doc = JsonDocument.Parse(rules.Trim());
                if (doc.RootElement.ValueKind != JsonValueKind.Object) continue;

                if (doc.RootElement.TryGetProperty("sectionVisibilityCondition", out var secVis) &&
                    secVis.ValueKind == JsonValueKind.String &&
                    !string.IsNullOrWhiteSpace(secVis.GetString()))
                {
                    legacyMeta ??= new JsonObject();
                    legacyMeta["visibilityCondition"] = secVis.GetString();
                }

                if (doc.RootElement.TryGetProperty("sectionAccessPolicy", out var secPolicy) &&
                    secPolicy.ValueKind == JsonValueKind.Object)
                {
                    legacyMeta ??= new JsonObject();
                    legacyMeta["accessPolicy"] = JsonNode.Parse(secPolicy.GetRawText());
                }

                if (doc.RootElement.TryGetProperty("sectionVariantTitles", out var secTitles) &&
                    secTitles.ValueKind == JsonValueKind.Object)
                {
                    legacyMeta ??= new JsonObject();
                    legacyMeta["sectionVariantTitles"] = JsonNode.Parse(secTitles.GetRawText());
                }

                if (doc.RootElement.TryGetProperty("sectionRepeatConfig", out var secRepeat) &&
                    secRepeat.ValueKind == JsonValueKind.Object)
                {
                    legacyMeta ??= new JsonObject();
                    legacyMeta["repeatConfig"] = JsonNode.Parse(secRepeat.GetRawText());
                }

                if (legacyMeta != null) break;
            }
            catch
            {
                // Ignore malformed JSON
            }
        }

        return legacyMeta != null && legacyMeta.Count > 0 ? legacyMeta.ToJsonString() : null;
    }

    public static string? ExtractSectionVisibilityCondition(FormSection section)
    {
        if (!string.IsNullOrWhiteSpace(section.MetadataJson) &&
            section.MetadataJson.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(section.MetadataJson.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (doc.RootElement.TryGetProperty("visibilityCondition", out var visEl))
                    {
                        if (visEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(visEl.GetString()))
                            return visEl.GetString();
                        if (visEl.ValueKind == JsonValueKind.Object)
                            return visEl.GetRawText();
                    }
                    if (doc.RootElement.TryGetProperty("sectionVisibilityCondition", out var legacyEl))
                    {
                        if (legacyEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(legacyEl.GetString()))
                            return legacyEl.GetString();
                        if (legacyEl.ValueKind == JsonValueKind.Object)
                            return legacyEl.GetRawText();
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON
            }
        }

        return ExtractSectionVisibilityCondition(section.SectionFields);
    }

    public static string? ExtractSectionVisibilityCondition(IEnumerable<SectionField>? sectionFields)
    {
        if (sectionFields == null) return null;
        foreach (var sf in sectionFields)
        {
            var rules = sf.Field?.ValidationRules;
            if (string.IsNullOrWhiteSpace(rules)) continue;
            var trimmed = rules.Trim();
            if (!trimmed.StartsWith("{", StringComparison.Ordinal)) continue;
            try
            {
                using var doc = JsonDocument.Parse(trimmed);
                if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                    doc.RootElement.TryGetProperty("sectionVisibilityCondition", out var secVis) &&
                    secVis.ValueKind == JsonValueKind.String)
                {
                    var val = secVis.GetString();
                    if (!string.IsNullOrWhiteSpace(val)) return val;
                }
            }
            catch
            {
                // Ignore malformed JSON
            }
        }
        return null;
    }

    public static string ResolveTitle(FormSection section, ServiceVariant? activeVariant = null)
    {
        if (activeVariant == null) return section.Title;

        // 1. Check dedicated FormSection.MetadataJson first
        if (!string.IsNullOrWhiteSpace(section.MetadataJson) &&
            section.MetadataJson.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            var fromMeta = TryResolveVariantTitleFromJson(section.MetadataJson, activeVariant);
            if (!string.IsNullOrWhiteSpace(fromMeta)) return fromMeta!;
        }

        // 2. Fallback to legacy SectionFields[0].ValidationRules
        if (section.SectionFields != null)
        {
            foreach (var sf in section.SectionFields)
            {
                var fromField = TryResolveVariantTitleFromJson(sf.Field?.ValidationRules, activeVariant);
                if (!string.IsNullOrWhiteSpace(fromField)) return fromField!;
            }
        }
        return section.Title;
    }

    private static string? TryResolveVariantTitleFromJson(string? json, ServiceVariant activeVariant)
    {
        if (string.IsNullOrWhiteSpace(json) || !json.Trim().StartsWith("{", StringComparison.Ordinal)) return null;
        try
        {
            using var doc = JsonDocument.Parse(json.Trim());
            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("sectionVariantTitles", out var titlesEl) &&
                titlesEl.ValueKind == JsonValueKind.Object)
            {
                var variantIdStr = activeVariant.Id.ToString();
                foreach (var prop in titlesEl.EnumerateObject())
                {
                    if (string.Equals(prop.Name.Trim(), variantIdStr, StringComparison.OrdinalIgnoreCase) &&
                        prop.Value.ValueKind == JsonValueKind.String &&
                        !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                    {
                        return prop.Value.GetString();
                    }
                }

                foreach (var prop in titlesEl.EnumerateObject())
                {
                    if (FormFieldDto.MatchesServiceVariant(prop.Name, activeVariant) &&
                        prop.Value.ValueKind == JsonValueKind.String &&
                        !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                    {
                        return prop.Value.GetString();
                    }
                }
            }
        }
        catch { /* ignore */ }
        return null;
    }
}
