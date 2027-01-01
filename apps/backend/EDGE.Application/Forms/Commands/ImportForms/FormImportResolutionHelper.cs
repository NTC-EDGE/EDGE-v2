using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Application.Forms.Validators;
using EDGE.Domain.Entities;
using EDGE.Domain.Helpers;

namespace EDGE.Application.Forms.Commands.ImportForms;

internal sealed record ResolvedImportPlanItem(
    int Index,
    ExportedFormItemDto Source,
    Service? TargetService,
    ServiceVariant? TargetVariant,
    string PlannedAction,
    string PlannedVersion,
    List<FormSectionDto> MaterializedSections,
    int FieldsReusedCount,
    int FieldsCreatedCount,
    List<string> Warnings,
    List<string> Errors
);

internal static class FormImportResolutionHelper
{
    public const string SupportedSchemaVersion = "1.0";

    public static string NormalizePublishMode(string? raw)
    {
        return string.Equals(raw?.Trim(), "update_active", StringComparison.OrdinalIgnoreCase)
            ? "update_active"
            : "create_draft";
    }

    public static string FormatVariantLabel(ServiceVariant v)
    {
        var desc = (v.Description ?? string.Empty).Trim();
        var typeStr = v.Type.ToString();
        if (string.IsNullOrEmpty(desc)) return typeStr;
        if (string.Equals(typeStr, "NA", StringComparison.OrdinalIgnoreCase)) return desc;
        if (desc.Contains(typeStr, StringComparison.OrdinalIgnoreCase)) return desc;
        return $"{desc} ({typeStr})";
    }

    public static string FormatPortableVariantName(ServiceVariant v, Service? fallbackService = null)
    {
        var baseLabel = FormatVariantLabel(v);
        var svc = v.Service ?? fallbackService;
        var svcIdentity = !string.IsNullOrWhiteSpace(svc?.Code)
            ? svc.Code.Trim()
            : svc?.Name?.Trim();
        return !string.IsNullOrEmpty(svcIdentity)
            ? $"{baseLabel} — {svcIdentity}"
            : baseLabel;
    }

    public static string FormatExportedVariantLabel(ExportedVariantRefDto? v)
    {
        if (v == null) return string.Empty;
        var desc = (v.Description ?? string.Empty).Trim();
        var typeStr = (v.Type ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(desc)) return typeStr;
        if (string.IsNullOrEmpty(typeStr) || string.Equals(typeStr, "NA", StringComparison.OrdinalIgnoreCase)) return desc;
        if (desc.Contains(typeStr, StringComparison.OrdinalIgnoreCase)) return desc;
        return $"{desc} ({typeStr})";
    }

    public static string ComputeNextVersion(IEnumerable<string?> existingVersions, string? fallback = "1.0")
    {
        double maxVer = 0;
        bool foundAny = false;
        foreach (var raw in existingVersions)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            if (double.TryParse(raw.Trim(), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var parsed))
            {
                if (!foundAny || parsed > maxVer)
                {
                    maxVer = parsed;
                    foundAny = true;
                }
            }
        }

        if (!foundAny)
        {
            return string.IsNullOrWhiteSpace(fallback) ? "1.0" : fallback.Trim();
        }

