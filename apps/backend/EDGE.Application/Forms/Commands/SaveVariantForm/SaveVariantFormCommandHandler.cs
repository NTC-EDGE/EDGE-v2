using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.ComputationRules;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Application.Forms.Queries.GetFormByVariantId;

namespace EDGE.Application.Forms.Commands.SaveVariantForm;

public class SaveVariantFormCommandHandler : IRequestHandler<SaveVariantFormCommand, ApiResponse<FormDto>>
{
    private readonly IServiceVariantRepository _serviceVariantRepository;
    private readonly IFormRepository _formRepository;
    private readonly IComputationRuleFormSyncService? _ruleSyncService;

    public SaveVariantFormCommandHandler(
        IServiceVariantRepository serviceVariantRepository,
        IFormRepository formRepository,
        IComputationRuleFormSyncService? ruleSyncService = null)
    {
        _serviceVariantRepository = serviceVariantRepository;
        _formRepository = formRepository;
        _ruleSyncService = ruleSyncService;
    }

    public async Task<ApiResponse<FormDto>> Handle(SaveVariantFormCommand request, CancellationToken cancellationToken)
    {
        var variant = await _serviceVariantRepository.GetByIdAsync(request.VariantId, cancellationToken);
        if (variant == null)
        {
            return ApiResponse<FormDto>.Fail($"Service variant with ID {request.VariantId} was not found.");
        }

        // Find the Master Base Form for this service
        var baseForm = await _formRepository.GetFormByServiceIdAsync(variant.ServiceId, null, null, cancellationToken);

        var allServiceForms = (await _formRepository.GetVersionsByServiceIdAsync(variant.ServiceId, cancellationToken))
            ?? new List<Form>();
        var existingVariantVersions = allServiceForms
            .Where(v => v.ServiceVariantId == variant.Id)
            .OrderByDescending(v => v.IsActive)
            .ThenByDescending(v => v.CreatedAt)
            .ToList();

        var defaultFormName = $"{variant.Description ?? variant.Type.ToString()} Form";
        var formKey = existingVariantVersions.FirstOrDefault()?.Key ?? $"var_{variant.Id}";

        // If creating a brand-new Variant Draft version while the variant had 0 customized versions yet,
        // first materialize v1.0 (Active) using ONLY this variant's filtered effective layout so live clients
        // stay on their exact inherited layout (without exposing __NONE__ or other variants' fields)!
        if (request.CreateNewVersion && existingVariantVersions.Count == 0 && baseForm != null)
        {
            var (applicableSecIds, applicableFieldIds) = BranchConditionHelper.ResolveApplicableItemsForVariant(
                baseForm.Sections,
                variant,
                FormFieldDto.ExtractEffectiveFieldCondition,
                FormFieldDto.IsConditionApplicableToVariant);

            var initialV1Sections = new List<FormSectionDto>();
            foreach (var s in baseForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
            {
                if (!applicableSecIds.Contains(s.Id)) continue;

                var rawSfs = (s.SectionFields ?? Enumerable.Empty<SectionField>())
                    .OrderBy(sf => sf.OrderIndex)
                    .ToList();
                var filteredSfs = rawSfs
                    .Where(sf => applicableFieldIds.Contains(sf.FieldId))
                    .ToList();

                if (rawSfs.Count > 0 && filteredSfs.Count == 0) continue;

                var rawSecVis = FormSectionDto.ExtractSectionVisibilityCondition(s);
                var resolvedSecVis = BranchConditionHelper.PreserveRuntimeCondition(rawSecVis);
                var sanitizedMeta = GetFormByVariantIdQueryHandler.SanitizeSectionMetadataJson(
                    FormSectionDto.ExtractEffectiveMetadataJson(s),
                    resolvedSecVis,
                    isCustomized: false);

                initialV1Sections.Add(new FormSectionDto
                {
                    Key = s.Key,
                    Title = FormSectionDto.ResolveTitle(s, variant),
                    Required = true,
                    OrderIndex = initialV1Sections.Count,
                    VisibilityCondition = resolvedSecVis,
                    MetadataJson = sanitizedMeta,
                    Fields = filteredSfs
                        .Select((sf, idx) =>
                        {
                            var dtoField = FormFieldDto.FromSectionField(sf, variant);
                            dtoField.OrderIndex = idx;
                            dtoField.VisibilityCondition = BranchConditionHelper.PreserveRuntimeCondition(dtoField.VisibilityCondition);
                            return dtoField;
                        })
                        .ToList()
                });
            }

            await _formRepository.SaveFormStructureAsync(
                Guid.NewGuid(),
                variant.ServiceId,
                baseForm.Version ?? "1.0",
                false,
                initialV1Sections,
                defaultFormName,
                true,
                formKey,
                variant.Id,
                baseForm.Id,
                cancellationToken);
        }

        Guid targetFormId;
        string formVersion;
        bool shouldBeActive;

        if (request.CreateNewVersion)
        {
            targetFormId = Guid.NewGuid();
            formVersion = !string.IsNullOrWhiteSpace(request.Version) ? request.Version.Trim() : "2.0";
            shouldBeActive = false; // New versions always start as safe Inactive Drafts!
        }
        else
        {
            Form? matchedTarget = null;
            if (request.FormId.HasValue && request.FormId.Value != Guid.Empty)
            {
                matchedTarget = existingVariantVersions.FirstOrDefault(v => v.Id == request.FormId.Value);
            }
            matchedTarget ??= existingVariantVersions.FirstOrDefault(v => v.IsActive)
                              ?? existingVariantVersions.FirstOrDefault();

            targetFormId = matchedTarget?.Id ?? Guid.NewGuid();
            formVersion = !string.IsNullOrWhiteSpace(request.Version)
                ? request.Version.Trim()
                : matchedTarget?.Version ?? "1.0";
            shouldBeActive = request.IsActive ?? matchedTarget?.IsActive ?? true;
        }

        var formName = !string.IsNullOrWhiteSpace(request.Name)
            ? request.Name.Trim()
            : existingVariantVersions.FirstOrDefault()?.Name ?? defaultFormName;

        // Capture the variant's existing FieldIds & projected field content prior to saving so:
        // 1. SyncVariantFormToBaseFormAsync only pushes genuinely newly created fields up into Master
        //    and never resurrects fields that were intentionally deleted from Master earlier.
        // 2. PropagateToAllVariants propagates ONLY fields actually changed in this save.
        var previousVariantFieldIds = new HashSet<Guid>();
        var previousVariantFieldsById = new Dictionary<Guid, FormFieldDto>();
        var existingActiveVariant = existingVariantVersions.FirstOrDefault(v => v.IsActive);
        if (existingActiveVariant != null)
        {
            var loadedPrevVariant = await _formRepository.GetByIdAsync(existingActiveVariant.Id, cancellationToken);
            if (loadedPrevVariant != null)
            {
                foreach (var sf in loadedPrevVariant.Sections
                    .Where(s => !s.IsDeleted)
                    .SelectMany(s => s.SectionFields ?? Enumerable.Empty<SectionField>())
                    .Where(sf => sf.FieldId != Guid.Empty))
                {
                    previousVariantFieldIds.Add(sf.FieldId);
                    if (!previousVariantFieldsById.ContainsKey(sf.FieldId))
                    {
                        previousVariantFieldsById[sf.FieldId] = FormFieldDto.FromSectionField(sf, variant, loadedPrevVariant.Id);
                    }
                }
            }
        }
        else if (baseForm != null)
        {
            foreach (var sec in baseForm.Sections.Where(s => !s.IsDeleted))
            {
                var secVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
                if (!FormFieldDto.IsConditionApplicableToVariant(secVis, variant)) continue;
                foreach (var sf in sec.SectionFields ?? Enumerable.Empty<SectionField>())
                {
                    var fVis = FormFieldDto.ExtractEffectiveFieldCondition(sf);
                    if (sf.FieldId != Guid.Empty && FormFieldDto.IsConditionApplicableToVariant(fVis, variant))
                    {
                        previousVariantFieldIds.Add(sf.FieldId);
                        if (!previousVariantFieldsById.ContainsKey(sf.FieldId))
                        {
                            previousVariantFieldsById[sf.FieldId] = FormFieldDto.FromSectionField(sf, variant);
                        }
                    }
                }
            }
        }

        FormRuleSyncSnapshot? beforeSnapshot = null;
        if (_ruleSyncService != null && variant.ServiceId != Guid.Empty)
        {
            beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(
                variant.ServiceId,
                variant.Id,
                cancellationToken);
        }

        var savedForm = await _formRepository.SaveFormStructureAsync(
            targetFormId,
            variant.ServiceId,
            formVersion,
            false,
            request.Sections ?? new List<FormSectionDto>(),
            formName,
            shouldBeActive,
            formKey,
            variant.Id,
            baseForm?.Id,
            cancellationToken);

        // Only sync newly added fields/exclusions to Master Base Form ("All Sections & Fields") when this variant version is Active!
        if (savedForm.IsActive)
        {
            await _formRepository.SyncVariantFormToBaseFormAsync(savedForm, variant, previousVariantFieldIds, cancellationToken);
            if (request.PropagateToAllVariants)
            {
                var changedFieldIds = FormFieldDto.ComputeChangedFieldIds(
                    previousVariantFieldsById,
                    request.Sections ?? new List<FormSectionDto>());

                await _formRepository.PropagateVariantSharedFieldEditsAsync(
                    savedForm,
                    variant,
                    request.Sections ?? new List<FormSectionDto>(),
                    changedFieldIds,
                    cancellationToken);
                savedForm = await _formRepository.GetByIdAsync(savedForm.Id, cancellationToken) ?? savedForm;
            }
            if (_ruleSyncService != null && variant.ServiceId != Guid.Empty)
            {
                await _ruleSyncService.SyncAfterFormChangeAsync(
                    variant.ServiceId,
                    variant.Id,
                    beforeSnapshot,
                    isRevert: false,
                    cancellationToken);
            }
        }

        var customizedVariantIds = await _formRepository.GetCustomizedVariantIdsForServiceGroupAsync(variant.ServiceId, cancellationToken)
            ?? new List<Guid>();
        var linkedVariantsCount = await _formRepository.GetLinkedVariantsCountForServiceGroupAsync(variant.ServiceId, cancellationToken);

        var refreshedVersions = (await _formRepository.GetVersionsByServiceIdAsync(savedForm.ServiceId, cancellationToken))
            ?? new List<Form>();

        bool seenActive = false;
        var versionSummaries = refreshedVersions
            .Where(v => v.ServiceVariantId == variant.Id)
            .OrderByDescending(v => v.IsActive)
            .ThenByDescending(v => v.CreatedAt)
            .Select(v =>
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
                    SectionsCount = v.Sections?.Count(s => !s.IsDeleted) ?? 0,
                    FieldsCount = v.Sections?.Where(s => !s.IsDeleted)
                        .SelectMany(s => s.SectionFields ?? Enumerable.Empty<SectionField>())
                        .Count() ?? 0
                };
            }).ToList();

