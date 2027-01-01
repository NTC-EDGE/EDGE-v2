using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Domain.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Application.Services.Dtos;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class FormRepository : IFormRepository
{
    private readonly ApplicationDbContext _context;

    public FormRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    /// <summary>
    /// Fallback map linking grouped/composite services to their primary canonical form service.
    /// This guarantees that when a client files for any sub-service (e.g. SvcLicMarId for Ship Station),
    /// the system always resolves the fully seeded canonical form layout.
    /// </summary>
    private static readonly Dictionary<Guid, Guid> ServiceToCanonicalServiceMap = new()
    {
        // Permits sharing NTC 1-09 (Svc109Id = 50000000-0000-0000-0000-000000000009)
        [Guid.Parse("50000000-0000-0000-0000-000000000060")] = Guid.Parse("50000000-0000-0000-0000-000000000009"), // NTC_AERO_PERMITS -> NTC_1_09
        [Guid.Parse("50000000-0000-0000-0000-000000000061")] = Guid.Parse("50000000-0000-0000-0000-000000000009"), // NTC_MAR_PERMITS -> NTC_1_09
        [Guid.Parse("50000000-0000-0000-0000-000000000062")] = Guid.Parse("50000000-0000-0000-0000-000000000009"), // NTC_FLM_PERMITS -> NTC_1_09
        [Guid.Parse("50000000-0000-0000-0000-000000000063")] = Guid.Parse("50000000-0000-0000-0000-000000000009"), // NTC_PTE_PERMITS -> NTC_1_09
        // Legacy Permit IDs -> NTC_1_09
        [Guid.Parse("40000000-0000-0000-0000-000000000009")] = Guid.Parse("50000000-0000-0000-0000-000000000009"),
        [Guid.Parse("40000000-0000-0000-0000-000000000070")] = Guid.Parse("50000000-0000-0000-0000-000000000009"),
        [Guid.Parse("40000000-0000-0000-0000-000000000071")] = Guid.Parse("50000000-0000-0000-0000-000000000009"),
        [Guid.Parse("40000000-0000-0000-0000-000000000072")] = Guid.Parse("50000000-0000-0000-0000-000000000009"),
        [Guid.Parse("40000000-0000-0000-0000-000000000073")] = Guid.Parse("50000000-0000-0000-0000-000000000009"),

        // Licenses sharing NTC 1-11 (SvcLicFlmId = 50000000-0000-0000-0000-000000000073)
        [Guid.Parse("50000000-0000-0000-0000-000000000070")] = Guid.Parse("50000000-0000-0000-0000-000000000003"), // SvcLicAmaId -> NTC_1_03 (CertificatesCategory Svc103Id)
        [Guid.Parse("50000000-0000-0000-0000-000000000071")] = Guid.Parse("50000000-0000-0000-0000-000000000073"), // NTC_AERO_LICENSES -> NTC_1_11 (SvcLicFlmId)
        [Guid.Parse("50000000-0000-0000-0000-000000000074")] = Guid.Parse("50000000-0000-0000-0000-000000000073"), // NTC_OTHER_LICENSES -> NTC_1_11 (SvcLicFlmId)
        [Guid.Parse("50000000-0000-0000-0000-000000000011")] = Guid.Parse("50000000-0000-0000-0000-000000000073"), // Legacy Svc111Id -> SvcLicFlmId
        [Guid.Parse("50000000-0000-0000-0000-000000000014")] = Guid.Parse("50000000-0000-0000-0000-000000000073"),

        // Permits & Accreditations sharing NTC 1-18 (Svc118Id = 50000000-0000-0000-0000-000000000018)
        [Guid.Parse("50000000-0000-0000-0000-000000000064")] = Guid.Parse("50000000-0000-0000-0000-000000000018"), // NTC_EQUIP_PERMITS -> NTC_1_18
        [Guid.Parse("50000000-0000-0000-0000-000000000065")] = Guid.Parse("50000000-0000-0000-0000-000000000018"), // NTC_MP_PERMITS -> NTC_1_18
        [Guid.Parse("10000000-0000-0000-0000-000000000018")] = Guid.Parse("50000000-0000-0000-0000-000000000018"),
        [Guid.Parse("40000000-0000-0000-0000-000000000074")] = Guid.Parse("50000000-0000-0000-0000-000000000018"),
        [Guid.Parse("40000000-0000-0000-0000-000000000075")] = Guid.Parse("50000000-0000-0000-0000-000000000018"),

        // Copies sharing NTC 1-21 (Svc121Id = 50000000-0000-0000-0000-000000000021)
        [Guid.Parse("50000000-0000-0000-0000-000000000066")] = Guid.Parse("50000000-0000-0000-0000-000000000021"), // NTC_COPY_PERMITS -> NTC_1_21
        [Guid.Parse("50000000-0000-0000-0000-000000000076")] = Guid.Parse("50000000-0000-0000-0000-000000000021"), // NTC_COPY_LICENSES -> NTC_1_21
        [Guid.Parse("40000000-0000-0000-0000-000000000076")] = Guid.Parse("50000000-0000-0000-0000-000000000021"),
        [Guid.Parse("40000000-0000-0000-0000-000000000021")] = Guid.Parse("50000000-0000-0000-0000-000000000021"),

        // Amateur Licenses sharing NTC 1-03 (Svc103Id = 50000000-0000-0000-0000-000000000003)
        [Guid.Parse("20000000-0000-0000-0000-000000000003")] = Guid.Parse("50000000-0000-0000-0000-000000000003"),
        [Guid.Parse("50000000-0000-0000-0000-000000000012")] = Guid.Parse("50000000-0000-0000-0000-000000000003"),

        // TVRO CATV sharing NTC 1-22 (Svc122Id = 50000000-0000-0000-0000-000000000022)
        [Guid.Parse("50000000-0000-0000-0000-000000000075")] = Guid.Parse("50000000-0000-0000-0000-000000000022"), // NTC_TVRO_CATV_LICENSES -> NTC_1_22
        [Guid.Parse("50000000-0000-0000-0000-000000000016")] = Guid.Parse("50000000-0000-0000-0000-000000000022"),

        // Maritime License (SvcLicMarId = 50000000-0000-0000-0000-000000000072 - NTC 1-04)
        [Guid.Parse("50000000-0000-0000-0000-000000000013")] = Guid.Parse("50000000-0000-0000-0000-000000000072"),
    };

    public Guid ResolveCanonicalServiceId(Guid serviceId)
    {
        if (serviceId == Guid.Empty) return Guid.Empty;
        return ServiceToCanonicalServiceMap.TryGetValue(serviceId, out var canonicalId)
            ? canonicalId
            : serviceId;
    }

    public IReadOnlyCollection<Guid> GetCanonicalServiceGroupIds(Guid serviceId)
    {
        var set = new HashSet<Guid>();
        if (serviceId == Guid.Empty) return set;

        var canonicalId = ResolveCanonicalServiceId(serviceId);
        set.Add(serviceId);
        set.Add(canonicalId);

        foreach (var kvp in ServiceToCanonicalServiceMap)
        {
            if (kvp.Value == canonicalId || kvp.Key == canonicalId)
            {
                set.Add(kvp.Key);
                set.Add(kvp.Value);
            }
        }

        return set;
    }

    public static string FormatVariantTypeLabel(ServiceVariantType type) => type switch
    {
        ServiceVariantType.NA => string.Empty,
        ServiceVariantType.FirstTaker => "First Taker",
        ServiceVariantType.CivicActionGroup => "Civic Action Group",
        _ => type.ToString()
    };

    public static string FormatVariantDisplayName(ServiceVariant variant)
    {
        var desc = (variant.Description ?? string.Empty).Trim();
        var typeLabel = FormatVariantTypeLabel(variant.Type);
        var rawType = variant.Type == ServiceVariantType.NA ? string.Empty : variant.Type.ToString();

        if (string.IsNullOrEmpty(desc))
        {
            return !string.IsNullOrEmpty(typeLabel) ? typeLabel : "Variant";
        }

        if (string.IsNullOrEmpty(typeLabel))
        {
            return desc;
        }

        if (desc.EndsWith($"({typeLabel})", StringComparison.OrdinalIgnoreCase) ||
            (!string.IsNullOrEmpty(rawType) && desc.EndsWith($"({rawType})", StringComparison.OrdinalIgnoreCase)))
        {
            return desc;
        }

        return $"{desc} ({typeLabel})";
    }

    private static string NormalizeAlphaNum(string? input)
    {
        if (string.IsNullOrWhiteSpace(input)) return string.Empty;
        return Regex.Replace(input.Trim().ToLowerInvariant(), "[^a-z0-9]", string.Empty);
    }

    public static bool VariantRuleMatchesVariant(string ruleToken, ServiceVariant variant)
    {
        if (string.IsNullOrWhiteSpace(ruleToken)) return false;
        var trimmed = ruleToken.Trim();
        if (string.Equals(trimmed, "__NONE__", StringComparison.OrdinalIgnoreCase)) return false;
        if (string.Equals(trimmed, "ALL", StringComparison.OrdinalIgnoreCase)) return true;

        // Strict GUID matching: a GUID token ONLY matches the exact ServiceVariant.Id (never falls through)
        if (Guid.TryParse(trimmed, out var parsedGuid))
        {
            return parsedGuid == variant.Id;
        }

        // If the rule carries a disambiguated service suffix ("Variant Name — SERVICE"), verify the service matches
        var effectiveToken = trimmed;
        var dashIdx = trimmed.IndexOf(" — ", StringComparison.Ordinal);
        if (dashIdx >= 0)
        {
            var basePart = trimmed.Substring(0, dashIdx).Trim();
            var serviceSuffix = trimmed.Substring(dashIdx + 3).Trim();
            var normSuffix = NormalizeAlphaNum(serviceSuffix);
            if (!string.IsNullOrEmpty(normSuffix) && variant.Service != null)
            {
                var normSvcName = NormalizeAlphaNum(variant.Service.Name);
                var normSvcCode = NormalizeAlphaNum(variant.Service.Code);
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

        var normRule = NormalizeAlphaNum(effectiveToken);
        if (string.IsNullOrEmpty(normRule)) return false;

        var displayName = FormatVariantDisplayName(variant);
        var rawCombined = !string.IsNullOrWhiteSpace(variant.Description) && variant.Type != ServiceVariantType.NA
            ? $"{variant.Description.Trim()} ({variant.Type})"
            : (variant.Description ?? variant.Type.ToString());

        var normDisplay = NormalizeAlphaNum(displayName);
        var normRawCombined = NormalizeAlphaNum(rawCombined);
        var normDesc = NormalizeAlphaNum(variant.Description);
        var normType = variant.Type == ServiceVariantType.NA ? string.Empty : NormalizeAlphaNum(variant.Type.ToString());

        if (normRule == normDisplay || normRule == normRawCombined) return true;
        if (!string.IsNullOrEmpty(normType) && normRule == normType) return true;
        if (!string.IsNullOrEmpty(normDesc) && normRule == normDesc && variant.Type == ServiceVariantType.NA) return true;

        if (effectiveToken.Contains('('))
        {
            var parenMatch = Regex.Match(effectiveToken, @"\(([^()]+)\)\s*$");
            var parenNorm = parenMatch.Success ? NormalizeAlphaNum(parenMatch.Groups[1].Value) : string.Empty;
            var baseNorm = NormalizeAlphaNum(Regex.Replace(effectiveToken, @"\([^()]*\)\s*$", string.Empty));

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

    public static bool IsConditionApplicableToVariant(string? visibilityCondition, ServiceVariant variant)
    {
        if (string.IsNullOrWhiteSpace(visibilityCondition)) return true;
        var trimmed = visibilityCondition.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return true;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return true;

            var excluded = ReadStringList(root, "excludedVariants");
            if (excluded.Any(tok => string.Equals(tok, "ALL", StringComparison.OrdinalIgnoreCase) || VariantRuleMatchesVariant(tok, variant)))
            {
                return false;
            }

            var variants = ReadStringList(root, "variants");
            variants.AddRange(ReadStringList(root, "variantType"));
            var appTypes = ReadStringList(root, "applicationTypes");
            appTypes.AddRange(ReadStringList(root, "variantDescription"));

            if (variants.Count == 0 && appTypes.Count == 0) return true;

            if (variants.Count > 0 && variants.All(v => string.Equals(v, "__NONE__", StringComparison.OrdinalIgnoreCase)))
            {
                return false;
            }

            bool matchesVar = variants.Count == 0 || variants.Any(tok => VariantRuleMatchesVariant(tok, variant));
            bool matchesApp = appTypes.Count == 0 || appTypes.Any(tok => VariantRuleMatchesVariant(tok, variant));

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

    public Task<Form?> GetFormByServiceIdAsync(Guid serviceId, CancellationToken cancellationToken = default) =>
        GetFormByServiceIdAsync(serviceId, null, null, cancellationToken);

    public async Task<Form?> GetFormByServiceIdAsync(
        Guid serviceId,
        Guid? serviceVariantId,
        string? formKey = null,
        CancellationToken cancellationToken = default)
    {
        var groupIds = GetCanonicalServiceGroupIds(serviceId);
        var canonicalId = ResolveCanonicalServiceId(serviceId);

        var allServiceForms = await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .AsSplitQuery()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .Where(f => groupIds.Contains(f.ServiceId) && !f.IsDeleted)
            .ToListAsync(cancellationToken);

        if (allServiceForms.Count == 0)
        {
            return null;
        }

        Form? selectedForm = null;

        // 1. Explicit formKey: strictly prioritize IsActive == true first
        if (!string.IsNullOrWhiteSpace(formKey))
        {
            selectedForm = allServiceForms
                .Where(f => string.Equals(f.Key, formKey.Trim(), StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(f => f.IsActive)
                .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .FirstOrDefault();
        }

        // 2. Specific serviceVariantId: ONLY select an ACTIVE customized variant form.
        // If no active variant form exists (e.g. reverted or inactive draft), fall back to the Active Base Form.
        if (selectedForm == null && serviceVariantId.HasValue && serviceVariantId.Value != Guid.Empty)
        {
            selectedForm = allServiceForms
                .Where(f => f.ServiceVariantId == serviceVariantId.Value && f.IsActive)
                .OrderByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .FirstOrDefault();
        }

        // 3. Fallback to the single Active Base Form (ServiceVariantId == null && BaseFormId == null)
        // Strictly prioritize f.IsActive BEFORE LastModifiedAt so inactive Draft versions never leak to clients!
        if (selectedForm == null)
        {
            selectedForm = allServiceForms
                .Where(f => f.ServiceVariantId == null && f.BaseFormId == null)
                .OrderByDescending(f => f.IsActive)
                .ThenByDescending(f => f.ServiceId == serviceId)
                .ThenByDescending(f => f.ServiceId == canonicalId)
                .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .FirstOrDefault();
        }

        // 4. Final fallback to any non-variant base form if legacy rows had BaseFormId set
        selectedForm ??= allServiceForms
            .Where(f => f.ServiceVariantId == null)
            .OrderByDescending(f => f.IsActive)
            .ThenByDescending(f => f.ServiceId == serviceId)
            .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
            .FirstOrDefault()
            ?? allServiceForms
                .OrderByDescending(f => f.IsActive)
                .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .FirstOrDefault();

        if (selectedForm != null)
        {
            DeduplicateFormSectionsAndFieldsInMemory(selectedForm);

            if (!selectedForm.ServiceVariantId.HasValue && serviceVariantId.HasValue && serviceVariantId.Value != Guid.Empty)
            {
                var targetVariant = await _context.ServiceVariants
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .FirstOrDefaultAsync(v => v.Id == serviceVariantId.Value, cancellationToken);
                if (targetVariant != null)
                {
                    ApplyVariantProjectionInMemory(selectedForm, targetVariant);
                }
            }
        }

        return selectedForm;
    }

    private static bool HasDistinctSectionMetadataOrCondition(FormSection sec)
    {
        if (!string.IsNullOrWhiteSpace(sec.MetadataJson) && sec.MetadataJson.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(sec.MetadataJson.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (doc.RootElement.TryGetProperty("visibilityCondition", out var visEl) &&
                        ((visEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(visEl.GetString())) ||
                         visEl.ValueKind == JsonValueKind.Object))
                    {
                        return true;
                    }
                    if (doc.RootElement.TryGetProperty("sectionVisibilityCondition", out var legacyVisEl) &&
                        ((legacyVisEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(legacyVisEl.GetString())) ||
                         legacyVisEl.ValueKind == JsonValueKind.Object))
                    {
                        return true;
                    }
                    if (doc.RootElement.TryGetProperty("repeatConfig", out var repEl) && repEl.ValueKind == JsonValueKind.Object)
                    {
                        return true;
                    }
                    if (doc.RootElement.TryGetProperty("accessPolicy", out var apEl) && apEl.ValueKind == JsonValueKind.Object)
                    {
                        return true;
                    }
                }
            }
            catch
            {
                // ignore malformed JSON
            }
        }

        return !string.IsNullOrWhiteSpace(FormSectionDto.ExtractSectionVisibilityCondition(sec));
    }

    private static bool IsBareLegacyDuplicateCandidate(SectionField sf)
    {
        if (sf.Field == null) return false;
        if (string.Equals(sf.Field.FieldType, "repeater", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(sf.Field.FieldType, "spreadsheet", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }
        if (!string.IsNullOrWhiteSpace(sf.VisibilityCondition))
        {
            return false;
        }
        if (!string.IsNullOrWhiteSpace(sf.Field.ValidationRules))
        {
            var trimmed = sf.Field.ValidationRules.Trim();
            if (trimmed != "{}" && trimmed != "[]")
            {
                return false;
            }
        }
        return true;
    }

    private static bool HasRuntimeConditionRules(string? rawCond)
    {
        if (string.IsNullOrWhiteSpace(rawCond) || !rawCond.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            return false;
        }
        try
        {
            using var doc = JsonDocument.Parse(rawCond.Trim());
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return false;
            if (doc.RootElement.TryGetProperty("fieldDependencies", out var depsEl) &&
                depsEl.ValueKind == JsonValueKind.Array &&
                depsEl.GetArrayLength() > 0)
            {
                return true;
            }
            if (doc.RootElement.TryGetProperty("behaviorRules", out var rulesEl) &&
                rulesEl.ValueKind == JsonValueKind.Array &&
                rulesEl.GetArrayLength() > 0)
            {
                return true;
            }
        }
        catch
        {
            // ignore malformed JSON
        }
        return false;
    }

    private static string? MergeVariantRuntimeConditionsIfMissing(string? baseCond, string? prevVariantCond)
    {
        if (!HasRuntimeConditionRules(prevVariantCond) || HasRuntimeConditionRules(baseCond))
        {
            return baseCond;
        }

        try
        {
            var prevObj = JsonNode.Parse(prevVariantCond!.Trim()) as JsonObject;
            if (prevObj == null) return baseCond;

            var mergedObj = (!string.IsNullOrWhiteSpace(baseCond) && baseCond.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(baseCond.Trim()) as JsonObject
                : null) ?? new JsonObject();

            if (prevObj["fieldDependencies"] is JsonArray deps && deps.Count > 0)
            {
                mergedObj["fieldDependencies"] = deps.DeepClone();
                if (prevObj["combinator"] != null && mergedObj["combinator"] == null)
                {
                    mergedObj["combinator"] = prevObj["combinator"]!.DeepClone();
                }
            }
            if (prevObj["behaviorRules"] is JsonArray rules && rules.Count > 0)
            {
                mergedObj["behaviorRules"] = rules.DeepClone();
            }

            return mergedObj.Count > 0 ? mergedObj.ToJsonString() : baseCond;
        }
        catch
        {
            return baseCond;
        }
    }

    private static string? UpsertSectionVisibilityInMetadataJson(string? metadataJson, string? visibilityCondition)
    {
        if (string.IsNullOrWhiteSpace(visibilityCondition))
        {
            return metadataJson;
        }

        JsonObject obj;
        try
        {
            obj = (!string.IsNullOrWhiteSpace(metadataJson) && metadataJson.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(metadataJson.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            obj = new JsonObject();
        }

        obj["visibilityCondition"] = visibilityCondition.Trim();
        return obj.ToJsonString();
    }

    private static void DeduplicateFormSectionsAndFieldsInMemory(Form form)
    {
        if (form.Sections == null || form.Sections.Count == 0) return;

        var uniqueSections = new List<FormSection>();
        var sectionsByKey = new Dictionary<string, FormSection>(StringComparer.OrdinalIgnoreCase);
        var sectionsByNormTitle = new Dictionary<string, FormSection>(StringComparer.OrdinalIgnoreCase);

        foreach (var sec in form.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
        {
            var secKey = (sec.Key ?? string.Empty).Trim();
            var normTitle = NormalizeAlphaNum(sec.Title);
            bool secHasDistinctMeta = HasDistinctSectionMetadataOrCondition(sec);

            FormSection? existingSec = null;
            if (!string.IsNullOrEmpty(secKey) && sectionsByKey.TryGetValue(secKey, out var byKey))
            {
                existingSec = byKey;
            }
            else if (!secHasDistinctMeta &&
                     !string.IsNullOrEmpty(normTitle) &&
                     sectionsByNormTitle.TryGetValue(normTitle, out var byTitle) &&
                     !HasDistinctSectionMetadataOrCondition(byTitle))
            {
                existingSec = byTitle;
            }

            if (existingSec != null)
            {
                if (sec.SectionFields != null && existingSec.SectionFields != null)
                {
                    int nextOrder = existingSec.SectionFields.Count > 0
                        ? existingSec.SectionFields.Max(x => x.OrderIndex) + 1
                        : 0;
                    foreach (var sf in sec.SectionFields.OrderBy(x => x.OrderIndex))
                    {
                        sf.OrderIndex = nextOrder++;
                        existingSec.SectionFields.Add(sf);
                    }
                }
                continue;
            }

            uniqueSections.Add(sec);
            if (!string.IsNullOrEmpty(secKey)) sectionsByKey[secKey] = sec;
            if (!secHasDistinctMeta && !string.IsNullOrEmpty(normTitle) && !sectionsByNormTitle.ContainsKey(normTitle))
            {
                sectionsByNormTitle[normTitle] = sec;
            }
        }

        var seenFieldIdsAcrossForm = new HashSet<Guid>();
        var nonEmptySections = new List<FormSection>();

        for (int sIdx = 0; sIdx < uniqueSections.Count; sIdx++)
        {
            var sec = uniqueSections[sIdx];
            if (sec.SectionFields == null || sec.SectionFields.Count == 0)
            {
                sec.OrderIndex = nonEmptySections.Count;
                nonEmptySections.Add(sec);
                continue;
            }

            int rawFieldCount = sec.SectionFields.Count;
            var seenFieldIds = new HashSet<Guid>();
            var seenLabelTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var cleanFields = new List<SectionField>();

            // Prefer canonical deterministic fd000000-... FieldIds if a bare, unconditioned legacy duplicate exists
            var canonicalLabelMap = new Dictionary<string, SectionField>(StringComparer.OrdinalIgnoreCase);
            foreach (var sf in sec.SectionFields)
            {
                if (sf.Field != null &&
                    !string.Equals(sf.Field.FieldType, "divider", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(sf.Field.FieldType, "repeater", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(sf.Field.FieldType, "spreadsheet", StringComparison.OrdinalIgnoreCase) &&
                    sf.FieldId.ToString().StartsWith("fd000000-", StringComparison.OrdinalIgnoreCase))
                {
                    var lKey = $"{NormalizeAlphaNum(sf.Field.Label)}::{(sf.Field.FieldType ?? "text").Trim().ToLowerInvariant()}";
                    if (!canonicalLabelMap.ContainsKey(lKey))
                    {
                        canonicalLabelMap[lKey] = sf;
                    }
                }
            }

            int fIdx = 0;
            foreach (var rawSf in sec.SectionFields.OrderBy(x => x.OrderIndex))
            {
                var sf = rawSf;
                bool isDivider = sf.Field != null && string.Equals(sf.Field.FieldType, "divider", StringComparison.OrdinalIgnoreCase);
                bool isCanonicalFieldId = sf.FieldId.ToString().StartsWith("fd000000-", StringComparison.OrdinalIgnoreCase);
                if (sf.Field != null && !isDivider)
                {
                    var normLbl = NormalizeAlphaNum(sf.Field.Label);
                    var normType = (sf.Field.FieldType ?? "text").Trim().ToLowerInvariant();
                    if (!string.IsNullOrEmpty(normLbl))
                    {
                        var lKey = $"{normLbl}::{normType}";
                        // Only deduplicate bare, unconditioned legacy scalar copies alongside a canonical fd000000-... field;
                        // always preserve admin-added repeaters, conditional branch fields, and customized fields!
                        if (!isCanonicalFieldId &&
                            IsBareLegacyDuplicateCandidate(sf) &&
                            canonicalLabelMap.TryGetValue(lKey, out var canonicalSf))
                        {
                            sf = canonicalSf;
                            isCanonicalFieldId = true;
                        }
                        seenLabelTypes.Add(lKey);
                    }
                }

                if (sf.FieldId != Guid.Empty && !seenFieldIds.Add(sf.FieldId))
                {
                    continue;
                }

                if (!isDivider && sf.FieldId != Guid.Empty && !seenFieldIdsAcrossForm.Add(sf.FieldId))
                {
                    continue;
                }

                sf.OrderIndex = fIdx++;
                cleanFields.Add(sf);
            }

            sec.SectionFields = cleanFields;

            // If a section originally had fields and all of its non-divider fields were duplicates already present in an earlier section, omit it
            bool hasNonDivider = cleanFields.Any(cf => cf.Field == null || !string.Equals(cf.Field.FieldType, "divider", StringComparison.OrdinalIgnoreCase));
            if (rawFieldCount > 0 && (cleanFields.Count == 0 || !hasNonDivider))
            {
                continue;
            }

            sec.OrderIndex = nonEmptySections.Count;
            nonEmptySections.Add(sec);
        }

        form.Sections = nonEmptySections;
    }

    private static void ApplyVariantProjectionInMemory(Form form, ServiceVariant variant)
    {
        if (form.Sections == null) return;
        var (applicableSectionIds, applicableFieldIds) = BranchConditionHelper.ResolveApplicableItemsForVariant(
            form.Sections,
            variant,
            sf => sf.VisibilityCondition,
            IsConditionApplicableToVariant);

        var projectedSections = new List<FormSection>();

        foreach (var sec in form.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
        {
            if (!applicableSectionIds.Contains(sec.Id))
            {
                continue;
            }

            var resolvedSecTitle = FormSectionDto.ResolveTitle(sec, variant);
            if (!string.IsNullOrWhiteSpace(resolvedSecTitle))
            {
                sec.Title = resolvedSecTitle;
            }

            if (sec.SectionFields != null)
            {
                var rawCount = sec.SectionFields.Count;
                var applicableSfs = sec.SectionFields
                    .OrderBy(sf => sf.OrderIndex)
                    .Where(sf => applicableFieldIds.Contains(sf.FieldId))
                    .ToList();

                if (rawCount > 0 && applicableSfs.Count == 0)
                {
                    continue;
                }

                int fIdx = 0;
                foreach (var sf in applicableSfs)
                {
                    sf.OrderIndex = fIdx++;
                    if (sf.Field != null)
                    {
                        ApplyVariantFieldOverrideInMemory(sf, variant);
                    }
                }

                sec.SectionFields = applicableSfs;
            }

            sec.OrderIndex = projectedSections.Count;
            projectedSections.Add(sec);
        }

        form.Sections = projectedSections;
    }

    private static string? TryExtractVariantSectionTitle(string? validationRules, ServiceVariant variant)
    {
        if (string.IsNullOrWhiteSpace(validationRules)) return null;
        var trimmed = validationRules.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return null;
        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("sectionVariantTitles", out var titlesEl) &&
                titlesEl.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in titlesEl.EnumerateObject())
                {
                    if (VariantRuleMatchesVariant(prop.Name, variant) && prop.Value.ValueKind == JsonValueKind.String)
                    {
                        var val = prop.Value.GetString();
                        if (!string.IsNullOrWhiteSpace(val)) return val;
                    }
                }
            }
        }
        catch { /* ignore */ }
        return null;
    }

    private static void ApplyVariantFieldOverrideInMemory(SectionField sf, ServiceVariant variant)
    {
        var rules = sf.Field?.ValidationRules;
        if (string.IsNullOrWhiteSpace(rules) || sf.Field == null) return;
        var trimmed = rules.Trim();
        if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return;

        try
        {
            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return;
            if (!doc.RootElement.TryGetProperty("variantOverrides", out var overridesEl) ||
                overridesEl.ValueKind != JsonValueKind.Object)
            {
                return;
            }

            JsonElement? matchedOv = null;
            var variantIdStr = variant.Id.ToString();

            // 1. Prefer exact ServiceVariant.Id (GUID) key first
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

            // 2. Fallback to legacy display-name matching
            if (!matchedOv.HasValue)
            {
                foreach (var prop in overridesEl.EnumerateObject())
                {
                    if (prop.Name.Contains("::form::", StringComparison.OrdinalIgnoreCase)) continue;
                    if (VariantRuleMatchesVariant(prop.Name, variant) && prop.Value.ValueKind == JsonValueKind.Object)
                    {
                        matchedOv = prop.Value;
                        break;
                    }
                }
            }

            if (matchedOv.HasValue)
            {
                var ov = matchedOv.Value;
                if (ov.TryGetProperty("required", out var reqEl) &&
                    (reqEl.ValueKind == JsonValueKind.True || reqEl.ValueKind == JsonValueKind.False))
                {
                    sf.IsRequired = reqEl.GetBoolean();
                }

                // Clone detached Field instance for DTO projection so EF tracked entity is never mutated
                var projectedLabel = ov.TryGetProperty("label", out var lblEl) && lblEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(lblEl.GetString())
                    ? lblEl.GetString()!
                    : sf.Field.Label;
                var projectedType = ov.TryGetProperty("type", out var typeEl) && typeEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(typeEl.GetString())
                    ? typeEl.GetString()!
                    : sf.Field.FieldType;

                var updatedNode = JsonNode.Parse(trimmed) as JsonObject;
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
                }

                sf.Field = new Field
                {
                    Id = sf.Field.Id,
                    FieldKey = sf.Field.FieldKey,
                    Label = projectedLabel,
                    FieldType = projectedType,
                    ValidationRules = updatedNode != null ? updatedNode.ToJsonString() : sf.Field.ValidationRules,
                    IsOtherEnabled = sf.Field.IsOtherEnabled,
                    SyncBackOnSubmit = sf.Field.SyncBackOnSubmit
                };
            }
        }
        catch { /* ignore */ }
    }

    /// <summary>
    /// Ensures that when a Base Form ("All Sections & Fields") is loaded, any sections or fields
    /// that exist in active customized Service Variant forms are rolled up into the Base Form view
    /// scoped to their respective Service Variant(s).
    /// </summary>
    private static void EnsureBaseFormSupersetInMemory(Form baseForm, IReadOnlyList<Form> siblingForms)
    {
        if (baseForm.Sections == null || siblingForms.Count == 0) return;
        if (!baseForm.IsActive) return;

        var activeVariantForms = siblingForms
            .Where(f => f.Id != baseForm.Id && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted && f.Sections != null)
            .ToList();

        if (activeVariantForms.Count == 0) return;

        var existingFieldIds = baseForm.Sections
            .Where(s => !s.IsDeleted && s.SectionFields != null)
            .SelectMany(s => s.SectionFields)
            .Select(sf => sf.FieldId)
            .ToHashSet();

        var sectionsByKey = baseForm.Sections
            .Where(s => !s.IsDeleted)
            .GroupBy(s => (s.Key ?? string.Empty).Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var sectionsByNormTitle = baseForm.Sections
            .Where(s => !s.IsDeleted && !string.IsNullOrWhiteSpace(s.Title))
            .GroupBy(s => NormalizeAlphaNum(s.Title), StringComparer.OrdinalIgnoreCase)
            .Where(g => !string.IsNullOrEmpty(g.Key))
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        int maxSecOrder = baseForm.Sections.Count > 0 ? baseForm.Sections.Max(s => s.OrderIndex) : 0;

        foreach (var vf in activeVariantForms)
        {
            var variantLabel = vf.ServiceVariant != null
                ? FormatVariantDisplayName(vf.ServiceVariant)
                : (!string.IsNullOrWhiteSpace(vf.Name) ? vf.Name! : $"var_{vf.ServiceVariantId}");
            var variantIdStr = vf.ServiceVariantId!.Value.ToString();

            foreach (var vSec in vf.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
            {
                var secKey = (vSec.Key ?? string.Empty).Trim();
                if (string.IsNullOrEmpty(secKey)) secKey = "general";
                var normSecTitle = NormalizeAlphaNum(vSec.Title);
                bool vSecHasMeta = HasDistinctSectionMetadataOrCondition(vSec);

                FormSection? targetSec = null;
                if (sectionsByKey.TryGetValue(secKey, out var byKey))
                {
                    targetSec = byKey;
                }
                else if (!vSecHasMeta &&
                         !string.IsNullOrEmpty(normSecTitle) &&
                         sectionsByNormTitle.TryGetValue(normSecTitle, out var byTitle) &&
                         !HasDistinctSectionMetadataOrCondition(byTitle))
                {
                    targetSec = byTitle;
                }

                if (targetSec == null)
                {
                    targetSec = new FormSection
                    {
                        Id = vSec.Id,
                        FormId = baseForm.Id,
                        Key = secKey,
                        Title = vSec.Title,
                        OrderIndex = ++maxSecOrder,
                        MetadataJson = vSec.MetadataJson,
                        SectionFields = new List<SectionField>()
                    };
                    baseForm.Sections.Add(targetSec);
                    sectionsByKey[secKey] = targetSec;
                    if (!vSecHasMeta && !string.IsNullOrEmpty(normSecTitle) && !sectionsByNormTitle.ContainsKey(normSecTitle))
                    {
                        sectionsByNormTitle[normSecTitle] = targetSec;
                    }
                }

                int nextFieldOrder = targetSec.SectionFields.Count > 0
                    ? targetSec.SectionFields.Max(sf => sf.OrderIndex) + 1
                    : 0;

                foreach (var vsf in (vSec.SectionFields ?? Enumerable.Empty<SectionField>()).OrderBy(x => x.OrderIndex))
                {
                    if (vsf.FieldId == Guid.Empty || existingFieldIds.Contains(vsf.FieldId))
                    {
                        continue;
                    }

                    existingFieldIds.Add(vsf.FieldId);
                    var scopedCond = UpsertVariantInclusionInCondition(vsf.VisibilityCondition, variantIdStr);
                    targetSec.SectionFields.Add(new SectionField
                    {
                        FormSectionId = targetSec.Id,
                        FieldId = vsf.FieldId,
                        Field = vsf.Field,
                        IsRequired = vsf.IsRequired,
                        OrderIndex = nextFieldOrder++,
                        VisibilityCondition = scopedCond
                    });
                }
            }
        }
    }

    private async Task<Form?> GetByIdNoTrackingAsync(Guid id, bool includeSuperset = true, CancellationToken cancellationToken = default)
    {
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .AsSplitQuery()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == id && !f.IsDeleted, cancellationToken);

        if (form != null)
        {
            DeduplicateFormSectionsAndFieldsInMemory(form);
        }

        return form;
    }

    public async Task<Form?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .AsSplitQuery()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == id && !f.IsDeleted, cancellationToken);

        if (form != null)
        {
            DeduplicateFormSectionsAndFieldsInMemory(form);
        }

        return form;
    }

    public async Task<List<Form>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        var forms = await _context.Forms
            .AsNoTracking()
            .AsSplitQuery()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .OrderByDescending(f => f.CreatedAt)
            .ToListAsync(cancellationToken);

        foreach (var f in forms)
        {
            DeduplicateFormSectionsAndFieldsInMemory(f);
        }

        return forms;
    }

    public async Task<Dictionary<Guid, (int LinkedVariantsCount, List<Guid> CustomizedVariantIds)>> GetBatchVariantMetadataForServicesAsync(
        IEnumerable<Guid> serviceIds,
        CancellationToken cancellationToken = default)
    {
        var distinctServiceIds = serviceIds.Where(id => id != Guid.Empty).Distinct().ToList();
        var result = new Dictionary<Guid, (int LinkedVariantsCount, List<Guid> CustomizedVariantIds)>();
        if (distinctServiceIds.Count == 0)
        {
            return result;
        }

        var groupMap = new Dictionary<Guid, IReadOnlyCollection<Guid>>();
        var allGroupIds = new HashSet<Guid>();
        foreach (var svcId in distinctServiceIds)
        {
            var gIds = GetCanonicalServiceGroupIds(svcId);
            groupMap[svcId] = gIds;
            foreach (var gId in gIds)
            {
                if (gId != Guid.Empty) allGroupIds.Add(gId);
            }
        }

        var variantCountsByService = await _context.ServiceVariants
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(v => allGroupIds.Contains(v.ServiceId) && !v.IsDeleted)
            .GroupBy(v => v.ServiceId)
            .Select(g => new { ServiceId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.ServiceId, x => x.Count, cancellationToken);

        var activeCustomizedVariants = await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(f => allGroupIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
            .Select(f => new { f.ServiceId, VariantId = f.ServiceVariantId!.Value })
            .ToListAsync(cancellationToken);

        foreach (var svcId in distinctServiceIds)
        {
            var gIds = groupMap[svcId];
            int totalVariants = gIds.Sum(id => variantCountsByService.TryGetValue(id, out var c) ? c : 0);
            var customVarIds = activeCustomizedVariants
                .Where(x => gIds.Contains(x.ServiceId))
                .Select(x => x.VariantId)
                .Distinct()
                .ToList();

            result[svcId] = (totalVariants, customVarIds);
        }

        return result;
    }

    public async Task<(List<FormSummaryDto> Items, int TotalCount)> GetFormSummariesAsync(
        int pageNumber = 1,
        int pageSize = 50,
        string? searchTerm = null,
        Guid? serviceId = null,
        string? formKey = null,
        Guid? serviceCategoryId = null,
        bool? isActive = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Forms
            .AsNoTracking()
            .Where(f => !f.IsDeleted && (!f.ServiceVariantId.HasValue || f.ServiceVariantId == Guid.Empty));

        if (serviceId.HasValue && serviceId.Value != Guid.Empty)
        {
            var groupIds = GetCanonicalServiceGroupIds(serviceId.Value);
            query = query.Where(f => groupIds.Contains(f.ServiceId));
        }

        if (serviceCategoryId.HasValue && serviceCategoryId.Value != Guid.Empty)
        {
            var catId = serviceCategoryId.Value;
            // Also match canonical base forms whose sub-services belong to this category
            var categoryServiceIds = await _context.Services
                .AsNoTracking()
                .Where(s => s.ServiceCategoryId == catId)
                .Select(s => s.Id)
                .ToListAsync(cancellationToken);

            var expandedServiceIds = new HashSet<Guid>(categoryServiceIds);
            foreach (var sId in categoryServiceIds)
            {
                var canonical = ResolveCanonicalServiceId(sId);
                if (canonical != Guid.Empty) expandedServiceIds.Add(canonical);
            }

            query = query.Where(f =>
                (f.Service != null && f.Service.ServiceCategoryId == catId) ||
                expandedServiceIds.Contains(f.ServiceId));
        }

        if (!string.IsNullOrWhiteSpace(formKey))
        {
            var targetKey = formKey.Trim().ToLower();
            query = query.Where(f => f.Key != null && f.Key.ToLower() == targetKey);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim().ToLower();
            query = query.Where(f =>
                (f.Name != null && f.Name.ToLower().Contains(search)) ||
                (f.Key != null && f.Key.ToLower().Contains(search)) ||
                (f.Version != null && f.Version.ToLower().Contains(search)) ||
                (f.Service != null && f.Service.Name != null && f.Service.Name.ToLower().Contains(search)) ||
                (f.Service != null && f.Service.Code != null && f.Service.Code.ToLower().Contains(search)) ||
                f.Sections.Any(s => !s.IsDeleted && (
                    (s.Title != null && s.Title.ToLower().Contains(search)) ||
                    (s.Key != null && s.Key.ToLower().Contains(search)) ||
                    s.SectionFields.Any(sf => sf.Field != null && sf.Field.Label != null && sf.Field.Label.ToLower().Contains(search))
                )));
        }

        var lightweightRows = await query
            .Select(f => new
            {
                f.Id,
                f.Key,
                f.ServiceId,
                ServiceCategoryId = f.Service != null ? (Guid?)f.Service.ServiceCategoryId : null,
                ServiceName = f.Service != null ? f.Service.Name : null,
                ServiceCode = f.Service != null ? f.Service.Code : null,
                f.Name,
                f.Version,
                f.IsActive,
                f.CategorySelectionRequired,
                f.CreatedAt,
                f.LastModifiedAt,
                SectionsCount = f.Sections.Count(s => !s.IsDeleted),
                FieldsCount = f.Sections.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields).Count()
            })
            .ToListAsync(cancellationToken);

        var grouped = lightweightRows
            .GroupBy(r => r.ServiceId != Guid.Empty ? $"{r.ServiceId}:base" : r.Id.ToString())
            .Select(g =>
            {
                var allInGroup = g.OrderByDescending(x => x.IsActive).ThenByDescending(x => x.CreatedAt).ToList();
                var primary = allInGroup.FirstOrDefault(x => x.IsActive) ?? allInGroup.First();

                bool seenActive = false;
                var versions = allInGroup.Select(v =>
                {
                    bool effectiveActive = v.IsActive && !seenActive;
                    if (effectiveActive) seenActive = true;
                    return new FormVersionSummaryDto
                    {
                        FormId = v.Id,
                        Key = v.Key,
                        ServiceVariantId = null,
                        Version = v.Version,
                        Name = v.Name,
                        IsActive = effectiveActive,
                        CreatedAt = v.CreatedAt,
                        UpdatedAt = v.LastModifiedAt,
                        SectionsCount = v.SectionsCount,
                        FieldsCount = v.FieldsCount
                    };
                }).ToList();

                return new FormSummaryDto
                {
                    FormId = primary.Id,
                    Key = primary.Key,
                    ServiceId = primary.ServiceId,
                    ServiceCategoryId = primary.ServiceCategoryId,
                    ServiceName = primary.ServiceName,
                    ServiceCode = primary.ServiceCode,
                    Name = primary.Name,
                    Version = primary.Version,
                    IsActive = primary.IsActive,
                    CategorySelectionRequired = primary.CategorySelectionRequired,
                    CreatedAt = primary.CreatedAt,
                    UpdatedAt = primary.LastModifiedAt,
                    AvailableVersions = versions
                };
            })
            .OrderByDescending(f => f.UpdatedAt ?? f.CreatedAt)
            .ToList();

        if (isActive.HasValue)
        {
            grouped = grouped.Where(f => f.IsActive == isActive.Value).ToList();
        }

        int totalCount = grouped.Count;
        int validPage = pageNumber <= 0 ? 1 : pageNumber;
        int validSize = pageSize <= 0 ? 50 : pageSize;

        var paginated = grouped
            .Skip((validPage - 1) * validSize)
            .Take(validSize)
            .ToList();

        var pageServiceIds = paginated
            .Where(i => i.ServiceId != Guid.Empty)
            .Select(i => i.ServiceId)
            .Distinct()
            .ToList();

        if (pageServiceIds.Count > 0)
        {
            var batchMeta = await GetBatchVariantMetadataForServicesAsync(pageServiceIds, cancellationToken);
            foreach (var item in paginated)
            {
                if (item.ServiceId != Guid.Empty && batchMeta.TryGetValue(item.ServiceId, out var meta))
                {
                    item.LinkedVariantsCount = meta.LinkedVariantsCount;
                    item.CustomizedVariantIds = meta.CustomizedVariantIds;
                }
            }
        }

        return (paginated, totalCount);
    }

    public async Task<FormFilterOptionsDto> GetFormFilterOptionsAsync(CancellationToken cancellationToken = default)
    {
        var categories = await _context.ServiceCategories
            .AsNoTracking()
            .OrderBy(c => c.Name)
            .Select(c => new FormCategoryOptionDto
            {
                Id = c.Id,
                Name = c.Name,
                Code = c.Code,
                Type = c.Type.ToString()
            })
            .ToListAsync(cancellationToken);

        var services = await _context.Services
            .AsNoTracking()
            .OrderBy(s => s.Name)
            .Select(s => new FormServiceOptionDto
            {
                Id = s.Id,
                ServiceCategoryId = s.ServiceCategoryId,
                ServiceCategoryCode = s.ServiceCategory != null && s.ServiceCategory.Code != null ? s.ServiceCategory.Code : string.Empty,
                ServiceCategoryType = s.ServiceCategory != null ? s.ServiceCategory.Type.ToString() : string.Empty,
                Name = s.Name,
                Group = s.Group,
                Code = s.Code
            })
            .ToListAsync(cancellationToken);

        return new FormFilterOptionsDto
        {
            Categories = categories,
            Services = services
        };
    }

    public async Task<(Form? Form, List<FormVersionSummaryDto> Versions, List<Guid> CustomizedVariantIds, List<FormServiceOptionDto> LinkedServices, List<ServiceVariantDto> ServiceVariants)> GetFormWorkspaceDataAsync(
        Guid formId,
        CancellationToken cancellationToken = default)
    {
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .AsSplitQuery()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == formId && !f.IsDeleted, cancellationToken);

        if (form == null)
        {
            return (null, new List<FormVersionSummaryDto>(), new List<Guid>(), new List<FormServiceOptionDto>(), new List<ServiceVariantDto>());
        }

        var targetServiceIds = new HashSet<Guid>();
        if (form.ServiceId != Guid.Empty)
        {
            foreach (var gId in GetCanonicalServiceGroupIds(form.ServiceId))
            {
                if (gId != Guid.Empty) targetServiceIds.Add(gId);
            }
        }

        // Also include any explicitly linkedServices stored in formMetadata on first field's ValidationRules
        var firstFieldRules = form.Sections
            .Where(s => !s.IsDeleted)
            .OrderBy(s => s.OrderIndex)
            .SelectMany(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
            .Select(sf => sf.Field != null ? sf.Field.ValidationRules : null)
            .FirstOrDefault(r => !string.IsNullOrWhiteSpace(r));

        if (!string.IsNullOrWhiteSpace(firstFieldRules) && firstFieldRules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(firstFieldRules.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                    doc.RootElement.TryGetProperty("formMetadata", out var metaEl) &&
                    metaEl.ValueKind == JsonValueKind.Object &&
                    metaEl.TryGetProperty("linkedServices", out var lsEl) &&
                    lsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in lsEl.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.Object &&
                            item.TryGetProperty("id", out var idEl) &&
                            idEl.ValueKind == JsonValueKind.String &&
                            Guid.TryParse(idEl.GetString(), out var extraSvcId) &&
                            extraSvcId != Guid.Empty)
                        {
                            targetServiceIds.Add(extraSvcId);
                        }
                    }
                }
            }
            catch
            {
                // ignore malformed metadata
            }
        }

        DeduplicateFormSectionsAndFieldsInMemory(form);

        var versions = new List<FormVersionSummaryDto>();
        var customizedVariantIds = new List<Guid>();
        var linkedServices = new List<FormServiceOptionDto>();
        var serviceVariants = new List<ServiceVariantDto>();

        if (targetServiceIds.Count > 0)
        {
            var rawVersions = await _context.Forms
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(f => targetServiceIds.Contains(f.ServiceId) && f.ServiceVariantId == form.ServiceVariantId && !f.IsDeleted)
                .OrderByDescending(f => f.IsActive)
                .ThenByDescending(f => f.CreatedAt)
                .Select(v => new
                {
                    v.Id,
                    v.Key,
                    v.ServiceVariantId,
                    v.Version,
                    v.Name,
                    v.IsActive,
                    v.CreatedAt,
                    v.LastModifiedAt,
                    SectionsCount = v.Sections.Count(s => !s.IsDeleted),
                    FieldsCount = v.Sections.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields).Count()
                })
                .ToListAsync(cancellationToken);

            bool seenActive = false;
            versions = rawVersions.Select(v =>
            {
                bool effectiveActive = v.IsActive && !seenActive;
                if (effectiveActive) seenActive = true;
                return new FormVersionSummaryDto
                {
                    FormId = v.Id,
                    Key = v.Key,
                    ServiceVariantId = v.ServiceVariantId,
                    Version = v.Version,
                    Name = v.Name,
                    IsActive = effectiveActive,
                    CreatedAt = v.CreatedAt,
                    UpdatedAt = v.LastModifiedAt,
                    SectionsCount = v.SectionsCount,
                    FieldsCount = v.FieldsCount
                };
            }).ToList();

            customizedVariantIds = await _context.Forms
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(f => targetServiceIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
                .Select(f => f.ServiceVariantId!.Value)
                .Distinct()
                .ToListAsync(cancellationToken);

            linkedServices = await _context.Services
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(s => targetServiceIds.Contains(s.Id) && !s.IsDeleted)
                .OrderBy(s => s.Name)
                .Select(s => new FormServiceOptionDto
                {
                    Id = s.Id,
                    ServiceCategoryId = s.ServiceCategoryId,
                    ServiceCategoryCode = s.ServiceCategory != null && s.ServiceCategory.Code != null ? s.ServiceCategory.Code : string.Empty,
                    ServiceCategoryType = s.ServiceCategory != null ? s.ServiceCategory.Type.ToString() : string.Empty,
                    Name = s.Name,
                    Group = s.Group,
                    Code = s.Code
                })
                .ToListAsync(cancellationToken);

            serviceVariants = await _context.ServiceVariants
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(v => targetServiceIds.Contains(v.ServiceId) && !v.IsDeleted)
                .OrderBy(v => v.Service != null ? v.Service.Name : string.Empty)
                .ThenBy(v => v.Type)
                .ThenBy(v => v.Description ?? string.Empty)
                .Select(v => new ServiceVariantDto
                {
                    Id = v.Id,
                    ServiceId = v.ServiceId,
                    ServiceName = v.Service != null ? v.Service.Name : null,
                    ServiceCode = v.Service != null ? v.Service.Code : null,
                    Type = v.Type.ToString(),
                    Description = v.Description,
                    IsIndividual = v.IsIndividual
                })
                .ToListAsync(cancellationToken);
        }

        return (form, versions, customizedVariantIds, linkedServices, serviceVariants);
    }

    public async Task<List<Guid>> GetCustomizedVariantIdsForServiceGroupAsync(Guid serviceId, CancellationToken cancellationToken = default)
    {
        if (serviceId == Guid.Empty) return new List<Guid>();
        var groupIds = GetCanonicalServiceGroupIds(serviceId);
        return await _context.Forms
            .IgnoreQueryFilters()
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
            .Select(f => f.ServiceVariantId!.Value)
            .Distinct()
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetLinkedVariantsCountForServiceGroupAsync(Guid serviceId, CancellationToken cancellationToken = default)
    {
        if (serviceId == Guid.Empty) return 0;
        var groupIds = GetCanonicalServiceGroupIds(serviceId);
        return await _context.ServiceVariants
            .IgnoreQueryFilters()
            .CountAsync(v => groupIds.Contains(v.ServiceId) && !v.IsDeleted, cancellationToken);
    }

    public async Task<string?> ValidateCanDeleteFormAsync(Form form, CancellationToken cancellationToken = default)
    {
        bool hasSubmissions = await _context.FormSubmissions
            .IgnoreQueryFilters()
            .AnyAsync(fs => fs.FormId == form.Id && !fs.IsDeleted, cancellationToken);

        if (hasSubmissions)
        {
            return "Cannot delete this form version because client applications have already been submitted using it.";
        }

        if (!form.ServiceVariantId.HasValue && form.ServiceId != Guid.Empty)
        {
            var groupIds = GetCanonicalServiceGroupIds(form.ServiceId);
            var activeVariantsCount = await _context.ServiceVariants
                .IgnoreQueryFilters()
                .CountAsync(v => groupIds.Contains(v.ServiceId) && !v.IsDeleted, cancellationToken);

            if (activeVariantsCount > 0)
            {
                bool hasAnotherActiveBaseForm = await _context.Forms
                    .IgnoreQueryFilters()
                    .AnyAsync(f => groupIds.Contains(f.ServiceId)
                                && f.Id != form.Id
                                && f.ServiceVariantId == null
                                && !f.IsDeleted
                                && f.IsActive, cancellationToken);

                if (form.IsActive || !hasAnotherActiveBaseForm)
                {
                    return $"Cannot delete this Base Form because it is used by {activeVariantsCount} Service Variant(s). Active Base Forms serving Service Variants cannot be deleted.";
                }
            }
        }

        return null;
    }

    public async Task PreserveRemovedMasterFieldsInConnectedVariantsAsync(
        Guid baseFormId,
        Guid serviceId,
        List<FormSectionDto> incomingSections,
        CancellationToken cancellationToken = default)
    {
        var existingForm = await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == baseFormId && !f.IsDeleted, cancellationToken);

        if (existingForm == null || existingForm.ServiceVariantId.HasValue || !existingForm.IsActive)
        {
            return;
        }

        var incomingFieldIds = (incomingSections ?? new List<FormSectionDto>())
            .SelectMany(s => s.Fields ?? new List<FormFieldDto>())
            .Where(f => f.FieldId != Guid.Empty)
            .Select(f => f.FieldId)
            .ToHashSet();

        var incomingSectionKeys = (incomingSections ?? new List<FormSectionDto>())
            .Where(s => !string.IsNullOrWhiteSpace(s.Key))
            .Select(s => s.Key.Trim())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var existingSections = existingForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex).ToList();
        var removedFields = existingSections
            .SelectMany(s => s.SectionFields)
            .Where(sf =>
                sf.FieldId != Guid.Empty &&
                !incomingFieldIds.Contains(sf.FieldId) &&
                !string.Equals(sf.Field?.FieldType, "divider", StringComparison.OrdinalIgnoreCase))
            .ToList();

        var removedSections = existingSections
            .Where(s =>
                !string.IsNullOrWhiteSpace(s.Key) &&
                !string.Equals(s.Key.Trim(), "general", StringComparison.OrdinalIgnoreCase) &&
                !incomingSectionKeys.Contains(s.Key.Trim()))
            .ToList();

        if (removedFields.Count == 0 && removedSections.Count == 0)
        {
            return;
        }

        var effectiveServiceId = serviceId != Guid.Empty ? serviceId : existingForm.ServiceId;
        var groupIds = GetCanonicalServiceGroupIds(effectiveServiceId);
        var activeVariants = await _context.ServiceVariants
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Include(v => v.Service)
            .Where(v => groupIds.Contains(v.ServiceId) && !v.IsDeleted)
            .ToListAsync(cancellationToken);

        if (activeVariants.Count == 0)
        {
            return;
        }

        var customizedVariantIds = (await _context.Forms
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
            .Select(f => f.ServiceVariantId!.Value)
            .Distinct()
            .ToListAsync(cancellationToken))
            .ToHashSet();

        foreach (var variant in activeVariants)
        {
            // Customized variants already have their own dedicated Form rows (which SyncBaseFormToVariantFormsAsync preserves).
            if (customizedVariantIds.Contains(variant.Id)) continue;

            bool usesAnyRemovedField = removedFields.Any(sf => IsConditionApplicableToVariant(sf.VisibilityCondition, variant));
            bool usesAnyRemovedSection = removedSections.Any(sec =>
                IsConditionApplicableToVariant(FormSectionDto.ExtractSectionVisibilityCondition(sec), variant));

            if (!usesAnyRemovedField && !usesAnyRemovedSection) continue;

            // Materialize a dedicated active variant form from the pre-edit Base Form snapshot
            // so removing a field from Master never strips it from this connected service!
            var snapshotSections = new List<FormSectionDto>();
            int sOrder = 0;
            foreach (var sec in existingSections)
            {
                var secVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
                if (!IsConditionApplicableToVariant(secVis, variant)) continue;

                var applicableFields = new List<FormFieldDto>();
                int fOrder = 0;
                foreach (var sf in sec.SectionFields.OrderBy(x => x.OrderIndex))
                {
                    if (!IsConditionApplicableToVariant(sf.VisibilityCondition, variant)) continue;
                    var dto = FormFieldDto.FromSectionField(sf, variant);
                    dto.OrderIndex = fOrder++;
                    applicableFields.Add(dto);
                }

                if (applicableFields.Count > 0 || sec.SectionFields.Count == 0)
                {
                    snapshotSections.Add(new FormSectionDto
                    {
                        Key = sec.Key,
                        Title = FormSectionDto.ResolveTitle(sec, variant),
                        Required = true,
                        OrderIndex = sOrder++,
                        VisibilityCondition = secVis,
                        MetadataJson = FormSectionDto.ExtractEffectiveMetadataJson(sec),
                        Fields = applicableFields
                    });
                }
            }

            if (snapshotSections.Count == 0) continue;

            var variantDisplayName = FormatVariantDisplayName(variant);
            await SaveFormStructureAsync(
                Guid.NewGuid(),
                variant.ServiceId,
                string.IsNullOrWhiteSpace(existingForm.Version) ? "1.0" : existingForm.Version,
                false,
                snapshotSections,
                $"{variantDisplayName} Form",
                true,
                $"var_{variant.Id}",
                variant.Id,
                existingForm.Id,
                cancellationToken);
        }
    }

    public async Task<string?> ValidateBaseFormDeletionsAsync(
        Guid baseFormId,
        Guid serviceId,
        List<FormSectionDto> incomingSections,
        CancellationToken cancellationToken = default)
    {
        var existingForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted))
                .ThenInclude(s => s.SectionFields)
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == baseFormId && !f.IsDeleted, cancellationToken);

        if (existingForm == null || existingForm.ServiceVariantId.HasValue)
        {
            return null;
        }

        var groupIds = GetCanonicalServiceGroupIds(serviceId != Guid.Empty ? serviceId : existingForm.ServiceId);
        var activeVariants = await _context.ServiceVariants
            .IgnoreQueryFilters()
            .Include(v => v.Service)
            .Where(v => groupIds.Contains(v.ServiceId) && !v.IsDeleted)
            .ToListAsync(cancellationToken);

        if (activeVariants.Count == 0)
        {
            return null;
        }

        var customizedVariantForms = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.ServiceVariant)
            .Include(f => f.Sections.Where(s => !s.IsDeleted))
                .ThenInclude(s => s.SectionFields)
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
            .ToListAsync(cancellationToken);

        var customizedByVariantId = customizedVariantForms
            .Where(f => f.ServiceVariantId.HasValue)
            .GroupBy(f => f.ServiceVariantId!.Value)
            .ToDictionary(g => g.Key, g => g.First());

        var incomingFieldIds = (incomingSections ?? new List<FormSectionDto>())
            .SelectMany(s => s.Fields ?? new List<FormFieldDto>())
            .Where(f => f.FieldId != Guid.Empty)
            .Select(f => f.FieldId)
            .ToHashSet();

        var incomingSectionKeys = (incomingSections ?? new List<FormSectionDto>())
            .Where(s => !string.IsNullOrWhiteSpace(s.Key))
            .Select(s => s.Key.Trim())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var existingSec in existingForm.Sections.Where(s => !s.IsDeleted))
        {
            var secKey = (existingSec.Key ?? string.Empty).Trim();
            bool sectionRemoved = !string.IsNullOrEmpty(secKey) &&
                                  !string.Equals(secKey, "general", StringComparison.OrdinalIgnoreCase) &&
                                  !incomingSectionKeys.Contains(secKey);

            if (sectionRemoved)
            {
                var variantsUsingSection = new List<string>();
                foreach (var variant in activeVariants)
                {
                    bool used;
                    if (customizedByVariantId.TryGetValue(variant.Id, out var cvf))
                    {
                        used = cvf.Sections.Any(cs => !cs.IsDeleted && string.Equals((cs.Key ?? string.Empty).Trim(), secKey, StringComparison.OrdinalIgnoreCase));
                    }
                    else
                    {
                        var secVis = FormSectionDto.ExtractSectionVisibilityCondition(existingSec);
                        used = IsConditionApplicableToVariant(secVis, variant) &&
                               (existingSec.SectionFields.Count == 0 || existingSec.SectionFields.Any(sf => IsConditionApplicableToVariant(sf.VisibilityCondition, variant)));
                    }

                    if (used)
                    {
                        variantsUsingSection.Add(FormatVariantDisplayName(variant));
                    }
                }

                if (variantsUsingSection.Count > 0)
                {
                    var sample = string.Join(", ", variantsUsingSection.Take(4));
                    var suffix = variantsUsingSection.Count > 4 ? $" (+{variantsUsingSection.Count - 4} more)" : string.Empty;
                    return $"Cannot delete section '{existingSec.Title}' from All Sections because it is currently used by {variantsUsingSection.Count} Service Variant(s): {sample}{suffix}. Remove it from those Service Variants first.";
                }
            }

            foreach (var sf in existingSec.SectionFields)
            {
                if (sf.FieldId == Guid.Empty || incomingFieldIds.Contains(sf.FieldId))
                {
                    continue;
                }

                if (string.Equals(sf.Field?.FieldType, "divider", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var variantsUsingField = new List<string>();
                foreach (var variant in activeVariants)
                {
                    bool used;
                    if (customizedByVariantId.TryGetValue(variant.Id, out var cvf))
                    {
                        used = cvf.Sections
                            .Where(cs => !cs.IsDeleted)
                            .SelectMany(cs => cs.SectionFields)
                            .Any(csf => csf.FieldId == sf.FieldId);
                    }
                    else
                    {
                        used = IsConditionApplicableToVariant(sf.VisibilityCondition, variant);
                    }

                    if (used)
                    {
                        variantsUsingField.Add(FormatVariantDisplayName(variant));
                    }
                }

                if (variantsUsingField.Count > 0)
                {
                    var fieldLabel = !string.IsNullOrWhiteSpace(sf.Field?.Label) ? sf.Field!.Label : sf.FieldId.ToString();
                    var sample = string.Join(", ", variantsUsingField.Take(4));
                    var suffix = variantsUsingField.Count > 4 ? $" (+{variantsUsingField.Count - 4} more)" : string.Empty;
                    return $"Cannot delete field '{fieldLabel}' from All Sections because it is currently used by {variantsUsingField.Count} Service Variant(s): {sample}{suffix}. Remove it from all Service Variants first.";
                }
            }
        }

        return null;
    }

    public async Task<List<Field>> GetFieldsByIdsAsync(IEnumerable<Guid> fieldIds, CancellationToken cancellationToken = default)
    {
        var idList = fieldIds.Where(id => id != Guid.Empty).Distinct().ToList();
        if (idList.Count == 0)
        {
            return new List<Field>();
        }

        return await _context.Fields
            .IgnoreQueryFilters()
            .Where(f => idList.Contains(f.Id))
            .ToListAsync(cancellationToken);
    }

    public async Task AddAsync(Form form, CancellationToken cancellationToken = default)
    {
        await _context.Forms.AddAsync(form, cancellationToken);
    }

    public void Update(Form form)
    {
        var entry = _context.Entry(form);
        if (entry.State == EntityState.Detached)
        {
            _context.Forms.Update(form);
        }
    }

    public void Delete(Form form)
    {
        _context.Forms.Remove(form);
    }

    public async Task<Form> SaveFormStructureAsync(
        Guid formId,
        Guid serviceId,
        string version,
        bool categorySelectionRequired,
        List<FormSectionDto> incomingSections,
        string? name = null,
        bool? isActive = null,
        string? key = null,
        Guid? serviceVariantId = null,
        Guid? baseFormId = null,
        CancellationToken cancellationToken = default)
    {
        var groupIds = GetCanonicalServiceGroupIds(serviceId);

        // 1. Get or Create Form
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .FirstOrDefaultAsync(f => f.Id == formId, cancellationToken);

        if (form == null)
        {
            bool shouldBeActive;
            if (isActive.HasValue)
            {
                shouldBeActive = isActive.Value;
            }
            else if (serviceVariantId.HasValue && serviceVariantId.Value != Guid.Empty)
            {
                shouldBeActive = !await _context.Forms.AnyAsync(f =>
                    f.ServiceVariantId == serviceVariantId.Value &&
                    !f.IsDeleted &&
                    f.IsActive, cancellationToken);
            }
            else
            {
                shouldBeActive = !await _context.Forms.AnyAsync(f =>
                    groupIds.Contains(f.ServiceId) &&
                    f.ServiceVariantId == null &&
                    !f.IsDeleted &&
                    f.IsActive, cancellationToken);
            }

            var fallbackKey = !string.IsNullOrWhiteSpace(key)
                ? key.Trim()
                : (serviceVariantId.HasValue ? $"var_{serviceVariantId.Value}" : $"form_{formId}");

            form = new Form
            {
                Id = formId,
                ServiceId = serviceId,
                Key = fallbackKey,
                ServiceVariantId = serviceVariantId,
                BaseFormId = serviceVariantId.HasValue ? baseFormId : null,
                Name = name,
                IsActive = shouldBeActive,
                Version = string.IsNullOrWhiteSpace(version) ? "1.0" : version,
                CategorySelectionRequired = categorySelectionRequired,
                CreatedAt = DateTime.UtcNow,
                LastModifiedAt = DateTime.UtcNow
            };
            await _context.Forms.AddAsync(form, cancellationToken);
            await _context.SaveChangesAsync(cancellationToken);
        }
        else
        {
            form.ServiceId = serviceId;
            if (!string.IsNullOrWhiteSpace(key))
            {
                form.Key = key.Trim();
            }
            if (serviceVariantId.HasValue)
            {
                form.ServiceVariantId = serviceVariantId.Value;
                if (baseFormId.HasValue)
                {
                    form.BaseFormId = baseFormId.Value;
                }
            }
            else
            {
                form.ServiceVariantId = null;
                form.BaseFormId = null;
            }
            if (!string.IsNullOrWhiteSpace(name))
            {
                form.Name = name;
            }
            if (isActive.HasValue)
            {
                form.IsActive = isActive.Value;
            }
            form.Version = string.IsNullOrWhiteSpace(version) ? "1.0" : version;
            form.CategorySelectionRequired = categorySelectionRequired;
            form.IsDeleted = false;
            form.LastModifiedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync(cancellationToken);
        }

        // Enforce Strict Single-Active Version per Base Form or per Service Variant
        if (form.IsActive)
        {
            await DeactivateOtherActiveFormsInScopeAsync(form, cancellationToken);
        }

        // Determine shared Field IDs that MUST be protected from direct global mutation:
        // 1. When saving a Variant Form: protect any FieldId referenced by ANY other non-deleted form
        //    (Base Forms, sibling variants — including fields removed from Master and retained by siblings —
        //    cross-service forms, or an active version of this same variant when editing a draft).
        // 2. When saving an inactive Base Form draft: protect any FieldId referenced by any other active
        //    non-deleted form so draft imports/edits never mutate live shared Field rows until activation.
        var protectedSharedFieldIds = new HashSet<Guid>();
        string? activeVariantOverrideKey = null;
        if (form.ServiceVariantId.HasValue && form.ServiceVariantId.Value != Guid.Empty)
        {
            var variantEntity = await _context.ServiceVariants
                .IgnoreQueryFilters()
                .Include(v => v.Service)
                .FirstOrDefaultAsync(v => v.Id == form.ServiceVariantId.Value, cancellationToken);
            // Key overrides strictly by ServiceVariant.Id (GUID) so identically named variants across
            // sibling services (e.g. NTC 1-21 Certificates/Permits/Licenses or NTC 1-18 Equipment/Mobile Phone)
            // remain 100% isolated.
            activeVariantOverrideKey = (variantEntity?.Id ?? form.ServiceVariantId.Value).ToString();

            var sharedFieldList = await _context.FormSections
                .IgnoreQueryFilters()
                .Where(s => !s.IsDeleted && s.Form != null && !s.Form.IsDeleted &&
                            s.FormId != form.Id &&
                            (s.Form.ServiceVariantId == null ||
                             s.Form.ServiceVariantId != form.ServiceVariantId ||
                             s.Form.IsActive))
                .SelectMany(s => s.SectionFields.Select(sf => sf.FieldId))
                .Distinct()
                .ToListAsync(cancellationToken);

            protectedSharedFieldIds = sharedFieldList.ToHashSet();
        }
        else if (!form.IsActive)
        {
            var liveFieldList = await _context.FormSections
                .IgnoreQueryFilters()
                .Where(s => !s.IsDeleted && s.Form != null && !s.Form.IsDeleted &&
                            s.FormId != form.Id && s.Form.IsActive)
                .SelectMany(s => s.SectionFields.Select(sf => sf.FieldId))
                .Distinct()
                .ToListAsync(cancellationToken);

            protectedSharedFieldIds = liveFieldList.ToHashSet();
        }

        // Heal conditional branch items accidentally tagged with Master-Pool-only `variants: ["__NONE__"]`
        // when their parent dropdown is active or they reside inside an active conditional branch section.
        BranchConditionHelper.HealIncomingBranchConditionsOnSave(incomingSections);

        // 2. Upsert Fields with deterministic, globally unique FieldKey enforcement (3-phase allocation)
        var sectionKeyByFieldId = new Dictionary<Guid, string>();
        foreach (var sec in incomingSections ?? new List<FormSectionDto>())
        {
            if (sec?.Fields == null) continue;
            foreach (var f in sec.Fields)
            {
                if (f != null && f.FieldId != Guid.Empty && !sectionKeyByFieldId.ContainsKey(f.FieldId))
                {
                    sectionKeyByFieldId[f.FieldId] = sec.Key ?? string.Empty;
                }
            }
        }

        var allFieldDtos = (incomingSections ?? new List<FormSectionDto>())
            .SelectMany(s => s.Fields ?? new List<FormFieldDto>())
            .Where(f => f.FieldId != Guid.Empty)
            .GroupBy(f => f.FieldId)
            .Select(g => g.First())
            .ToList();

        var fieldIds = allFieldDtos.Select(f => f.FieldId).ToList();
        var existingFields = await _context.Fields
            .IgnoreQueryFilters()
            .Where(f => fieldIds.Contains(f.Id))
            .ToDictionaryAsync(f => f.Id, cancellationToken);

        // Load all active FieldKeys across the DB to prevent any global key conflict
        var activeDbKeyRows = await _context.Fields
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(f => !f.IsDeleted && f.FieldKey != "")
            .Select(f => new { f.Id, f.FieldKey })
            .ToListAsync(cancellationToken);

        var activeKeyToFieldId = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        var usedKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var row in activeDbKeyRows)
        {
            var norm = row.FieldKey.Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(norm)) continue;
            usedKeys.Add(norm);
            if (!activeKeyToFieldId.ContainsKey(norm))
            {
                activeKeyToFieldId[norm] = row.Id;
            }
        }

        var fieldIdToKeyMap = new Dictionary<Guid, string>();
        var fieldKeyRenames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var isProtectedByFieldId = new Dictionary<Guid, bool>();

        foreach (var fDto in allFieldDtos)
        {
            bool isProtected = existingFields.ContainsKey(fDto.FieldId) &&
                               protectedSharedFieldIds.Contains(fDto.FieldId);
            isProtectedByFieldId[fDto.FieldId] = isProtected;
        }

        // Phase A.1: Release old keys of non-protected existing fields being explicitly renamed in this batch
        // so two fields in the same form can cleanly swap keys (A: k1->k2, B: k2->k1).
        foreach (var fDto in allFieldDtos)
        {
            if (isProtectedByFieldId[fDto.FieldId]) continue;
            if (!existingFields.TryGetValue(fDto.FieldId, out var existingField)) continue;
            var requestedKeyRaw = (fDto.FieldKey ?? string.Empty).Trim();
            var previousKey = (existingField.FieldKey ?? string.Empty).Trim().ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(requestedKeyRaw) &&
                !string.IsNullOrWhiteSpace(previousKey) &&
                !string.Equals(previousKey, requestedKeyRaw.ToLowerInvariant(), StringComparison.OrdinalIgnoreCase))
            {
                if (activeKeyToFieldId.TryGetValue(previousKey, out var currentOwner) && currentOwner == fDto.FieldId)
                {
                    activeKeyToFieldId.Remove(previousKey);
                    usedKeys.Remove(previousKey);
                }
            }
        }

        // Phase A.2: Validate & claim all explicit requested keys BEFORE any auto-generation runs
        foreach (var fDto in allFieldDtos)
        {
            if (isProtectedByFieldId[fDto.FieldId]) continue;
            var requestedKeyRaw = (fDto.FieldKey ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(requestedKeyRaw)) continue;

            var desiredKey = requestedKeyRaw.ToLowerInvariant();
            if (!FieldKeyHelper.IsValid(desiredKey))
            {
                throw new InvalidOperationException(
                    $"Field key '{requestedKeyRaw}' is invalid. Use lowercase snake_case (letters, numbers, underscores; starting with a letter).");
            }
            if (activeKeyToFieldId.TryGetValue(desiredKey, out var ownerId) && ownerId != fDto.FieldId)
            {
                throw new InvalidOperationException(
                    $"Field key '{desiredKey}' is already used by another field. Choose a unique key.");
            }

            if (existingFields.TryGetValue(fDto.FieldId, out var existingField))
            {
                var previousKey = (existingField.FieldKey ?? string.Empty).Trim();
                if (!string.IsNullOrWhiteSpace(previousKey) &&
                    !string.Equals(previousKey, desiredKey, StringComparison.OrdinalIgnoreCase))
                {
                    fieldKeyRenames[previousKey] = desiredKey;
                }
            }

            fieldIdToKeyMap[fDto.FieldId] = desiredKey;
            activeKeyToFieldId[desiredKey] = fDto.FieldId;
            usedKeys.Add(desiredKey);
        }

        // Phase B: Reserve surviving valid keys for protected fields and existing fields with blank requested keys
        // (guarding against soft-deleted restoration whose old key was since claimed by another active field).
        foreach (var fDto in allFieldDtos)
        {
            if (fieldIdToKeyMap.ContainsKey(fDto.FieldId)) continue;
            if (!existingFields.TryGetValue(fDto.FieldId, out var existingField)) continue;

            var previousKey = (existingField.FieldKey ?? string.Empty).Trim().ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(previousKey) &&
                (!activeKeyToFieldId.TryGetValue(previousKey, out var ownerId) || ownerId == fDto.FieldId))
            {
                fieldIdToKeyMap[fDto.FieldId] = previousKey;
                activeKeyToFieldId[previousKey] = fDto.FieldId;
                usedKeys.Add(previousKey);
            }
        }

        // Phase C: Auto-generate unique keys for remaining fields (brand-new without key, or restored/empty existing)
        foreach (var fDto in allFieldDtos)
        {
            if (fieldIdToKeyMap.ContainsKey(fDto.FieldId)) continue;
            sectionKeyByFieldId.TryGetValue(fDto.FieldId, out var secKey);
            var generatedKey = FieldKeyHelper.GenerateUnique(fDto.Label, secKey, usedKeys);
            fieldIdToKeyMap[fDto.FieldId] = generatedKey;
            activeKeyToFieldId[generatedKey] = fDto.FieldId;
            usedKeys.Add(generatedKey);
        }

        // Run a second pass after server-side FieldKey assignment so brand-new branch parents are also healed.
        BranchConditionHelper.HealIncomingBranchConditionsOnSave(incomingSections, fieldIdToKeyMap);

        var renameLookup = fieldKeyRenames.Count > 0 ? fieldKeyRenames : null;

        // Apply resolved keys and isolated/direct metadata updates to Field entities
        foreach (var fDto in allFieldDtos)
        {
            var resolvedKey = fieldIdToKeyMap[fDto.FieldId];
            var normalizedIncomingRules = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                fDto.ValidationRules,
                fieldIdToKeyMap,
                renameLookup);

            if (existingFields.TryGetValue(fDto.FieldId, out var existingField))
            {
                bool isProtected = isProtectedByFieldId[fDto.FieldId];
                existingField.FieldKey = resolvedKey;

                if (!isProtected)
                {
                    existingField.Label = fDto.Label ?? string.Empty;
                    existingField.FieldType = fDto.Type ?? "text";
                    // Preserve any pending draft "::form::" overrides when editing an active Base Form
                    existingField.ValidationRules = PreserveDraftFormOverridesInValidationRules(
                        existingField.ValidationRules,
                        normalizedIncomingRules);
                }
                else
                {
                    string? overrideKey = null;
                    if (form.ServiceVariantId.HasValue && !string.IsNullOrWhiteSpace(activeVariantOverrideKey))
                    {
                        overrideKey = form.IsActive
                            ? activeVariantOverrideKey!
                            : $"{activeVariantOverrideKey}::form::{form.Id}";
                    }
                    else if (!form.ServiceVariantId.HasValue && !form.IsActive)
                    {
                        overrideKey = $"__base__::form::{form.Id}";
                    }

                    if (!string.IsNullOrWhiteSpace(overrideKey))
                    {
                        var dtoForDiff = new FormFieldDto
                        {
                            FieldId = fDto.FieldId,
                            FieldKey = resolvedKey,
                            Label = fDto.Label,
                            Type = fDto.Type,
                            IsRequired = fDto.IsRequired,
                            OrderIndex = fDto.OrderIndex,
                            ValidationRules = normalizedIncomingRules,
                            VisibilityCondition = fDto.VisibilityCondition
                        };
                        existingField.ValidationRules = MergeVariantFieldDtoDiffIntoValidationRules(
                            existingField,
                            dtoForDiff,
                            overrideKey);
                    }
                }
                existingField.IsDeleted = false;
                existingField.LastModifiedAt = DateTime.UtcNow;
            }
            else
            {
                var newField = new Field
                {
                    Id = fDto.FieldId,
                    FieldKey = resolvedKey,
                    Label = fDto.Label ?? string.Empty,
                    FieldType = fDto.Type ?? "text",
                    ValidationRules = normalizedIncomingRules,
                    IsDeleted = false,
                    CreatedAt = DateTime.UtcNow,
                    LastModifiedAt = DateTime.UtcNow
                };
                await _context.Fields.AddAsync(newField, cancellationToken);
                existingFields[newField.Id] = newField;
            }
        }

        // Canonicalize all rule references on touched fields from fieldId -> fieldKey
        foreach (var existingField in existingFields.Values)
        {
            var rewritten = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                existingField.ValidationRules,
                fieldIdToKeyMap,
                renameLookup);
            if (!string.Equals(rewritten, existingField.ValidationRules, StringComparison.Ordinal))
            {
                existingField.ValidationRules = rewritten;
            }
        }

        await _context.SaveChangesAsync(cancellationToken);

        // Cascade FieldKey renames to ALL remaining persisted references across other forms & fee rules
        if (renameLookup != null && renameLookup.Count > 0)
        {
            var touchedFieldIds = existingFields.Keys.ToHashSet();
            var otherFields = await _context.Fields
                .IgnoreQueryFilters()
                .Where(f => !touchedFieldIds.Contains(f.Id) && f.ValidationRules != null && f.ValidationRules != "")
                .ToListAsync(cancellationToken);
            foreach (var of in otherFields)
            {
                var rewritten = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                    of.ValidationRules,
                    fieldIdToKeyMap,
                    renameLookup);
                if (!string.Equals(rewritten, of.ValidationRules, StringComparison.Ordinal))
                {
                    of.ValidationRules = rewritten;
                    of.LastModifiedAt = DateTime.UtcNow;
                }
            }

            var otherSections = await _context.FormSections
                .IgnoreQueryFilters()
                .Where(s => s.FormId != form.Id && s.MetadataJson != null && s.MetadataJson != "")
                .ToListAsync(cancellationToken);
            foreach (var os in otherSections)
            {
                var rewritten = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                    os.MetadataJson,
                    fieldIdToKeyMap,
                    renameLookup);
                if (!string.Equals(rewritten, os.MetadataJson, StringComparison.Ordinal))
                {
                    os.MetadataJson = rewritten;
                    os.LastModifiedAt = DateTime.UtcNow;
                }
            }

            var otherSectionFields = await _context.SectionFields
                .IgnoreQueryFilters()
                .Where(sf => sf.FormSection != null && sf.FormSection.FormId != form.Id &&
                             sf.VisibilityCondition != null && sf.VisibilityCondition != "")
                .ToListAsync(cancellationToken);
            foreach (var osf in otherSectionFields)
            {
                var rewritten = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                    osf.VisibilityCondition,
                    fieldIdToKeyMap,
                    renameLookup);
                if (!string.Equals(rewritten, osf.VisibilityCondition, StringComparison.Ordinal))
                {
                    osf.VisibilityCondition = rewritten;
                }
            }

            var compRules = await _context.ServiceVariantComputationRules
                .Where(r => !r.IsDeleted && r.ConditionsJson != null && r.ConditionsJson != "")
                .ToListAsync(cancellationToken);
            foreach (var rule in compRules)
            {
                var rewritten = FieldRuleReferenceHelper.RewriteComputationRuleConditionFieldKeys(
                    rule.ConditionsJson,
                    renameLookup);
                if (!string.Equals(rewritten, rule.ConditionsJson, StringComparison.Ordinal))
                {
                    rule.ConditionsJson = rewritten;
                    rule.LastModifiedAt = DateTime.UtcNow;
                }
            }

            await _context.SaveChangesAsync(cancellationToken);
        }

        // 3. Upsert FormSections
        var existingSections = await _context.FormSections
            .IgnoreQueryFilters()
            .Where(s => s.FormId == form.Id)
            .ToListAsync(cancellationToken);

        var existingSectionsByKey = existingSections
            .GroupBy(s => FieldKeyHelper.Normalize(s.Key, "section"), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var existingSectionsByNormTitle = existingSections
            .Where(s => !string.IsNullOrWhiteSpace(s.Title))
            .GroupBy(s => NormalizeAlphaNum(s.Title), StringComparer.OrdinalIgnoreCase)
            .Where(g => !string.IsNullOrEmpty(g.Key))
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var usedSectionKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var usedExistingSectionIds = new HashSet<Guid>();
        var targetSections = new List<FormSection>();

        int secIndex = 0;
        foreach (var secDto in incomingSections ?? new List<FormSectionDto>())
        {
            var rawKey = FieldKeyHelper.Normalize(
                string.IsNullOrWhiteSpace(secDto.Key) ? secDto.Title : secDto.Key,
                $"section_{secIndex + 1}");

            var uniqueKey = rawKey;
            int suffix = 1;
            while (usedSectionKeys.Contains(uniqueKey))
            {
                suffix++;
                uniqueKey = $"{rawKey}_{suffix}";
            }
            usedSectionKeys.Add(uniqueKey);

            var normTitle = NormalizeAlphaNum(secDto.Title);
            var rawSecVis = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                secDto.VisibilityCondition,
                fieldIdToKeyMap,
                renameLookup);
            var rawSecMeta = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                secDto.MetadataJson,
                fieldIdToKeyMap,
                renameLookup);
            var normalizedSecMeta = FormSectionDto.BuildNormalizedMetadataJson(rawSecMeta, rawSecVis);
            bool incomingHasMeta = !string.IsNullOrWhiteSpace(normalizedSecMeta);
            if (!existingSectionsByKey.TryGetValue(uniqueKey, out var existingSec) ||
                usedExistingSectionIds.Contains(existingSec.Id))
            {
                existingSec = null;
                if (!incomingHasMeta &&
                    !string.IsNullOrEmpty(normTitle) &&
                    existingSectionsByNormTitle.TryGetValue(normTitle, out var byTitle) &&
                    !usedExistingSectionIds.Contains(byTitle.Id) &&
                    !HasDistinctSectionMetadataOrCondition(byTitle))
                {
                    existingSec = byTitle;
                }
            }

            if (existingSec != null)
            {
                usedExistingSectionIds.Add(existingSec.Id);
                existingSec.Key = uniqueKey;
                existingSec.Title = string.IsNullOrWhiteSpace(secDto.Title) ? $"Section {secIndex + 1}" : secDto.Title.Trim();
                existingSec.OrderIndex = secIndex;
                existingSec.MetadataJson = normalizedSecMeta;
                existingSec.IsDeleted = false;
                existingSec.LastModifiedAt = DateTime.UtcNow;
                targetSections.Add(existingSec);
            }
            else
            {
                var newSec = new FormSection
                {
                    Id = Guid.NewGuid(),
                    FormId = form.Id,
                    Key = uniqueKey,
                    Title = string.IsNullOrWhiteSpace(secDto.Title) ? $"Section {secIndex + 1}" : secDto.Title.Trim(),
                    OrderIndex = secIndex,
                    MetadataJson = normalizedSecMeta,
                    IsDeleted = false,
                    CreatedAt = DateTime.UtcNow,
                    LastModifiedAt = DateTime.UtcNow
                };
                await _context.FormSections.AddAsync(newSec, cancellationToken);
                existingSectionsByKey[newSec.Key] = newSec;
                usedExistingSectionIds.Add(newSec.Id);
                targetSections.Add(newSec);
            }
            secIndex++;
        }

        // Remove obsolete sections
        var targetSectionIds = targetSections.Select(s => s.Id).ToHashSet();
        var obsoleteSections = existingSections.Where(s => !targetSectionIds.Contains(s.Id)).ToList();
        if (obsoleteSections.Count > 0)
        {
            var obsoleteSecIds = obsoleteSections.Select(s => s.Id).ToList();
            var obsoleteSf = await _context.SectionFields
                .Where(sf => obsoleteSecIds.Contains(sf.FormSectionId))
                .ToListAsync(cancellationToken);

            if (obsoleteSf.Count > 0)
            {
                _context.SectionFields.RemoveRange(obsoleteSf);
            }
            _context.FormSections.RemoveRange(obsoleteSections);
        }
        await _context.SaveChangesAsync(cancellationToken);

        foreach (var obsoleteSec in obsoleteSections)
        {
            form.Sections.Remove(obsoleteSec);
            _context.Entry(obsoleteSec).State = EntityState.Detached;
        }

        // 4. Refresh SectionFields for each section
        var allActiveSecIds = targetSections.Select(s => s.Id).ToList();
        var currentSectionFields = await _context.SectionFields
            .Where(sf => allActiveSecIds.Contains(sf.FormSectionId))
            .ToListAsync(cancellationToken);

        if (currentSectionFields.Count > 0)
        {
            _context.SectionFields.RemoveRange(currentSectionFields);
            await _context.SaveChangesAsync(cancellationToken);
        }

        secIndex = 0;
        var newSectionFields = new List<SectionField>();
        foreach (var secDto in incomingSections ?? new List<FormSectionDto>())
        {
            if (secIndex >= targetSections.Count) break;
            var sectionEntity = targetSections[secIndex];

            int fIdx = 0;
            var seenFieldIdsInSec = new HashSet<Guid>();
            foreach (var fDto in secDto.Fields ?? new List<FormFieldDto>())
            {
                if (fDto.FieldId == Guid.Empty || !seenFieldIdsInSec.Add(fDto.FieldId))
                {
                    continue;
                }

                var normalizedFieldVis = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                    fDto.VisibilityCondition,
                    fieldIdToKeyMap,
                    renameLookup);

                newSectionFields.Add(new SectionField
                {
                    FormSectionId = sectionEntity.Id,
                    FieldId = fDto.FieldId,
                    IsRequired = fDto.IsRequired,
                    OrderIndex = fIdx++,
                    VisibilityCondition = normalizedFieldVis
                });
            }
            secIndex++;
        }

        if (newSectionFields.Count > 0)
        {
            await _context.SectionFields.AddRangeAsync(newSectionFields, cancellationToken);
            await _context.SaveChangesAsync(cancellationToken);
        }

        // Return a fresh AsNoTracking projection without in-memory superset resurrection
        // so deleted Base Form fields stay deleted before SyncBaseFormToVariantFormsAsync runs (Row 74).
        return await GetByIdNoTrackingAsync(form.Id, includeSuperset: false, cancellationToken) ?? form;
    }

    public async Task<List<FormFieldKeyEntryDto>> GetAllActiveFieldKeysAsync(CancellationToken cancellationToken = default)
    {
        return await _context.Fields
            .AsNoTracking()
            .Where(f => !f.IsDeleted && f.FieldKey != "")
            .OrderBy(f => f.FieldKey)
            .Select(f => new FormFieldKeyEntryDto(f.Id, f.FieldKey, f.Label))
            .ToListAsync(cancellationToken);
    }

    private async Task DeactivateOtherActiveFormsInScopeAsync(Form activeForm, CancellationToken cancellationToken)
    {
        IQueryable<Form> otherActiveFormsQuery;

        if (activeForm.ServiceVariantId.HasValue && activeForm.ServiceVariantId.Value != Guid.Empty)
        {
            otherActiveFormsQuery = _context.Forms
                .IgnoreQueryFilters()
                .Where(f => f.ServiceVariantId == activeForm.ServiceVariantId.Value &&
                            f.Id != activeForm.Id &&
                            !f.IsDeleted &&
                            f.IsActive);
        }
        else if (activeForm.ServiceId != Guid.Empty)
        {
            var groupIds = GetCanonicalServiceGroupIds(activeForm.ServiceId);
            otherActiveFormsQuery = _context.Forms
                .IgnoreQueryFilters()
                .Where(f => groupIds.Contains(f.ServiceId) &&
                            f.ServiceVariantId == null &&
                            f.Id != activeForm.Id &&
                            !f.IsDeleted &&
                            f.IsActive);
        }
        else
        {
            return;
        }

        var otherActiveForms = await otherActiveFormsQuery.ToListAsync(cancellationToken);
        if (otherActiveForms.Count > 0)
        {
            foreach (var other in otherActiveForms)
            {
                other.IsActive = false;
                other.LastModifiedAt = DateTime.UtcNow;
            }
            await _context.SaveChangesAsync(cancellationToken);
        }
    }

    public async Task PromoteVariantDraftOverridesAsync(
        Form variantForm,
        ServiceVariant variant,
        CancellationToken cancellationToken = default)
    {
        var loadedForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted))
                .ThenInclude(s => s.SectionFields)
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == variantForm.Id, cancellationToken) ?? variantForm;

        var variantIdKey = variant.Id.ToString();
        var draftSuffix = $"::form::{loadedForm.Id}";
        bool anyUpdated = false;

        foreach (var sf in loadedForm.Sections.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields))
        {
            if (sf.Field == null || string.IsNullOrWhiteSpace(sf.Field.ValidationRules) ||
                !sf.Field.ValidationRules.Trim().StartsWith("{", StringComparison.Ordinal))
            {
                continue;
            }

            try
            {
                var obj = JsonNode.Parse(sf.Field.ValidationRules.Trim()) as JsonObject;
                if (obj?["variantOverrides"] is not JsonObject ovObj) continue;

                var draftKeys = ovObj
                    .Select(kvp => kvp.Key)
                    .Where(k => k.EndsWith(draftSuffix, StringComparison.OrdinalIgnoreCase))
                    .ToList();

                if (draftKeys.Count == 0) continue;

                var draftKey = draftKeys[0];
                var draftNode = ovObj[draftKey]?.DeepClone();
                foreach (var k in draftKeys) ovObj.Remove(k);

                if (draftNode != null)
                {
                    ovObj[variantIdKey] = draftNode;
                }
                obj["variantOverrides"] = ovObj;
                sf.Field.ValidationRules = obj.ToJsonString();
                anyUpdated = true;
            }
            catch
            {
                // ignore malformed JSON
            }
        }

        if (anyUpdated)
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
    }

    public async Task PromoteBaseFormDraftOverridesAsync(
        Form baseForm,
        CancellationToken cancellationToken = default)
    {
        var loadedForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted))
                .ThenInclude(s => s.SectionFields)
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == baseForm.Id, cancellationToken) ?? baseForm;

        var baseDraftKey = $"__base__::form::{loadedForm.Id}";
        bool anyUpdated = false;

        foreach (var sf in loadedForm.Sections.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields))
        {
            if (sf.Field == null || string.IsNullOrWhiteSpace(sf.Field.ValidationRules) ||
                !sf.Field.ValidationRules.Trim().StartsWith("{", StringComparison.Ordinal))
            {
                continue;
            }

            try
            {
                if (JsonNode.Parse(sf.Field.ValidationRules.Trim()) is not JsonObject obj) continue;
                if (obj["variantOverrides"] is not JsonObject ovObj) continue;

                string? matchedDraftKey = null;
                foreach (var kvp in ovObj)
                {
                    if (string.Equals(kvp.Key, baseDraftKey, StringComparison.OrdinalIgnoreCase))
                    {
                        matchedDraftKey = kvp.Key;
                        break;
                    }
                }
                if (matchedDraftKey == null) continue;

                if (ovObj[matchedDraftKey] is JsonObject draftOv)
                {
                    if (draftOv["label"] is JsonValue lblVal && lblVal.TryGetValue<string>(out var lbl) && !string.IsNullOrWhiteSpace(lbl))
                    {
                        sf.Field.Label = lbl;
                    }
                    if (draftOv["type"] is JsonValue typeVal && typeVal.TryGetValue<string>(out var fType) && !string.IsNullOrWhiteSpace(fType))
                    {
                        sf.Field.FieldType = fType;
                    }

                    foreach (var prop in draftOv)
                    {
                        if (string.Equals(prop.Key, "label", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(prop.Key, "type", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(prop.Key, "required", StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }
                        if (prop.Value != null)
                        {
                            obj[prop.Key] = prop.Value.DeepClone();
                        }
                    }
                }

                ovObj.Remove(matchedDraftKey);
                if (ovObj.Count == 0)
                {
                    obj.Remove("variantOverrides");
                }
                else
                {
                    obj["variantOverrides"] = ovObj;
                }

                sf.Field.ValidationRules = obj.ToJsonString();
                sf.Field.LastModifiedAt = DateTime.UtcNow;
                anyUpdated = true;
            }
            catch
            {
                // ignore malformed JSON
            }
        }

        if (anyUpdated)
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
    }

    private static string? PreserveDraftFormOverridesInValidationRules(
        string? existingValidationRules,
        string? incomingValidationRules)
    {
        if (string.IsNullOrWhiteSpace(existingValidationRules) ||
            !existingValidationRules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            return incomingValidationRules;
        }

        try
        {
            if (JsonNode.Parse(existingValidationRules.Trim()) is not JsonObject existingObj) return incomingValidationRules;
            if (existingObj["variantOverrides"] is not JsonObject existingOvs) return incomingValidationRules;

            var draftEntries = new List<KeyValuePair<string, JsonNode?>>();
            foreach (var kvp in existingOvs)
            {
                if (kvp.Key.Contains("::form::", StringComparison.OrdinalIgnoreCase) && kvp.Value != null)
                {
                    draftEntries.Add(new KeyValuePair<string, JsonNode?>(kvp.Key, kvp.Value.DeepClone()));
                }
            }
            if (draftEntries.Count == 0) return incomingValidationRules;

            var incomingObj = (!string.IsNullOrWhiteSpace(incomingValidationRules) && incomingValidationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(incomingValidationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
            var incomingOvs = incomingObj["variantOverrides"] as JsonObject ?? new JsonObject();
            foreach (var entry in draftEntries)
            {
                if (!incomingOvs.ContainsKey(entry.Key) && entry.Value != null)
                {
                    incomingOvs[entry.Key] = entry.Value;
                }
            }
            incomingObj["variantOverrides"] = incomingOvs;
            return incomingObj.ToJsonString();
        }
        catch
        {
            return incomingValidationRules;
        }
    }

    public async Task SyncVariantFormToBaseFormAsync(
        Form variantForm,
        ServiceVariant variant,
        IReadOnlySet<Guid>? previousVariantFieldIds = null,
        CancellationToken cancellationToken = default)
    {
        if (!variantForm.IsActive) return;

        var groupIds = GetCanonicalServiceGroupIds(variant.ServiceId);
        var canonicalId = ResolveCanonicalServiceId(variant.ServiceId);

        var baseForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId == null && !f.IsDeleted)
            .OrderByDescending(f => f.IsActive)
            .ThenByDescending(f => f.ServiceId == canonicalId)
            .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (baseForm == null) return;

        // Reload raw variant form sections & fields with incoming DTO values if needed
        var loadedVariantForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == variantForm.Id, cancellationToken) ?? variantForm;

        var variantDisplayName = FormatVariantDisplayName(variant);
        var variantIdStr = variant.Id.ToString();

        var baseSectionsList = baseForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex).ToList();
        var baseSectionsByKey = baseSectionsList
            .GroupBy(s => (s.Key ?? string.Empty).Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var baseSectionsByNormTitle = baseSectionsList
            .Where(s => !string.IsNullOrWhiteSpace(s.Title))
            .GroupBy(s => NormalizeAlphaNum(s.Title), StringComparer.OrdinalIgnoreCase)
            .Where(g => !string.IsNullOrEmpty(g.Key))
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var baseSfByFieldId = baseSectionsList
            .SelectMany(s => s.SectionFields)
            .GroupBy(sf => sf.FieldId)
            .ToDictionary(g => g.Key, g => g.First());

        var variantFieldIds = new HashSet<Guid>();
        bool anyChanges = false;

        // 1. Upsert newly added variant fields (and their enclosing section if needed) into Master Base Form
        //    without resurrecting fields/sections that were intentionally deleted from Master earlier.
        int prevMatchedBaseSecIdx = -1;
        foreach (var vSec in loadedVariantForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
        {
            var secKey = string.IsNullOrWhiteSpace(vSec.Key) ? "general" : vSec.Key.Trim();
            var normSecTitle = NormalizeAlphaNum(vSec.Title);
            bool vSecHasMeta = HasDistinctSectionMetadataOrCondition(vSec);

            FormSection? baseSec = null;
            if (baseSectionsByKey.TryGetValue(secKey, out var matchedByKey))
            {
                baseSec = matchedByKey;
            }
            else if (!vSecHasMeta &&
                     !string.IsNullOrEmpty(normSecTitle) &&
                     baseSectionsByNormTitle.TryGetValue(normSecTitle, out var matchedByTitle) &&
                     !HasDistinctSectionMetadataOrCondition(matchedByTitle))
            {
                baseSec = matchedByTitle;
            }

            // Only create a missing section in Master if this variant actually contains at least one newly created field in it
            bool sectionHasAnyNewFieldForMaster = vSec.SectionFields.Any(vsf =>
                vsf.FieldId != Guid.Empty &&
                !baseSfByFieldId.ContainsKey(vsf.FieldId) &&
                (previousVariantFieldIds == null || !previousVariantFieldIds.Contains(vsf.FieldId)));

            if (baseSec == null && sectionHasAnyNewFieldForMaster)
            {
                int insertAt = prevMatchedBaseSecIdx >= 0 && prevMatchedBaseSecIdx + 1 <= baseSectionsList.Count
                    ? prevMatchedBaseSecIdx + 1
                    : baseSectionsList.Count;

                baseSec = new FormSection
                {
                    Id = Guid.NewGuid(),
                    FormId = baseForm.Id,
                    Key = secKey,
                    Title = vSec.Title,
                    OrderIndex = insertAt,
                    MetadataJson = vSec.MetadataJson,
                    IsDeleted = false,
                    CreatedAt = DateTime.UtcNow,
                    LastModifiedAt = DateTime.UtcNow,
                    SectionFields = new List<SectionField>()
                };
                await _context.FormSections.AddAsync(baseSec, cancellationToken);
                baseSectionsList.Insert(insertAt, baseSec);
                for (int i = 0; i < baseSectionsList.Count; i++)
                {
                    baseSectionsList[i].OrderIndex = i;
                }
                baseSectionsByKey[secKey] = baseSec;
                if (!vSecHasMeta && !string.IsNullOrEmpty(normSecTitle) && !baseSectionsByNormTitle.ContainsKey(normSecTitle))
                {
                    baseSectionsByNormTitle[normSecTitle] = baseSec;
                }
                prevMatchedBaseSecIdx = insertAt;
                anyChanges = true;
            }
            else if (baseSec != null)
            {
                prevMatchedBaseSecIdx = baseSectionsList.IndexOf(baseSec);
            }

            var orderedBaseSfs = baseSec?.SectionFields.OrderBy(x => x.OrderIndex).ToList() ?? new List<SectionField>();
            Guid? predecessorFieldId = null;

            foreach (var vsf in vSec.SectionFields.OrderBy(x => x.OrderIndex))
            {
                if (vsf.FieldId == Guid.Empty) continue;

                baseSfByFieldId.TryGetValue(vsf.FieldId, out var existingBaseSf);
                variantFieldIds.Add(existingBaseSf?.FieldId ?? vsf.FieldId);

                if (existingBaseSf == null)
                {
                    // Skip fields that were already on this variant prior to this save (they were deleted from Master earlier)
                    bool isNewlyCreatedInVariant = previousVariantFieldIds == null || !previousVariantFieldIds.Contains(vsf.FieldId);
                    if (!isNewlyCreatedInVariant || baseSec == null)
                    {
                        predecessorFieldId = vsf.FieldId;
                        continue;
                    }

                    // Brand-new field added inside customized Service Variant -> reflect in Master Base Form ("All Sections & Fields")!
                    // Scoped strictly by ServiceVariant.Id (GUID) on SectionField.VisibilityCondition (never mutating shared Field.ValidationRules)
                    // so sibling variants reusing this field from Master never inherit stale variant-only conditions.
                    var scopedCond = UpsertVariantInclusionInCondition(vsf.VisibilityCondition, variantIdStr);

                    int insertSfIdx = orderedBaseSfs.Count;
                    if (predecessorFieldId.HasValue)
                    {
                        int predIdx = orderedBaseSfs.FindIndex(x => x.FieldId == predecessorFieldId.Value);
                        if (predIdx >= 0) insertSfIdx = predIdx + 1;
                    }

                    var addedBaseSf = new SectionField
                    {
                        FormSectionId = baseSec.Id,
                        FieldId = vsf.FieldId,
                        Field = vsf.Field,
                        IsRequired = vsf.IsRequired,
                        OrderIndex = insertSfIdx,
                        VisibilityCondition = scopedCond
                    };
                    await _context.SectionFields.AddAsync(addedBaseSf, cancellationToken);
                    orderedBaseSfs.Insert(insertSfIdx, addedBaseSf);
                    for (int i = 0; i < orderedBaseSfs.Count; i++)
                    {
                        orderedBaseSfs[i].OrderIndex = i;
                    }
                    baseSfByFieldId[vsf.FieldId] = addedBaseSf;
                    anyChanges = true;
                }
                else
                {
                    // Ensure not excluded for this variant if re-included (e.g. added/restored from Master Fields picker)
                    var cleanedCond = RemoveVariantExclusionFromCondition(existingBaseSf.VisibilityCondition, variant, variantIdStr);
                    if (cleanedCond != existingBaseSf.VisibilityCondition)
                    {
                        existingBaseSf.VisibilityCondition = cleanedCond;
                        anyChanges = true;
                    }

                    // Record required override under ServiceVariant.Id (GUID) if different from Base Form
                    if (existingBaseSf.IsRequired != vsf.IsRequired && existingBaseSf.Field != null)
                    {
                        existingBaseSf.Field.ValidationRules = UpsertVariantOverrideInValidationRules(
                            existingBaseSf.Field.ValidationRules,
                            variantIdStr,
                            labelOverride: null,
                            requiredOverride: vsf.IsRequired);
                        anyChanges = true;
                    }
                }

                predecessorFieldId = vsf.FieldId;
            }
        }

        // 2. Mark Base Form fields omitted from variantForm as excluded strictly for this ServiceVariant.Id (without deleting from Master)
        foreach (var bsf in baseSfByFieldId.Values)
        {
            if (variantFieldIds.Contains(bsf.FieldId)) continue;
            if (string.Equals(bsf.Field?.FieldType, "divider", StringComparison.OrdinalIgnoreCase)) continue;

            if (IsConditionApplicableToVariant(bsf.VisibilityCondition, variant))
            {
                var updatedCond = AddVariantExclusionToCondition(bsf.VisibilityCondition, variant, variantIdStr);
                if (updatedCond != bsf.VisibilityCondition)
                {
                    // Store per-variant exclusion strictly on SectionField.VisibilityCondition;
                    // never mutate the shared Field.ValidationRules row across forms/services (Row 74).
                    bsf.VisibilityCondition = updatedCond;
                    anyChanges = true;
                }
            }
        }

        if (anyChanges)
        {
            baseForm.LastModifiedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync(cancellationToken);
        }
    }

    public async Task PropagateVariantSharedFieldEditsAsync(
        Form variantForm,
        ServiceVariant sourceVariant,
        List<FormSectionDto> incomingSections,
        IReadOnlySet<Guid>? changedFieldIds = null,
        CancellationToken cancellationToken = default)
    {
        if (!variantForm.IsActive || incomingSections == null || incomingSections.Count == 0)
        {
            return;
        }

        var groupIds = GetCanonicalServiceGroupIds(sourceVariant.ServiceId);
        var canonicalId = ResolveCanonicalServiceId(sourceVariant.ServiceId);

        var baseForm = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId == null && !f.IsDeleted)
            .OrderByDescending(f => f.IsActive)
            .ThenByDescending(f => f.ServiceId == canonicalId)
            .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        var siblingVariantForms = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted))
                .ThenInclude(s => s.SectionFields)
                    .ThenInclude(sf => sf.Field)
            .Where(f => groupIds.Contains(f.ServiceId) &&
                        f.ServiceVariantId.HasValue &&
                        f.Id != variantForm.Id &&
                        f.IsActive &&
                        !f.IsDeleted)
            .ToListAsync(cancellationToken);

        var baseSfByFieldId = baseForm != null
            ? baseForm.Sections
                .Where(s => !s.IsDeleted)
                .SelectMany(s => s.SectionFields)
                .GroupBy(sf => sf.FieldId)
                .ToDictionary(g => g.Key, g => g.First())
            : new Dictionary<Guid, SectionField>();

        var siblingFieldById = siblingVariantForms
            .SelectMany(vf => vf.Sections.Where(s => !s.IsDeleted))
            .SelectMany(s => s.SectionFields)
            .Where(sf => sf.Field != null)
            .GroupBy(sf => sf.FieldId)
            .ToDictionary(g => g.Key, g => g.First().Field!);

        var incomingDtoByFieldId = incomingSections
            .SelectMany(s => s.Fields ?? new List<FormFieldDto>())
            .Where(f => f != null && f.FieldId != Guid.Empty)
            .GroupBy(f => f.FieldId)
            .ToDictionary(g => g.Key, g => g.First());

        var propagatedRequiredByFieldId = new Dictionary<Guid, bool>();
        bool anyChanges = false;
        bool baseChanged = false;

        foreach (var kvp in incomingDtoByFieldId)
        {
            var fieldId = kvp.Key;
            var dto = kvp.Value;

            // Only propagate fields that were actually edited in this save (never clobber untouched fields
            // or older variant-local overrides on unrelated fields).
            if (changedFieldIds != null && !changedFieldIds.Contains(fieldId))
            {
                continue;
            }

            baseSfByFieldId.TryGetValue(fieldId, out var baseSf);
            var sharedField = baseSf?.Field ?? (siblingFieldById.TryGetValue(fieldId, out var sibField) ? sibField : null);
            if (sharedField == null)
            {
                continue;
            }

            var incomingLabel = (dto.Label ?? string.Empty).Trim();
            var baseLabel = (sharedField.Label ?? string.Empty).Trim();
            var incomingType = (dto.Type ?? string.Empty).Trim();
            var baseType = (sharedField.FieldType ?? string.Empty).Trim();

            bool labelChanged = !string.IsNullOrEmpty(incomingLabel) &&
                                !string.Equals(incomingLabel, baseLabel, StringComparison.Ordinal);
            bool typeChanged = !string.IsNullOrEmpty(incomingType) &&
                               !string.Equals(incomingType, baseType, StringComparison.OrdinalIgnoreCase);
            bool requiredChanged = baseSf != null ? baseSf.IsRequired != dto.IsRequired : true;

            var mergedRules = MergePropagatedValidationRules(
                sharedField.ValidationRules,
                dto.ValidationRules,
                out bool contentRulesChanged);

            if (!labelChanged && !typeChanged && !requiredChanged && !contentRulesChanged)
            {
                continue;
            }

            if (labelChanged)
            {
                sharedField.Label = incomingLabel;
            }
            if (typeChanged)
            {
                sharedField.FieldType = incomingType;
            }
            if (mergedRules != null)
            {
                sharedField.ValidationRules = PreserveDraftFormOverridesInValidationRules(
                    sharedField.ValidationRules,
                    mergedRules);
            }
            else if (!string.IsNullOrWhiteSpace(sharedField.ValidationRules))
            {
                sharedField.ValidationRules = PreserveDraftFormOverridesInValidationRules(
                    sharedField.ValidationRules,
                    ClearVariantOverridesInValidationRules(sharedField.ValidationRules));
            }

            if (baseSf != null)
            {
                baseSf.IsRequired = dto.IsRequired;
                baseChanged = true;
            }
            sharedField.LastModifiedAt = DateTime.UtcNow;
            propagatedRequiredByFieldId[fieldId] = dto.IsRequired;
            anyChanges = true;
        }

        if (propagatedRequiredByFieldId.Count > 0)
        {
            // Propagate IsRequired updates ONLY to active sibling customized variants that ALREADY contain
            // the edited FieldId. Variants where the field was removed stay untouched and never get it re-added.
            foreach (var sibling in siblingVariantForms)
            {
                bool siblingChanged = false;
                foreach (var sf in sibling.Sections.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields))
                {
                    if (propagatedRequiredByFieldId.TryGetValue(sf.FieldId, out var newRequired) &&
                        sf.IsRequired != newRequired)
                    {
                        sf.IsRequired = newRequired;
                        siblingChanged = true;
                    }
                }

                if (siblingChanged)
                {
                    sibling.LastModifiedAt = DateTime.UtcNow;
                    anyChanges = true;
                }
            }
        }

        if (anyChanges)
        {
            if (baseChanged && baseForm != null)
            {
                baseForm.LastModifiedAt = DateTime.UtcNow;
            }
            await _context.SaveChangesAsync(cancellationToken);
        }
    }

    private static string? MergePropagatedValidationRules(
        string? baseValidationRules,
        string? incomingValidationRules,
        out bool contentChanged)
    {
        contentChanged = false;

        JsonObject baseObj;
        try
        {
            baseObj = (!string.IsNullOrWhiteSpace(baseValidationRules) && baseValidationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(baseValidationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            baseObj = new JsonObject();
        }

        JsonObject incomingObj;
        try
        {
            incomingObj = (!string.IsNullOrWhiteSpace(incomingValidationRules) && incomingValidationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(incomingValidationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            incomingObj = new JsonObject();
        }

        var metaKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "condition",
            "variantOverrides",
            "sectionVariantTitles"
        };

        var baseContent = new JsonObject();
        foreach (var prop in baseObj)
        {
            if (metaKeys.Contains(prop.Key) || prop.Value == null) continue;
            baseContent[prop.Key] = prop.Value.DeepClone();
        }

        var incomingContent = new JsonObject();
        foreach (var prop in incomingObj)
        {
            if (metaKeys.Contains(prop.Key) || prop.Value == null) continue;
            incomingContent[prop.Key] = prop.Value.DeepClone();
        }

        // Compare canonical key-by-key content equality (order-insensitive)
        var allContentKeys = baseContent.Select(p => p.Key)
            .Union(incomingContent.Select(p => p.Key), StringComparer.Ordinal)
            .ToList();

        foreach (var key in allContentKeys)
        {
            var bRaw = baseContent[key]?.ToJsonString() ?? string.Empty;
            var iRaw = incomingContent[key]?.ToJsonString() ?? string.Empty;
            if (!string.Equals(bRaw, iRaw, StringComparison.Ordinal))
            {
                contentChanged = true;
                break;
            }
        }

        var merged = new JsonObject();
        foreach (var prop in incomingContent)
        {
            if (prop.Value != null)
            {
                merged[prop.Key] = prop.Value.DeepClone();
            }
        }

        // Preserve Base Form visibility condition (including excludedVariants / variants scoping) intact
        if (baseObj["condition"] != null)
        {
            merged["condition"] = baseObj["condition"]!.DeepClone();
        }

        return merged.Count > 0 ? merged.ToJsonString() : null;
    }

    public async Task SyncBaseFormToVariantFormsAsync(
        Form baseForm,
        bool overwriteCustomizedOverrides,
        CancellationToken cancellationToken = default)
    {
        if (!baseForm.IsActive || baseForm.ServiceVariantId.HasValue) return;

        var groupIds = GetCanonicalServiceGroupIds(baseForm.ServiceId);
        var activeVariantForms = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.ServiceVariant)
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId.HasValue && f.IsActive && !f.IsDeleted)
            .ToListAsync(cancellationToken);

        if (activeVariantForms.Count == 0) return;

        var loadedBase = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                .ThenInclude(s => s.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == baseForm.Id, cancellationToken) ?? baseForm;

        // If user selected "Apply to All Service Variants", clear per-variant label/options overrides on base fields
        if (overwriteCustomizedOverrides)
        {
            foreach (var bSec in loadedBase.Sections.Where(s => !s.IsDeleted))
            {
                foreach (var bsf in bSec.SectionFields)
                {
                    if (bsf.Field != null && !string.IsNullOrWhiteSpace(bsf.Field.ValidationRules))
                    {
                        bsf.Field.ValidationRules = ClearVariantOverridesInValidationRules(bsf.Field.ValidationRules);
                    }
                }
            }
        }

        var baseSecByKey = loadedBase.Sections
            .Where(s => !s.IsDeleted && !string.IsNullOrWhiteSpace(s.Key))
            .GroupBy(s => s.Key.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var baseSfByFieldId = loadedBase.Sections
            .Where(s => !s.IsDeleted)
            .SelectMany(s => s.SectionFields)
            .GroupBy(sf => sf.FieldId)
            .ToDictionary(g => g.Key, g => g.First());

        // Non-destructive in-place sync for customized variants:
        // - Never auto-injects newly added Master fields into customized variants (opt-in via Master Fields picker).
        // - Never auto-deletes existing fields/sections from customized variants when removed from Master.
        // - Updates shared metadata/runtime rules for fields that exist in BOTH Master and the variant.
        foreach (var vf in activeVariantForms)
        {
            var variant = vf.ServiceVariant ?? await _context.ServiceVariants
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(v => v.Id == vf.ServiceVariantId!.Value, cancellationToken);
            if (variant == null) continue;

            bool variantChanged = false;

            foreach (var vSec in vf.Sections.Where(s => !s.IsDeleted))
            {
                if (!string.IsNullOrWhiteSpace(vSec.Key) &&
                    baseSecByKey.TryGetValue(vSec.Key.Trim(), out var bSec))
                {
                    if (overwriteCustomizedOverrides)
                    {
                        if (!string.Equals(vSec.Title, bSec.Title, StringComparison.Ordinal))
                        {
                            vSec.Title = bSec.Title;
                            variantChanged = true;
                        }
                        var bSecVis = FormSectionDto.ExtractSectionVisibilityCondition(bSec);
                        var normalizedMeta = FormSectionDto.BuildNormalizedMetadataJson(
                            FormSectionDto.ExtractEffectiveMetadataJson(bSec),
                            bSecVis);
                        if (!string.Equals(vSec.MetadataJson, normalizedMeta, StringComparison.Ordinal))
                        {
                            vSec.MetadataJson = normalizedMeta;
                            variantChanged = true;
                        }
                    }
                    else
                    {
                        var bSecVis = FormSectionDto.ExtractSectionVisibilityCondition(bSec);
                        var prevVarSecVis = FormSectionDto.ExtractSectionVisibilityCondition(vSec);
                        var mergedSecVis = MergeVariantRuntimeConditionsIfMissing(bSecVis, prevVarSecVis);
                        if (!string.Equals(mergedSecVis, prevVarSecVis, StringComparison.Ordinal))
                        {
                            vSec.MetadataJson = UpsertSectionVisibilityInMetadataJson(
                                FormSectionDto.ExtractEffectiveMetadataJson(vSec),
                                mergedSecVis);
                            variantChanged = true;
                        }
                    }
                }

                foreach (var vsf in vSec.SectionFields)
                {
                    if (!baseSfByFieldId.TryGetValue(vsf.FieldId, out var bsf))
                    {
                        // Field was removed from Master: preserve it intact on this service/variant!
                        continue;
                    }

                    if (overwriteCustomizedOverrides)
                    {
                        if (vsf.IsRequired != bsf.IsRequired)
                        {
                            vsf.IsRequired = bsf.IsRequired;
                            variantChanged = true;
                        }
                        if (!string.Equals(vsf.VisibilityCondition, bsf.VisibilityCondition, StringComparison.Ordinal))
                        {
                            vsf.VisibilityCondition = bsf.VisibilityCondition;
                            variantChanged = true;
                        }
                    }
                    else
                    {
                        var mergedVis = MergeVariantRuntimeConditionsIfMissing(bsf.VisibilityCondition, vsf.VisibilityCondition);
                        if (!string.Equals(mergedVis, vsf.VisibilityCondition, StringComparison.Ordinal))
                        {
                            vsf.VisibilityCondition = mergedVis;
                            variantChanged = true;
                        }
                    }
                }
            }

            if (overwriteCustomizedOverrides)
            {
                // When admin explicitly chooses "Apply to All Service Variants", also propagate
                // newly added applicable Master fields (never master-pool-only __NONE__ fields,
                // and never deleting existing variant-retained fields).
                var existingVarFieldIds = vf.Sections
                    .Where(s => !s.IsDeleted)
                    .SelectMany(s => s.SectionFields)
                    .Select(sf => sf.FieldId)
                    .ToHashSet();

                var existingVarSecByKey = vf.Sections
                    .Where(s => !s.IsDeleted && !string.IsNullOrWhiteSpace(s.Key))
                    .GroupBy(s => s.Key.Trim(), StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

                var (applicableBaseSectionIds, applicableBaseFieldIds) = BranchConditionHelper.ResolveApplicableItemsForVariant(
                    loadedBase.Sections,
                    variant,
                    sf => sf.VisibilityCondition,
                    IsConditionApplicableToVariant);

                foreach (var bSec in loadedBase.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                {
                    if (!applicableBaseSectionIds.Contains(bSec.Id)) continue;
                    var bSecVis = BranchConditionHelper.StripMasterPoolMarker(
                        FormSectionDto.ExtractSectionVisibilityCondition(bSec));

                    var missingApplicable = bSec.SectionFields
                        .OrderBy(x => x.OrderIndex)
                        .Where(bsf =>
                            !existingVarFieldIds.Contains(bsf.FieldId) &&
                            applicableBaseFieldIds.Contains(bsf.FieldId))
                        .ToList();

                    if (missingApplicable.Count == 0) continue;

                    if (!existingVarSecByKey.TryGetValue(bSec.Key.Trim(), out var targetVarSec))
                    {
                        var healedMeta = BranchConditionHelper.StripMasterPoolMarkerInMetadataJson(
                            FormSectionDto.ExtractEffectiveMetadataJson(bSec));
                        targetVarSec = new FormSection
                        {
                            Id = Guid.NewGuid(),
                            FormId = vf.Id,
                            Key = bSec.Key,
                            Title = bSec.Title,
                            OrderIndex = vf.Sections.Count(s => !s.IsDeleted),
                            MetadataJson = FormSectionDto.BuildNormalizedMetadataJson(healedMeta, bSecVis),
                            IsDeleted = false,
                            CreatedAt = DateTime.UtcNow,
                            LastModifiedAt = DateTime.UtcNow,
                            SectionFields = new List<SectionField>()
                        };
                        await _context.FormSections.AddAsync(targetVarSec, cancellationToken);
                        vf.Sections.Add(targetVarSec);
                        existingVarSecByKey[bSec.Key.Trim()] = targetVarSec;
                    }

                    int nextOrder = targetVarSec.SectionFields.Count;
                    foreach (var bsf in missingApplicable)
                    {
                        var addedSf = new SectionField
                        {
                            FormSectionId = targetVarSec.Id,
                            FieldId = bsf.FieldId,
                            IsRequired = bsf.IsRequired,
                            OrderIndex = nextOrder++,
                            VisibilityCondition = BranchConditionHelper.StripMasterPoolMarker(bsf.VisibilityCondition)
                        };
                        await _context.SectionFields.AddAsync(addedSf, cancellationToken);
                        targetVarSec.SectionFields.Add(addedSf);
                        existingVarFieldIds.Add(bsf.FieldId);
                        variantChanged = true;
                    }
                }
            }

            if (variantChanged || overwriteCustomizedOverrides)
            {
                vf.LastModifiedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync(cancellationToken);
            }
        }
    }

    private static string UpsertVariantInclusionInCondition(string? rawCond, string variantIdStr)
    {
        JsonObject obj;
        try
        {
            obj = (!string.IsNullOrWhiteSpace(rawCond) && rawCond.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(rawCond.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            obj = new JsonObject();
        }

        var arr = obj["variants"] as JsonArray ?? new JsonArray();
        var existing = arr.Select(x => x?.GetValue<string>() ?? string.Empty)
            .Where(s => !string.IsNullOrWhiteSpace(s) && !string.Equals(s, "__NONE__", StringComparison.OrdinalIgnoreCase))
            .ToList();

        if (!existing.Any(s => string.Equals(s, variantIdStr, StringComparison.OrdinalIgnoreCase)))
        {
            existing.Add(variantIdStr);
        }

        var nextArr = new JsonArray();
        foreach (var item in existing) nextArr.Add(item);
        obj["variants"] = nextArr;
        return obj.ToJsonString();
    }

    private static string? RemoveVariantExclusionFromCondition(string? rawCond, ServiceVariant variant, string variantToken)
    {
        if (string.IsNullOrWhiteSpace(rawCond) || !rawCond.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            return rawCond;
        }

        try
        {
            var obj = JsonNode.Parse(rawCond.Trim()) as JsonObject;
            if (obj == null) return rawCond;

            bool changed = false;
            if (obj["excludedVariants"] is JsonArray exclArr)
            {
                var remaining = exclArr
                    .Select(x => x?.GetValue<string>() ?? string.Empty)
                    .Where(s => !string.IsNullOrWhiteSpace(s) && !VariantRuleMatchesVariant(s, variant))
                    .ToList();

                if (remaining.Count != exclArr.Count)
                {
                    changed = true;
                    if (remaining.Count == 0) obj.Remove("excludedVariants");
                    else
                    {
                        var nextExcl = new JsonArray();
                        foreach (var r in remaining) nextExcl.Add(r);
                        obj["excludedVariants"] = nextExcl;
                    }
                }
            }

            if (obj["variants"] is JsonArray varArr)
            {
                var currentVars = varArr
                    .Select(x => x?.GetValue<string>() ?? string.Empty)
                    .Where(s => !string.IsNullOrWhiteSpace(s))
                    .ToList();

                if (currentVars.Count > 0 && !currentVars.Any(s => VariantRuleMatchesVariant(s, variant)))
                {
                    var cleaned = currentVars.Where(s => !string.Equals(s, "__NONE__", StringComparison.OrdinalIgnoreCase)).ToList();
                    cleaned.Add(variantToken);
                    var nextVarArr = new JsonArray();
                    foreach (var c in cleaned) nextVarArr.Add(c);
                    obj["variants"] = nextVarArr;
                    changed = true;
                }
            }

            if (!changed) return rawCond;
            return obj.Count == 0 ? null : obj.ToJsonString();
        }
        catch
        {
            return rawCond;
        }
    }

    private static string AddVariantExclusionToCondition(string? rawCond, ServiceVariant variant, string variantToken)
    {
        JsonObject obj;
        try
        {
            obj = (!string.IsNullOrWhiteSpace(rawCond) && rawCond.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(rawCond.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            obj = new JsonObject();
        }

        // If this field was scoped exclusively via `variants`, remove matching tokens (or set __NONE__ if zero remain)
        if (obj["variants"] is JsonArray varArr && varArr.Count > 0)
        {
            var remainingVars = varArr
                .Select(x => x?.GetValue<string>() ?? string.Empty)
                .Where(s => !string.IsNullOrWhiteSpace(s) && !VariantRuleMatchesVariant(s, variant))
                .ToList();

            var nextVarArr = new JsonArray();
            if (remainingVars.Count == 0)
            {
                nextVarArr.Add("__NONE__");
            }
            else
            {
                foreach (var r in remainingVars) nextVarArr.Add(r);
            }
            obj["variants"] = nextVarArr;
            return obj.ToJsonString();
        }

        var exclArr = obj["excludedVariants"] as JsonArray ?? new JsonArray();
        var existingExcl = exclArr
            .Select(x => x?.GetValue<string>() ?? string.Empty)
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .ToList();

        if (!existingExcl.Any(s => string.Equals(s, variantToken, StringComparison.OrdinalIgnoreCase) || VariantRuleMatchesVariant(s, variant)))
        {
            existingExcl.Add(variantToken);
        }

        var nextExclArr = new JsonArray();
        foreach (var e in existingExcl) nextExclArr.Add(e);
        obj["excludedVariants"] = nextExclArr;
        return obj.ToJsonString();
    }

    private static string? MergeConditionIntoValidationRules(string? validationRules, string? visibilityCondition)
    {
        JsonObject obj;
        try
        {
            obj = (!string.IsNullOrWhiteSpace(validationRules) && validationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(validationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            return validationRules;
        }

        if (string.IsNullOrWhiteSpace(visibilityCondition))
        {
            obj.Remove("condition");
        }
        else
        {
            try
            {
                obj["condition"] = JsonNode.Parse(visibilityCondition);
            }
            catch { /* ignore */ }
        }

        return obj.ToJsonString();
    }

    private static string MergeVariantFieldDtoDiffIntoValidationRules(
        Field baseField,
        FormFieldDto variantDto,
        string variantKey)
    {
        JsonObject baseObj;
        try
        {
            baseObj = (!string.IsNullOrWhiteSpace(baseField.ValidationRules) && baseField.ValidationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(baseField.ValidationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            baseObj = new JsonObject();
        }

        JsonObject? incomingObj = null;
        if (!string.IsNullOrWhiteSpace(variantDto.ValidationRules) && variantDto.ValidationRules.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            try { incomingObj = JsonNode.Parse(variantDto.ValidationRules.Trim()) as JsonObject; }
            catch { incomingObj = null; }
        }

        var overridesObj = baseObj["variantOverrides"] as JsonObject ?? new JsonObject();
        var entry = overridesObj[variantKey] as JsonObject ?? new JsonObject();

        var dtoLabel = (variantDto.Label ?? string.Empty).Trim();
        var baseLabel = (baseField.Label ?? string.Empty).Trim();
        if (!string.IsNullOrEmpty(dtoLabel) && !string.Equals(dtoLabel, baseLabel, StringComparison.Ordinal))
        {
            entry["label"] = dtoLabel;
        }
        else
        {
            entry.Remove("label");
        }

        var dtoType = (variantDto.Type ?? string.Empty).Trim();
        var baseType = (baseField.FieldType ?? string.Empty).Trim();
        if (!string.IsNullOrEmpty(dtoType) && !string.Equals(dtoType, baseType, StringComparison.OrdinalIgnoreCase))
        {
            entry["type"] = dtoType;
        }
        else
        {
            entry.Remove("type");
        }

        if (incomingObj != null)
        {
            var incPh = incomingObj["placeholder"]?.GetValue<string>();
            var basePh = baseObj["placeholder"]?.GetValue<string>();
            if (!string.Equals(incPh ?? string.Empty, basePh ?? string.Empty, StringComparison.Ordinal))
            {
                if (incPh != null) entry["placeholder"] = incPh;
            }

            var incHt = incomingObj["helpText"]?.GetValue<string>();
            var baseHt = baseObj["helpText"]?.GetValue<string>();
            if (!string.Equals(incHt ?? string.Empty, baseHt ?? string.Empty, StringComparison.Ordinal))
            {
                if (incHt != null) entry["helpText"] = incHt;
            }

            if (incomingObj["options"] is JsonArray incOpts)
            {
                var baseOptsRaw = baseObj["options"]?.ToJsonString() ?? string.Empty;
                var incOptsRaw = incOpts.ToJsonString();
                if (!string.Equals(baseOptsRaw, incOptsRaw, StringComparison.Ordinal))
                {
                    entry["options"] = JsonNode.Parse(incOptsRaw);
                }
            }

            foreach (var jsonProp in new[] { "defaultValue", "accessPolicy", "repeaterColumns", "addButtonLabel", "minRows", "maxRows", "allowCsvImport", "allowDuplicateRows", "feeCountTarget", "minLength", "maxLength", "min", "max", "pattern" })
            {
                var incNode = incomingObj[jsonProp];
                var baseNode = baseObj[jsonProp];
                var incRaw = incNode?.ToJsonString() ?? string.Empty;
                var baseRaw = baseNode?.ToJsonString() ?? string.Empty;
                if (!string.Equals(incRaw, baseRaw, StringComparison.Ordinal))
                {
                    if (incNode != null) entry[jsonProp] = JsonNode.Parse(incRaw);
                    else entry.Remove(jsonProp);
                }
                else
                {
                    entry.Remove(jsonProp);
                }
            }
        }

        if (entry.Count > 0)
        {
            overridesObj[variantKey] = entry;
            baseObj["variantOverrides"] = overridesObj;
        }
        else
        {
            overridesObj.Remove(variantKey);
            if (overridesObj.Count == 0) baseObj.Remove("variantOverrides");
            else baseObj["variantOverrides"] = overridesObj;
        }

        return baseObj.ToJsonString();
    }

    private static string UpsertVariantOverrideInValidationRules(
        string? validationRules,
        string variantKey,
        string? labelOverride,
        bool? requiredOverride)
    {
        JsonObject obj;
        try
        {
            obj = (!string.IsNullOrWhiteSpace(validationRules) && validationRules.Trim().StartsWith("{", StringComparison.Ordinal)
                ? JsonNode.Parse(validationRules.Trim()) as JsonObject
                : null) ?? new JsonObject();
        }
        catch
        {
            obj = new JsonObject();
        }

        var overridesObj = obj["variantOverrides"] as JsonObject ?? new JsonObject();
        var entry = overridesObj[variantKey] as JsonObject ?? new JsonObject();
        if (!string.IsNullOrWhiteSpace(labelOverride)) entry["label"] = labelOverride;
        if (requiredOverride.HasValue) entry["required"] = requiredOverride.Value;
        overridesObj[variantKey] = entry;
        obj["variantOverrides"] = overridesObj;
        return obj.ToJsonString();
    }

    private static string ClearVariantOverridesInValidationRules(string validationRules)
    {
        if (!validationRules.Trim().StartsWith("{", StringComparison.Ordinal)) return validationRules;
        try
        {
            var obj = JsonNode.Parse(validationRules.Trim()) as JsonObject;
            if (obj == null) return validationRules;
            obj.Remove("variantOverrides");
            obj.Remove("sectionVariantTitles");
            return obj.ToJsonString();
        }
        catch
        {
            return validationRules;
        }
    }

    public async Task<Form?> SetFormActiveAsync(Guid formId, CancellationToken cancellationToken = default)
    {
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .FirstOrDefaultAsync(f => f.Id == formId && !f.IsDeleted, cancellationToken);

        if (form == null)
        {
            return null;
        }

        form.IsActive = true;
        form.LastModifiedAt = DateTime.UtcNow;
        await _context.SaveChangesAsync(cancellationToken);

        await DeactivateOtherActiveFormsInScopeAsync(form, cancellationToken);
        return form;
    }

    public async Task<List<Form>> GetVersionsByServiceIdAsync(Guid serviceId, CancellationToken cancellationToken = default)
    {
        var groupIds = GetCanonicalServiceGroupIds(serviceId);
        return await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted))
                .ThenInclude(fs => fs.SectionFields)
            .Where(f => groupIds.Contains(f.ServiceId) && !f.IsDeleted)
            .OrderByDescending(f => f.IsActive)
            .ThenByDescending(f => f.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<Form?> GetActiveVariantFormAsync(Guid variantId, CancellationToken cancellationToken = default)
    {
        var form = await _context.Forms
            .IgnoreQueryFilters()
            .Include(f => f.Service)
            .Include(f => f.ServiceVariant)
            .Include(f => f.BaseForm)
            .Include(f => f.Sections.Where(fs => !fs.IsDeleted).OrderBy(fs => fs.OrderIndex))
                .ThenInclude(fs => fs.SectionFields.OrderBy(sf => sf.OrderIndex))
                    .ThenInclude(sf => sf.Field)
            .Where(f => f.ServiceVariantId == variantId && f.IsActive && !f.IsDeleted)
            .OrderByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (form != null)
        {
            DeduplicateFormSectionsAndFieldsInMemory(form);
        }

        return form;
    }

    public async Task<bool> RevertVariantFormAsync(Guid variantId, CancellationToken cancellationToken = default)
    {
        var variant = await _context.ServiceVariants
            .IgnoreQueryFilters()
            .Include(v => v.Service)
            .FirstOrDefaultAsync(v => v.Id == variantId, cancellationToken);

        var variantForms = await _context.Forms
            .IgnoreQueryFilters()
            .Where(f => f.ServiceVariantId == variantId && !f.IsDeleted)
            .ToListAsync(cancellationToken);

        var revertedFormIds = variantForms.Select(vf => vf.Id).ToHashSet();

        foreach (var form in variantForms)
        {
            form.IsDeleted = true;
            form.IsActive = false;
            form.LastModifiedAt = DateTime.UtcNow;
        }

        if (variant != null)
        {
            var groupIds = GetCanonicalServiceGroupIds(variant.ServiceId);
            var variantDisplayName = FormatVariantDisplayName(variant);
            var siblingVariants = await _context.ServiceVariants
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(v => groupIds.Contains(v.ServiceId) && v.Id != variant.Id && !v.IsDeleted)
                .ToListAsync(cancellationToken);
            bool hasSiblingWithSameDisplayName = siblingVariants.Any(sv =>
                string.Equals(FormatVariantDisplayName(sv), variantDisplayName, StringComparison.OrdinalIgnoreCase));
            var variantIdStr = variant.Id.ToString();

            var activeBaseForms = await _context.Forms
                .IgnoreQueryFilters()
                .Include(f => f.Sections.Where(s => !s.IsDeleted))
                    .ThenInclude(s => s.SectionFields)
                        .ThenInclude(sf => sf.Field)
                .Where(f => groupIds.Contains(f.ServiceId) && f.ServiceVariantId == null && !f.IsDeleted)
                .ToListAsync(cancellationToken);

            foreach (var bf in activeBaseForms)
            {
                foreach (var sec in bf.Sections.Where(s => !s.IsDeleted))
                {
                    foreach (var sf in sec.SectionFields.ToList())
                    {
                        bool isCanonicalSeededField = sf.FieldId.ToString().StartsWith("fd000000-", StringComparison.OrdinalIgnoreCase);
                        var defaultSeededCond = FastTrackFormSeeder.GetCanonicalFieldDefaultVisibilityCondition(bf.Key, sf.FieldId.ToString());

                        // If this field was added exclusively inside the customized variant and is not a canonical Base Form field,
                        // strip the reverted variant from its `variants` list (marking __NONE__ if no other variants remain).
                        // Otherwise (for Base Form fields), restore its canonical Base Form applicability for the reverted variant!
                        var revertedCond = StripRevertedVariantFromCondition(sf.VisibilityCondition, variant, isCanonicalSeededField, defaultSeededCond, hasSiblingWithSameDisplayName);
                        if (revertedCond != sf.VisibilityCondition)
                        {
                            sf.VisibilityCondition = revertedCond;
                        }

                        // Clean variantOverrides, sectionVariantTitles, condition, and sectionVisibilityCondition in ValidationRules
                        if (sf.Field != null && !string.IsNullOrWhiteSpace(sf.Field.ValidationRules) &&
                            sf.Field.ValidationRules.Trim().StartsWith("{", StringComparison.Ordinal))
                        {
                            try
                            {
                                var obj = JsonNode.Parse(sf.Field.ValidationRules.Trim()) as JsonObject;
                                if (obj != null)
                                {
                                    bool rulesChanged = false;

                                    if (obj["variantOverrides"] is JsonObject ovObj)
                                    {
                                        var keysToRemove = ovObj
                                            .Select(kvp => kvp.Key)
                                            .Where(k =>
                                                string.Equals(k.Trim(), variantIdStr, StringComparison.OrdinalIgnoreCase) ||
                                                revertedFormIds.Any(fid => k.EndsWith($"::form::{fid}", StringComparison.OrdinalIgnoreCase)) ||
                                                (!hasSiblingWithSameDisplayName && VariantRuleMatchesVariant(k, variant)))
                                            .ToList();
                                        if (keysToRemove.Count > 0)
                                        {
                                            foreach (var k in keysToRemove) ovObj.Remove(k);
                                            if (ovObj.Count == 0) obj.Remove("variantOverrides");
                                            rulesChanged = true;
                                        }
                                    }

                                    if (obj["sectionVariantTitles"] is JsonObject titlesObj)
                                    {
                                        var titleKeysToRemove = titlesObj
                                            .Select(kvp => kvp.Key)
                                            .Where(k =>
                                                string.Equals(k.Trim(), variantIdStr, StringComparison.OrdinalIgnoreCase) ||
                                                (!hasSiblingWithSameDisplayName && VariantRuleMatchesVariant(k, variant)))
                                            .ToList();
                                        if (titleKeysToRemove.Count > 0)
                                        {
                                            foreach (var k in titleKeysToRemove) titlesObj.Remove(k);
                                            if (titlesObj.Count == 0) obj.Remove("sectionVariantTitles");
                                            rulesChanged = true;
                                        }
                                    }

                                    if (obj["condition"] is JsonObject condObj)
                                    {
                                        var cleanedInnerCond = StripRevertedVariantFromCondition(condObj.ToJsonString(), variant, isCanonicalSeededField, defaultSeededCond, hasSiblingWithSameDisplayName);
                                        if (string.IsNullOrWhiteSpace(cleanedInnerCond))
                                        {
                                            obj.Remove("condition");
                                            rulesChanged = true;
                                        }
                                        else if (cleanedInnerCond != condObj.ToJsonString())
                                        {
                                            obj["condition"] = JsonNode.Parse(cleanedInnerCond);
                                            rulesChanged = true;
                                        }
                                    }

                                    if (obj["sectionVisibilityCondition"] is JsonValue secVisVal &&
                                        secVisVal.TryGetValue<string>(out var rawSecVis) &&
                                        !string.IsNullOrWhiteSpace(rawSecVis))
                                    {
                                        var cleanedSecVis = StripRevertedVariantFromCondition(rawSecVis, variant, isCanonicalSeededField: true, defaultSeededCond: null, strictGuidOnly: hasSiblingWithSameDisplayName);
                                        if (string.IsNullOrWhiteSpace(cleanedSecVis))
                                        {
                                            obj.Remove("sectionVisibilityCondition");
                                            rulesChanged = true;
                                        }
                                        else if (cleanedSecVis != rawSecVis)
                                        {
                                            obj["sectionVisibilityCondition"] = cleanedSecVis;
                                            rulesChanged = true;
                                        }
                                    }

                                    if (rulesChanged)
                                    {
                                        sf.Field.ValidationRules = obj.ToJsonString();
                                    }
                                }
                            }
                            catch { /* ignore */ }
                        }
                    }
                }
                bf.LastModifiedAt = DateTime.UtcNow;
            }
        }

        await _context.SaveChangesAsync(cancellationToken);
        return true;
    }

    private static string? StripRevertedVariantFromCondition(
        string? rawCond,
        ServiceVariant variant,
        bool isCanonicalSeededField = false,
        string? defaultSeededCond = null,
        bool strictGuidOnly = false)
    {
        var variantIdStr = variant.Id.ToString();
        bool MatchesTarget(string tok) =>
            string.Equals(tok.Trim(), variantIdStr, StringComparison.OrdinalIgnoreCase) ||
            (!strictGuidOnly && VariantRuleMatchesVariant(tok, variant));

        bool hasDefaultSeededCond = !string.IsNullOrWhiteSpace(defaultSeededCond);
        bool canonicallyApplicable = !hasDefaultSeededCond || IsConditionApplicableToVariant(defaultSeededCond, variant);

        if (string.IsNullOrWhiteSpace(rawCond) || !rawCond.Trim().StartsWith("{", StringComparison.Ordinal))
        {
            if (hasDefaultSeededCond && !canonicallyApplicable)
            {
                return defaultSeededCond;
            }
            return rawCond;
        }

        try
        {
            var obj = JsonNode.Parse(rawCond.Trim()) as JsonObject;
            if (obj == null) return rawCond;

            bool changed = false;

            if (hasDefaultSeededCond && !canonicallyApplicable)
            {
                // This canonical field is NOT applicable to this variant in the Base Form by default (e.g. noOfYears on Modification / Permit to Purchase).
                // Ensure the reverted variant is removed from `variants` (or re-excluded if `excludedVariants` is used).
                if (obj["variants"] is JsonArray defVarArr && defVarArr.Count > 0)
                {
                    var remaining = defVarArr
                        .Select(x => x?.GetValue<string>() ?? string.Empty)
                        .Where(s => !string.IsNullOrWhiteSpace(s) && !MatchesTarget(s))
                        .ToList();
                    if (remaining.Count != defVarArr.Count)
                    {
                        var next = new JsonArray();
                        if (remaining.Count == 0) next.Add("__NONE__");
                        else foreach (var r in remaining) next.Add(r);
                        obj["variants"] = next;
                        changed = true;
                    }
                }
                else
                {
                    var exclArr = obj["excludedVariants"] as JsonArray ?? new JsonArray();
                    var currentExcl = exclArr
                        .Select(x => x?.GetValue<string>() ?? string.Empty)
                        .Where(s => !string.IsNullOrWhiteSpace(s))
                        .ToList();
                    if (!currentExcl.Any(MatchesTarget))
                    {
                        currentExcl.Add(variantIdStr);
                        var next = new JsonArray();
                        foreach (var r in currentExcl) next.Add(r);
                        obj["excludedVariants"] = next;
                        changed = true;
                    }
                }

                if (!changed) return rawCond;
                return obj.Count == 0 ? null : obj.ToJsonString();
            }

            // 1. Always remove this variant from excludedVariants so Base Form fields hidden for this variant are restored!
            if (obj["excludedVariants"] is JsonArray exclArr2)
            {
                var remaining = exclArr2
                    .Select(x => x?.GetValue<string>() ?? string.Empty)
                    .Where(s => !string.IsNullOrWhiteSpace(s) && !MatchesTarget(s))
                    .ToList();
                if (remaining.Count != exclArr2.Count)
                {
                    changed = true;
                    if (remaining.Count == 0) obj.Remove("excludedVariants");
                    else
                    {
                        var next = new JsonArray();
                        foreach (var r in remaining) next.Add(r);
                        obj["excludedVariants"] = next;
                    }
                }
            }

            // 2. Handle `variants`:
            // - If this is a canonical Base Form field and `variants` was set to `["__NONE__"]` (or excluded this canonically applicable variant),
            //   restore this variant (or remove `variants` if it only had `__NONE__` and no defaultSeededCond) so the Base Form field reflects again!
            // - If this is a custom field added exclusively inside the customized variant, remove the reverted variant from `variants`.
            if (obj["variants"] is JsonArray varArr && varArr.Count > 0)
            {
                var currentTokens = varArr
                    .Select(x => x?.GetValue<string>() ?? string.Empty)
                    .Where(s => !string.IsNullOrWhiteSpace(s))
                    .ToList();

                if (isCanonicalSeededField &&
                    !hasDefaultSeededCond &&
                    currentTokens.All(t => string.Equals(t, "__NONE__", StringComparison.OrdinalIgnoreCase)))
                {
                    obj.Remove("variants");
                    changed = true;
                }
                else if (isCanonicalSeededField && hasDefaultSeededCond && canonicallyApplicable)
                {
                    if (!currentTokens.Any(MatchesTarget))
                    {
                        var cleaned = currentTokens
                            .Where(t => !string.Equals(t, "__NONE__", StringComparison.OrdinalIgnoreCase))
                            .ToList();
                        cleaned.Add(variantIdStr);
                        var next = new JsonArray();
                        foreach (var r in cleaned) next.Add(r);
                        obj["variants"] = next;
                        changed = true;
                    }
                }
                else if (!isCanonicalSeededField)
                {
                    var remaining = currentTokens
                        .Where(s => !MatchesTarget(s))
                        .ToList();
                    if (remaining.Count != currentTokens.Count)
                    {
                        changed = true;
                        var next = new JsonArray();
                        if (remaining.Count == 0) next.Add("__NONE__");
                        else foreach (var r in remaining) next.Add(r);
                        obj["variants"] = next;
                    }
                }
            }

            if (!changed) return rawCond;
            return obj.Count == 0 ? null : obj.ToJsonString();
        }
        catch
        {
            return rawCond;
        }
    }

    public async Task<bool> SetVariantFormActiveAsync(Guid variantId, bool isActive, CancellationToken cancellationToken = default)
    {
        var variantForms = await _context.Forms
            .IgnoreQueryFilters()
            .Where(f => f.ServiceVariantId == variantId && !f.IsDeleted)
            .OrderByDescending(f => f.IsActive)
            .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
            .ToListAsync(cancellationToken);

        if (variantForms.Count == 0) return false;

        if (!isActive)
        {
            foreach (var form in variantForms)
            {
                form.IsActive = false;
                form.LastModifiedAt = DateTime.UtcNow;
            }
        }
        else
        {
            // Strict Single-Active: activate ONLY the primary/latest form for this ServiceVariantId
            for (int i = 0; i < variantForms.Count; i++)
            {
                variantForms[i].IsActive = i == 0;
                variantForms[i].LastModifiedAt = DateTime.UtcNow;
            }
        }

        await _context.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<List<(Form Form, ServiceVariant? EffectiveVariant)>> GetActiveFormsForExportAsync(
        string scope,
        Guid? formId,
        Guid? serviceId,
        Guid? serviceVariantId,
        bool includeCustomizedVariants,
        CancellationToken cancellationToken = default)
    {
        var normalizedScope = (scope ?? "form").Trim().ToLowerInvariant();
        var results = new List<(Form Form, ServiceVariant? EffectiveVariant)>();

        async Task<List<Form>> LoadFullFormsAsync(IEnumerable<Guid> ids)
        {
            var idList = ids.Distinct().ToList();
            if (idList.Count == 0) return new List<Form>();

            return await _context.Forms
                .AsNoTracking()
                .AsSplitQuery()
                .Include(f => f.Service)
                .Include(f => f.ServiceVariant)
                    .ThenInclude(v => v!.Service)
                .Include(f => f.Sections.Where(s => !s.IsDeleted))
                    .ThenInclude(s => s.SectionFields)
                        .ThenInclude(sf => sf.Field)
                .Where(f => idList.Contains(f.Id) && !f.IsDeleted)
                .ToListAsync(cancellationToken);
        }

        if (normalizedScope == "variant")
        {
            if (!serviceVariantId.HasValue || serviceVariantId.Value == Guid.Empty)
            {
                return results;
            }

            var variant = await _context.ServiceVariants
                .AsNoTracking()
                .Include(v => v.Service)
                .FirstOrDefaultAsync(v => v.Id == serviceVariantId.Value && !v.IsDeleted, cancellationToken);
            if (variant == null) return results;

            var activeVarForm = await _context.Forms
                .AsNoTracking()
                .Where(f => f.ServiceVariantId == variant.Id && !f.IsDeleted)
                .OrderByDescending(f => f.IsActive)
                .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .Select(f => f.Id)
                .FirstOrDefaultAsync(cancellationToken);

            if (activeVarForm != Guid.Empty)
            {
                var loaded = await LoadFullFormsAsync(new[] { activeVarForm });
                if (loaded.Count > 0)
                {
                    results.Add((loaded[0], variant));
                    return results;
                }
            }

            // Fallback: variant has no customized override yet — export its effective Base Form structure scoped to this variant
            var effectiveBase = await GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken);
            if (effectiveBase != null)
            {
                results.Add((effectiveBase, variant));
            }
            return results;
        }

        if (normalizedScope == "form")
        {
            if (!formId.HasValue || formId.Value == Guid.Empty) return results;

            var loadedPrimary = await LoadFullFormsAsync(new[] { formId.Value });
            if (loadedPrimary.Count == 0) return results;

            var primary = loadedPrimary[0];
            results.Add((primary, primary.ServiceVariant));

            if (!primary.ServiceVariantId.HasValue && includeCustomizedVariants)
            {
                var groupIds = GetCanonicalServiceGroupIds(primary.ServiceId).ToList();
                var varFormIds = await _context.Forms
                    .AsNoTracking()
                    .Where(f =>
                        f.ServiceVariantId != null &&
                        f.IsActive &&
                        !f.IsDeleted &&
                        (groupIds.Contains(f.ServiceId) ||
                         f.BaseFormId == primary.Id ||
                         (f.ServiceVariant != null && groupIds.Contains(f.ServiceVariant.ServiceId))))
                    .Select(f => f.Id)
                    .ToListAsync(cancellationToken);

                var loadedVars = await LoadFullFormsAsync(varFormIds);
                foreach (var vf in loadedVars.OrderBy(v => v.ServiceVariant?.Description ?? v.Name ?? string.Empty, StringComparer.OrdinalIgnoreCase))
                {
                    results.Add((vf, vf.ServiceVariant));
                }
            }

            return results;
        }

        if (normalizedScope == "service")
        {
            if (!serviceId.HasValue || serviceId.Value == Guid.Empty) return results;

            var canonicalId = ResolveCanonicalServiceId(serviceId.Value);
            var groupIds = GetCanonicalServiceGroupIds(canonicalId).ToList();

            var baseFormId = await _context.Forms
                .AsNoTracking()
                .Where(f => f.ServiceVariantId == null && !f.IsDeleted && groupIds.Contains(f.ServiceId))
                .OrderByDescending(f => f.ServiceId == canonicalId)
                .ThenByDescending(f => f.IsActive)
                .ThenByDescending(f => f.LastModifiedAt ?? f.CreatedAt)
                .Select(f => f.Id)
                .FirstOrDefaultAsync(cancellationToken);

            var idsToLoad = new List<Guid>();
            if (baseFormId != Guid.Empty) idsToLoad.Add(baseFormId);

            if (includeCustomizedVariants)
            {
                var varFormIds = await _context.Forms
                    .AsNoTracking()
                    .Where(f =>
                        f.ServiceVariantId != null &&
                        f.IsActive &&
                        !f.IsDeleted &&
                        (groupIds.Contains(f.ServiceId) ||
                         (baseFormId != Guid.Empty && f.BaseFormId == baseFormId) ||
                         (f.ServiceVariant != null && groupIds.Contains(f.ServiceVariant.ServiceId))))
                    .Select(f => f.Id)
                    .ToListAsync(cancellationToken);
                idsToLoad.AddRange(varFormIds);
            }

            var loaded = await LoadFullFormsAsync(idsToLoad);
            foreach (var f in loaded
                .OrderBy(x => x.ServiceVariantId.HasValue ? 1 : 0)
                .ThenBy(x => x.Key ?? x.Name ?? string.Empty, StringComparer.OrdinalIgnoreCase))
            {
                results.Add((f, f.ServiceVariant));
            }
            return results;
        }

        // Default / "all": all active Base Forms (one per canonical service group) + optional active customized Variant Forms
        var allCandidates = await _context.Forms
            .AsNoTracking()
            .Where(f => f.IsActive && !f.IsDeleted)
            .Select(f => new
            {
                f.Id,
                f.ServiceId,
                f.ServiceVariantId,
                f.Key,
                f.Name,
                Updated = f.LastModifiedAt ?? f.CreatedAt
            })
            .ToListAsync(cancellationToken);

        var selectedIds = new List<Guid>();
        var seenCanonicalBase = new HashSet<Guid>();
        foreach (var bf in allCandidates
            .Where(x => !x.ServiceVariantId.HasValue)
            .OrderByDescending(x => x.ServiceId == ResolveCanonicalServiceId(x.ServiceId))
            .ThenByDescending(x => x.Updated))
        {
            var canon = ResolveCanonicalServiceId(bf.ServiceId);
            if (seenCanonicalBase.Add(canon))
            {
                selectedIds.Add(bf.Id);
            }
        }

        if (includeCustomizedVariants)
        {
            var seenVariants = new HashSet<Guid>();
            foreach (var vf in allCandidates
                .Where(x => x.ServiceVariantId.HasValue)
                .OrderByDescending(x => x.Updated))
            {
                if (seenVariants.Add(vf.ServiceVariantId!.Value))
                {
                    selectedIds.Add(vf.Id);
                }
            }
        }

        var loadedAll = await LoadFullFormsAsync(selectedIds);
        foreach (var f in loadedAll
            .OrderBy(x => x.ServiceVariantId.HasValue ? 1 : 0)
            .ThenBy(x => x.Key ?? x.Name ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .ThenBy(x => x.ServiceVariant?.Description ?? string.Empty, StringComparer.OrdinalIgnoreCase))
        {
            results.Add((f, f.ServiceVariant));
        }

        return results;
    }

    public async Task<Dictionary<string, Field>> GetActiveFieldsByKeysAsync(
        IEnumerable<string> fieldKeys,
        CancellationToken cancellationToken = default)
    {
        var keySet = fieldKeys
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Select(k => k.Trim().ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        if (keySet.Count == 0)
        {
            return new Dictionary<string, Field>(StringComparer.OrdinalIgnoreCase);
        }

        var activeFields = await _context.Fields
            .AsNoTracking()
            .Where(f => !f.IsDeleted && !string.IsNullOrEmpty(f.FieldKey))
            .ToListAsync(cancellationToken);

        var result = new Dictionary<string, Field>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in activeFields)
        {
            var norm = f.FieldKey.Trim().ToLowerInvariant();
            if (keySet.Contains(norm) && !result.ContainsKey(norm))
            {
                result[norm] = f;
            }
        }

        return result;
    }

    public async Task<T> ExecuteInTransactionAsync<T>(
        Func<CancellationToken, Task<T>> action,
        CancellationToken cancellationToken = default)
    {
        // EF Core InMemory provider (used in unit tests) does not support relational transactions,
        // and nested calls inside an already-open transaction should participate cleanly.
        if (!_context.Database.IsRelational() || _context.Database.CurrentTransaction != null)
        {
            return await action(cancellationToken);
        }

        var strategy = _context.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await _context.Database.BeginTransactionAsync(cancellationToken);
            try
            {
                var result = await action(cancellationToken);
                await tx.CommitAsync(cancellationToken);
                return result;
            }
            catch
            {
                await tx.RollbackAsync(cancellationToken);
                throw;
            }
        });
    }
}