        return $"{Math.Floor(maxVer) + 1:0.0}";
    }

    public static async Task<(List<ResolvedImportPlanItem> Plan, List<string> GlobalErrors)> BuildImportPlanAsync(
        FormExportPackageDto package,
        FormImportOptionsDto? options,
        IFormRepository formRepository,
        IServiceRepository serviceRepository,
        IServiceVariantRepository serviceVariantRepository,
        CancellationToken cancellationToken)
    {
        var globalErrors = new List<string>();
        var plan = new List<ResolvedImportPlanItem>();

        if (!string.Equals(package.SchemaVersion?.Trim(), SupportedSchemaVersion, StringComparison.OrdinalIgnoreCase))
        {
            globalErrors.Add($"Unsupported export schemaVersion '{package.SchemaVersion}'. Expected '{SupportedSchemaVersion}'.");
        }

        if (package.Forms == null || package.Forms.Count == 0)
        {
            globalErrors.Add("The uploaded package contains no forms to import.");
            return (plan, globalErrors);
        }

        var publishMode = NormalizePublishMode(options?.PublishMode);
        var allServices = await serviceRepository.GetServicesAsync(cancellationToken: cancellationToken);
        var allVariants = await serviceVariantRepository.GetAllAsync(cancellationToken);

        // Pre-fetch all active destination fields matching any FieldKey in the package
        var allIncomingKeys = package.Forms
            .SelectMany(f => f.Sections ?? Enumerable.Empty<ExportedSectionDto>())
            .SelectMany(s => s.Fields ?? Enumerable.Empty<ExportedFieldDto>())
            .Select(f => f.FieldKey)
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var existingFieldsByKey = await formRepository.GetActiveFieldsByKeysAsync(allIncomingKeys, cancellationToken);

        // Shared allocation map across all forms in this import batch so Base + Variant forms share newly minted FieldIds
        var batchAllocatedFieldIdByKey = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        foreach (var kvp in existingFieldsByKey)
        {
            batchAllocatedFieldIdByKey[kvp.Key] = kvp.Value.Id;
        }

        var canApplySingleOverride = package.Forms.Count == 1;
        var overrideService = canApplySingleOverride && options?.TargetServiceIdOverride.HasValue == true
            ? allServices.FirstOrDefault(s => s.Id == options.TargetServiceIdOverride.Value)
            : null;
        var overrideVariant = canApplySingleOverride && options?.TargetVariantIdOverride.HasValue == true
            ? allVariants.FirstOrDefault(v => v.Id == options.TargetVariantIdOverride.Value)
            : null;

        // Cache existing form versions per canonical service group
        var versionsCache = new Dictionary<Guid, List<Form>>();

        async Task<List<Form>> GetVersionsCachedAsync(Guid svcId)
        {
            var canonical = formRepository.ResolveCanonicalServiceId(svcId);
            if (!versionsCache.TryGetValue(canonical, out var list))
            {
                list = await formRepository.GetVersionsByServiceIdAsync(svcId, cancellationToken) ?? new List<Form>();
                versionsCache[canonical] = list;
            }
            return list;
        }

        // Order Base Forms before Variant Forms while preserving original index metadata
        var indexedSources = package.Forms
            .Select((src, idx) => (Source: src, Index: idx))
            .OrderBy(x => x.Source.IsVariantForm ? 1 : 0)
            .ThenBy(x => x.Index)
            .ToList();

        foreach (var (src, idx) in indexedSources)
        {
            var warnings = new List<string>();
            var errors = new List<string>();

            // 1. Resolve target Service
            Service? matchedService = null;
            ServiceVariant? matchedVariant = null;

            if (src.IsVariantForm && overrideVariant != null)
            {
                matchedVariant = overrideVariant;
                matchedService = allServices.FirstOrDefault(s => s.Id == overrideVariant.ServiceId);
            }
            else if (overrideService != null)
            {
                matchedService = overrideService;
            }
            else
            {
                matchedService = ResolveService(src.Service, src.FormKey, allServices);
            }

            // 2. Resolve target ServiceVariant (when IsVariantForm) strictly within the resolved service
            //    so sibling services with identical variant descriptions/types (e.g. NTC 1-21 Certified True Copy)
            //    never cross-match or overwrite the wrong service.
            if (src.IsVariantForm && matchedVariant == null && matchedService != null)
            {
                var candidateVariants = allVariants
                    .Where(v => v.ServiceId == matchedService.Id)
                    .ToList();
                matchedVariant = ResolveVariant(src.Variant, candidateVariants);
            }
            else if (!src.IsVariantForm && matchedService != null)
            {
                // Base forms belong to the canonical service ID of the group
                var canonicalId = formRepository.ResolveCanonicalServiceId(matchedService.Id);
                var canonicalSvc = allServices.FirstOrDefault(s => s.Id == canonicalId);
                if (canonicalSvc != null) matchedService = canonicalSvc;
            }

            if (matchedService == null)
            {
                errors.Add($"Target service '{src.Service.Code ?? src.Service.Name}' was not found in this environment.");
            }
            else if (src.IsVariantForm && matchedVariant == null)
            {
                errors.Add($"Target service variant '{FormatExportedVariantLabel(src.Variant)}' was not found under '{matchedService.Name}'.");
            }

            // 3. Materialize sections & fields, resolving every FieldKey against destination Fields
            var materializedSections = new List<FormSectionDto>();
            var usedSectionKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var seenFieldKeysInForm = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int fieldsReused = 0;
            int fieldsCreated = 0;

            int sIdx = 0;
            foreach (var sec in (src.Sections ?? new List<ExportedSectionDto>()).OrderBy(s => s.OrderIndex))
            {
                var baseSecKey = FieldKeyHelper.Normalize(
                    string.IsNullOrWhiteSpace(sec.Key) ? sec.Title : sec.Key,
                    $"section_{sIdx + 1}");
                var uniqueSecKey = baseSecKey;
                int suffix = 2;
                while (!usedSectionKeys.Add(uniqueSecKey))
                {
                    uniqueSecKey = $"{baseSecKey}_{suffix++}";
                }

                var dtoFields = new List<FormFieldDto>();
                int fIdx = 0;
                foreach (var fld in (sec.Fields ?? new List<ExportedFieldDto>()).OrderBy(f => f.OrderIndex))
                {
                    var normKey = (fld.FieldKey ?? string.Empty).Trim().ToLowerInvariant();
                    if (!FieldKeyHelper.IsValid(normKey))
                    {
                        errors.Add($"Field '{fld.Label}' has invalid fieldKey '{fld.FieldKey}'. Must be lowercase snake_case.");
                        continue;
                    }
                    if (!seenFieldKeysInForm.Add(normKey))
                    {
                        errors.Add($"Duplicate fieldKey '{normKey}' inside form '{src.Name}'.");
                        continue;
                    }

                    Guid resolvedFieldId;
                    if (existingFieldsByKey.TryGetValue(normKey, out var existingField))
                    {
                        resolvedFieldId = existingField.Id;
                        fieldsReused++;
                        if (!string.Equals(existingField.FieldType, fld.Type, StringComparison.OrdinalIgnoreCase))
                        {
                            warnings.Add($"Field '{normKey}' type differs ('{existingField.FieldType}' → '{fld.Type}').");
                        }
                    }
                    else if (batchAllocatedFieldIdByKey.TryGetValue(normKey, out var previouslyAllocated))
                    {
                        resolvedFieldId = previouslyAllocated;
                        fieldsReused++;
                    }
                    else
                    {
                        // Always mint a fresh GUID for brand-new fields in the destination environment
                        // (existing destination fields are already matched by FieldKey above, and all rules use fieldKey).
                        resolvedFieldId = Guid.NewGuid();
                        batchAllocatedFieldIdByKey[normKey] = resolvedFieldId;
                        fieldsCreated++;
                    }

                    dtoFields.Add(new FormFieldDto
                    {
                        FieldId = resolvedFieldId,
                        FieldKey = normKey,
                        Label = string.IsNullOrWhiteSpace(fld.Label) ? normKey : fld.Label.Trim(),
                        Type = string.IsNullOrWhiteSpace(fld.Type) ? "text" : fld.Type.Trim(),
                        IsRequired = fld.IsRequired,
                        OrderIndex = fIdx++,
                        ValidationRules = fld.ValidationRules,
                        VisibilityCondition = fld.VisibilityCondition
                    });
                }

                materializedSections.Add(new FormSectionDto
                {
                    Key = uniqueSecKey,
                    Title = string.IsNullOrWhiteSpace(sec.Title) ? $"Section {sIdx + 1}" : sec.Title.Trim(),
                    Required = sec.Required,
                    OrderIndex = sIdx++,
                    VisibilityCondition = sec.VisibilityCondition,
                    MetadataJson = sec.MetadataJson,
                    Fields = dtoFields
                });
            }

            if (!FormStructureValidationHelper.HasNoCircularFieldDependencies(materializedSections))
            {
                errors.Add($"Form '{src.Name}' contains circular field dependencies.");
            }

            // 4. Determine planned action & target version
            string plannedAction = "unmatched";
            string plannedVersion = string.IsNullOrWhiteSpace(src.Version) ? "1.0" : src.Version.Trim();

            if (matchedService != null && (!src.IsVariantForm || matchedVariant != null))
            {
                var existingVersions = await GetVersionsCachedAsync(matchedService.Id);
                var scopedVersions = src.IsVariantForm
                    ? existingVersions.Where(v => v.ServiceVariantId == matchedVariant!.Id).ToList()
                    : existingVersions.Where(v => !v.ServiceVariantId.HasValue).ToList();

                var activeExisting = scopedVersions.FirstOrDefault(v => v.IsActive);

                if (publishMode == "create_draft")
                {
                    plannedAction = scopedVersions.Count == 0 ? "create_draft" : "create_draft";
                    plannedVersion = scopedVersions.Count == 0
                        ? (string.IsNullOrWhiteSpace(src.Version) ? "1.0" : src.Version.Trim())
                        : ComputeNextVersion(scopedVersions.Select(v => v.Version), src.Version);
                }
                else
                {
                    if (activeExisting != null)
                    {
                        plannedAction = "update_active";
                        plannedVersion = string.IsNullOrWhiteSpace(activeExisting.Version) ? "1.0" : activeExisting.Version;
                    }
                    else
                    {
                        plannedAction = "create_active";
                        plannedVersion = string.IsNullOrWhiteSpace(src.Version) ? "1.0" : src.Version.Trim();
                    }
                }
            }

            plan.Add(new ResolvedImportPlanItem(
                idx,
                src,
                matchedService,
                matchedVariant,
                plannedAction,
                plannedVersion,
                materializedSections,
                fieldsReused,
                fieldsCreated,
                warnings,
                errors));
        }

        return (plan, globalErrors);
    }

    private static Service? ResolveService(ExportedServiceRefDto? svcRef, string? formKey, List<Service> allServices)
    {
        if (svcRef != null && !string.IsNullOrWhiteSpace(svcRef.Code))
        {
            var byCode = allServices.FirstOrDefault(s =>
                string.Equals(s.Code?.Trim(), svcRef.Code.Trim(), StringComparison.OrdinalIgnoreCase));
            if (byCode != null) return byCode;
        }

        if (!string.IsNullOrWhiteSpace(formKey))
        {
            var byFormKey = allServices.FirstOrDefault(s =>
                string.Equals(s.Code?.Trim(), formKey.Trim(), StringComparison.OrdinalIgnoreCase));
            if (byFormKey != null) return byFormKey;
        }

        if (svcRef != null && !string.IsNullOrWhiteSpace(svcRef.Name))
        {
            var byName = allServices.FirstOrDefault(s =>
                string.Equals(s.Name.Trim(), svcRef.Name.Trim(), StringComparison.OrdinalIgnoreCase));
            if (byName != null) return byName;
        }

        if (svcRef?.ServiceIdHint.HasValue == true && svcRef.ServiceIdHint.Value != Guid.Empty)
        {
            var byId = allServices.FirstOrDefault(s => s.Id == svcRef.ServiceIdHint.Value);
            if (byId != null) return byId;
        }

        return null;
    }

    private static ServiceVariant? ResolveVariant(ExportedVariantRefDto? varRef, List<ServiceVariant> candidates)
    {
        if (varRef == null || candidates.Count == 0) return null;

        var targetType = (varRef.Type ?? string.Empty).Trim();
        var targetDesc = (varRef.Description ?? string.Empty).Trim();

        // 1. Exact natural-key match: Type + Description
        var exact = candidates.FirstOrDefault(v =>
            string.Equals(v.Type.ToString(), targetType, StringComparison.OrdinalIgnoreCase) &&
            string.Equals((v.Description ?? string.Empty).Trim(), targetDesc, StringComparison.OrdinalIgnoreCase));
        if (exact != null) return exact;

        // 2. ID hint fallback
        if (varRef.ServiceVariantIdHint.HasValue && varRef.ServiceVariantIdHint.Value != Guid.Empty)
        {
            var byId = candidates.FirstOrDefault(v => v.Id == varRef.ServiceVariantIdHint.Value);
            if (byId != null) return byId;
        }

        // 3. Normalized display label fallback
        var expectedLabel = FormatExportedVariantLabel(varRef);
        if (!string.IsNullOrWhiteSpace(expectedLabel))
        {
            var byLabel = candidates.FirstOrDefault(v =>
                string.Equals(FormatVariantLabel(v), expectedLabel, StringComparison.OrdinalIgnoreCase));
            if (byLabel != null) return byLabel;
        }

        return null;
    }
}
