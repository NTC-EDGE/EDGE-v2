using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Commands.ImportForms;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Helpers;

namespace EDGE.Application.Forms.Queries.ExportForms;

public class ExportFormsQueryHandler : IRequestHandler<ExportFormsQuery, ApiResponse<FormExportPackageDto>>
{
    private readonly IFormRepository _formRepository;
    private readonly IServiceVariantRepository? _serviceVariantRepository;

    public ExportFormsQueryHandler(
        IFormRepository formRepository,
        IServiceVariantRepository? serviceVariantRepository = null)
    {
        _formRepository = formRepository;
        _serviceVariantRepository = serviceVariantRepository;
    }

    public async Task<ApiResponse<FormExportPackageDto>> Handle(
        ExportFormsQuery request,
        CancellationToken cancellationToken)
    {
        var scope = (request.Scope ?? "form").Trim().ToLowerInvariant();
        if (scope is not ("all" or "service" or "form" or "variant"))
        {
            return ApiResponse<FormExportPackageDto>.Fail("Scope must be one of: all, service, form, variant.");
        }

        if (scope == "form" && (!request.FormId.HasValue || request.FormId.Value == Guid.Empty))
        {
            return ApiResponse<FormExportPackageDto>.Fail("FormId is required when exporting by form.");
        }
        if (scope == "service" && (!request.ServiceId.HasValue || request.ServiceId.Value == Guid.Empty))
        {
            return ApiResponse<FormExportPackageDto>.Fail("ServiceId is required when exporting by service.");
        }
        if (scope == "variant" && (!request.ServiceVariantId.HasValue || request.ServiceVariantId.Value == Guid.Empty))
        {
            return ApiResponse<FormExportPackageDto>.Fail("ServiceVariantId is required when exporting by service variant.");
        }

        var loadedForms = await _formRepository.GetActiveFormsForExportAsync(
            scope,
            request.FormId,
            request.ServiceId,
            request.ServiceVariantId,
            request.IncludeCustomizedVariants,
            cancellationToken);

        if (loadedForms.Count == 0)
        {
            return ApiResponse<FormExportPackageDto>.Fail("No matching active forms were found for export.");
        }

        // Build ServiceVariantId -> portable variant name (including service identity) so identically
        // named variants across sibling services never collide in exported variantOverrides/conditions.
        var variantIdToPortableName = new Dictionary<Guid, string>();
        if (_serviceVariantRepository != null)
        {
            var allVariants = await _serviceVariantRepository.GetAllAsync(cancellationToken);
            foreach (var v in allVariants)
            {
                if (v.Id != Guid.Empty && !variantIdToPortableName.ContainsKey(v.Id))
                {
                    variantIdToPortableName[v.Id] = FormImportResolutionHelper.FormatPortableVariantName(v);
                }
            }
        }
        foreach (var (f, effVar) in loadedForms)
        {
            if (effVar != null && effVar.Id != Guid.Empty && !variantIdToPortableName.ContainsKey(effVar.Id))
            {
                var fallbackSvc = effVar.ServiceId == f.ServiceId ? f.Service : null;
                variantIdToPortableName[effVar.Id] = FormImportResolutionHelper.FormatPortableVariantName(effVar, fallbackSvc);
            }
            if (f.ServiceVariant != null && f.ServiceVariant.Id != Guid.Empty && !variantIdToPortableName.ContainsKey(f.ServiceVariant.Id))
            {
                var fallbackSvc = f.ServiceVariant.ServiceId == f.ServiceId ? f.Service : null;
                variantIdToPortableName[f.ServiceVariant.Id] = FormImportResolutionHelper.FormatPortableVariantName(f.ServiceVariant, fallbackSvc);
            }
        }

        // Pre-reserve ALL valid persisted FieldKeys across every form in this export package
        // before generating fallback keys so no auto-generated key can collide with a later persisted key.
        var globalUsedFieldKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (f, _) in loadedForms)
        {
            foreach (var sec in (f.Sections ?? Enumerable.Empty<FormSection>()).Where(s => !s.IsDeleted))
            {
                foreach (var sf in sec.SectionFields ?? Enumerable.Empty<SectionField>())
                {
                    if (sf.Field != null && !string.IsNullOrWhiteSpace(sf.Field.FieldKey) && FieldKeyHelper.IsValid(sf.Field.FieldKey))
                    {
                        globalUsedFieldKeys.Add(sf.Field.FieldKey.Trim().ToLowerInvariant());
                    }
                }
            }
        }

        var package = new FormExportPackageDto
        {
            SchemaVersion = "1.0",
            ExportedAtUtc = DateTime.UtcNow,
            Scope = scope,
            IncludeCustomizedVariants = request.IncludeCustomizedVariants,
            Forms = new List<ExportedFormItemDto>()
        };