        var resultDto = new FormDto
        {
            FormId = savedForm.Id,
            Key = savedForm.Key,
            ServiceId = savedForm.ServiceId,
            ServiceName = savedForm.Service?.Name ?? variant.Service?.Name,
            ServiceCode = savedForm.Service?.Code ?? variant.Service?.Code,
            ServiceVariantId = savedForm.ServiceVariantId,
            ServiceVariantName = savedForm.ServiceVariant?.Description ?? variant.Description,
            BaseFormId = savedForm.BaseFormId,
            BaseFormKey = savedForm.BaseForm?.Key ?? baseForm?.Key,
            Name = savedForm.Name,
            Version = savedForm.Version,
            IsActive = savedForm.IsActive,
            CategorySelectionRequired = savedForm.CategorySelectionRequired,
            IsCustomized = true,
            LinkedVariantsCount = linkedVariantsCount,
            CustomizedVariantIds = customizedVariantIds,
            CreatedAt = savedForm.CreatedAt,
            UpdatedAt = savedForm.LastModifiedAt,
            AvailableVersions = versionSummaries,
            Sections = savedForm.Sections
                .Where(s => !s.IsDeleted)
                .OrderBy(s => s.OrderIndex)
                .Select(s => new FormSectionDto
                {
                    Key = s.Key,
                    Title = FormSectionDto.ResolveTitle(s, variant),
                    Required = true,
                    OrderIndex = s.OrderIndex,
                    VisibilityCondition = FormSectionDto.ExtractSectionVisibilityCondition(s),
                    MetadataJson = FormSectionDto.ExtractEffectiveMetadataJson(s),
                    Fields = s.SectionFields
                        .OrderBy(sf => sf.OrderIndex)
                        .Select(sf => FormFieldDto.FromSectionField(sf, variant, savedForm.Id)).ToList()
                }).ToList()
        };

        return ApiResponse<FormDto>.Success(
            resultDto,
            request.CreateNewVersion
                ? $"Created new draft version v{savedForm.Version} for this Service Variant."
                : "Variant form customized and saved successfully.");
    }
}