        foreach (var (form, effectiveVariant) in loadedForms)
        {
            var isVariantForm = effectiveVariant != null || form.ServiceVariantId.HasValue;
            var svc = effectiveVariant?.Service ?? form.Service;

            // Build fieldId -> fieldKey lookup for this form so all exported rules use deterministic fieldKey (zero raw GUIDs)
            var fieldIdToKeyMap = new Dictionary<Guid, string>();
            var activeSections = (form.Sections ?? Enumerable.Empty<FormSection>())
                .Where(s => !s.IsDeleted)
                .OrderBy(s => s.OrderIndex)
                .ToList();

            var resolvedFieldKeyByFieldId = new Dictionary<Guid, string>();
            foreach (var sec in activeSections)
            {
                var normSecKey = FieldKeyHelper.Normalize(string.IsNullOrWhiteSpace(sec.Key) ? sec.Title : sec.Key, "section");
                foreach (var sf in (sec.SectionFields ?? Enumerable.Empty<SectionField>()).OrderBy(x => x.OrderIndex))
                {
                    if (sf.Field == null) continue;
                    if (resolvedFieldKeyByFieldId.ContainsKey(sf.FieldId)) continue;

                    var fKey = !string.IsNullOrWhiteSpace(sf.Field.FieldKey) && FieldKeyHelper.IsValid(sf.Field.FieldKey)
                        ? sf.Field.FieldKey.Trim().ToLowerInvariant()
                        : FieldKeyHelper.GenerateUnique(sf.Field.Label, normSecKey, globalUsedFieldKeys);
                    globalUsedFieldKeys.Add(fKey);
                    resolvedFieldKeyByFieldId[sf.FieldId] = fKey;
                    fieldIdToKeyMap[sf.FieldId] = fKey;
                }
            }

            var exportedSections = new List<ExportedSectionDto>();
            var usedSecKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int secOrder = 0;

            foreach (var sec in activeSections)
            {
                var baseSecKey = FieldKeyHelper.Normalize(
                    string.IsNullOrWhiteSpace(sec.Key) ? sec.Title : sec.Key,
                    $"section_{secOrder + 1}");
                var uniqueSecKey = baseSecKey;
                int suffix = 2;
                while (!usedSecKeys.Add(uniqueSecKey))
                {
                    uniqueSecKey = $"{baseSecKey}_{suffix++}";
                }

                var rawSecVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
                var rawSecMeta = FormSectionDto.ExtractEffectiveMetadataJson(sec);
                var cleanSecVis = FieldRuleReferenceHelper.RewriteVariantGuidReferencesToPortableNames(
                    FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(rawSecVis, fieldIdToKeyMap),
                    variantIdToPortableName);
                var cleanSecMeta = FieldRuleReferenceHelper.RewriteVariantGuidReferencesToPortableNames(
                    FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(rawSecMeta, fieldIdToKeyMap),
                    variantIdToPortableName);

                var exportedFields = new List<ExportedFieldDto>();
                int fieldOrder = 0;
                foreach (var sf in (sec.SectionFields ?? Enumerable.Empty<SectionField>()).OrderBy(x => x.OrderIndex))
                {
                    var fieldDto = FormFieldDto.FromSectionField(sf, effectiveVariant);
                    var fKey = resolvedFieldKeyByFieldId.TryGetValue(sf.FieldId, out var mapped)
                        ? mapped
                        : FieldKeyHelper.Normalize(fieldDto.FieldKey ?? fieldDto.Label, "field");

                    var cleanValRules = FieldRuleReferenceHelper.RewriteVariantGuidReferencesToPortableNames(
                        FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                            fieldDto.ValidationRules,
                            fieldIdToKeyMap),
                        variantIdToPortableName);
                    var cleanVisCond = FieldRuleReferenceHelper.RewriteVariantGuidReferencesToPortableNames(
                        FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
                            fieldDto.VisibilityCondition,
                            fieldIdToKeyMap),
                        variantIdToPortableName);

                    exportedFields.Add(new ExportedFieldDto
                    {
                        FieldKey = fKey,
                        CanonicalFieldIdHint = sf.FieldId != Guid.Empty ? sf.FieldId : null,
                        Label = fieldDto.Label,
                        Type = fieldDto.Type,
                        IsRequired = fieldDto.IsRequired,
                        OrderIndex = fieldOrder++,
                        ValidationRules = cleanValRules,
                        VisibilityCondition = cleanVisCond
                    });
                }

                exportedSections.Add(new ExportedSectionDto
                {
                    Key = uniqueSecKey,
                    Title = FormSectionDto.ResolveTitle(sec, effectiveVariant),
                    Required = true,
                    OrderIndex = secOrder++,
                    VisibilityCondition = cleanSecVis,
                    MetadataJson = cleanSecMeta,
                    Fields = exportedFields
                });
            }

            var exportedVariant = effectiveVariant != null
                ? new ExportedVariantRefDto
                {
                    ServiceVariantIdHint = effectiveVariant.Id,
                    Type = effectiveVariant.Type.ToString(),
                    Description = effectiveVariant.Description,
                    IsIndividual = effectiveVariant.IsIndividual
                }
                : null;

            var exportedName = isVariantForm && effectiveVariant != null && form.ServiceVariantId == null
                ? $"{(string.IsNullOrWhiteSpace(effectiveVariant.Description) ? effectiveVariant.Type.ToString() : effectiveVariant.Description)} Form"
                : form.Name ?? svc?.Name ?? form.Key;

            var exportedKey = isVariantForm && effectiveVariant != null
                ? (form.ServiceVariantId.HasValue && !string.IsNullOrWhiteSpace(form.Key) ? form.Key : $"var_{effectiveVariant.Id}")
                : (!string.IsNullOrWhiteSpace(form.Key) ? form.Key : svc?.Code ?? string.Empty);

            package.Forms.Add(new ExportedFormItemDto
            {
                FormKey = exportedKey,
                Name = exportedName,
                Version = string.IsNullOrWhiteSpace(form.Version) ? "1.0" : form.Version,
                CategorySelectionRequired = form.CategorySelectionRequired,
                IsVariantForm = isVariantForm,
                Service = new ExportedServiceRefDto
                {
                    ServiceIdHint = svc?.Id ?? form.ServiceId,
                    Code = svc?.Code,
                    Name = svc?.Name ?? string.Empty
                },
                Variant = exportedVariant,
                Sections = exportedSections
            });
        }

        return ApiResponse<FormExportPackageDto>.Success(package);
    }
}
