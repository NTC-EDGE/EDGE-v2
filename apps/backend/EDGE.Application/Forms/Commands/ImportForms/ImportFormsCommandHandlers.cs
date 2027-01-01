using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.ComputationRules;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Application.Forms.Queries.GetFormByVariantId;
using EDGE.Domain.Entities;

namespace EDGE.Application.Forms.Commands.ImportForms;

public class PreviewImportFormsCommandHandler
    : IRequestHandler<PreviewImportFormsCommand, ApiResponse<FormImportPreviewResultDto>>
{
    private readonly IFormRepository _formRepository;
    private readonly IServiceRepository _serviceRepository;
    private readonly IServiceVariantRepository _serviceVariantRepository;

    public PreviewImportFormsCommandHandler(
        IFormRepository formRepository,
        IServiceRepository serviceRepository,
        IServiceVariantRepository serviceVariantRepository)
    {
        _formRepository = formRepository;
        _serviceRepository = serviceRepository;
        _serviceVariantRepository = serviceVariantRepository;
    }

    public async Task<ApiResponse<FormImportPreviewResultDto>> Handle(
        PreviewImportFormsCommand request,
        CancellationToken cancellationToken)
    {
        var publishMode = FormImportResolutionHelper.NormalizePublishMode(request.Options?.PublishMode);
        var skipUnmatched = request.Options?.SkipUnmatched ?? true;

        var (plan, globalErrors) = await FormImportResolutionHelper.BuildImportPlanAsync(
            request.Package,
            request.Options,
            _formRepository,
            _serviceRepository,
            _serviceVariantRepository,
            cancellationToken);

        var items = plan
            .OrderBy(p => p.Index)
            .Select(p =>
            {
                var isMatched = p.TargetService != null && (!p.Source.IsVariantForm || p.TargetVariant != null);
                var sourceSvcLabel = !string.IsNullOrWhiteSpace(p.Source.Service.Code)
                    ? $"{p.Source.Service.Code} — {p.Source.Service.Name}"
                    : p.Source.Service.Name;

                return new FormImportPreviewItemDto
                {
                    Index = p.Index,
                    FormKey = p.Source.FormKey,
                    FormName = p.Source.Name,
                    SourceVersion = p.Source.Version,
                    IsVariantForm = p.Source.IsVariantForm,
                    SourceServiceLabel = sourceSvcLabel,
                    SourceVariantLabel = p.Source.IsVariantForm
                        ? FormImportResolutionHelper.FormatExportedVariantLabel(p.Source.Variant)
                        : null,
                    IsMatched = isMatched,
                    MatchedServiceId = p.TargetService?.Id,
                    MatchedServiceName = p.TargetService?.Name,
                    MatchedServiceCode = p.TargetService?.Code,
                    MatchedVariantId = p.TargetVariant?.Id,
                    MatchedVariantLabel = p.TargetVariant != null
                        ? FormImportResolutionHelper.FormatVariantLabel(p.TargetVariant)
                        : null,
                    PlannedAction = p.PlannedAction,
                    PlannedVersion = p.PlannedVersion,
                    SectionsCount = p.MaterializedSections.Count,
                    FieldsCount = p.MaterializedSections.Sum(s => s.Fields.Count),
                    FieldsReusedCount = p.FieldsReusedCount,
                    FieldsCreatedCount = p.FieldsCreatedCount,
                    Warnings = p.Warnings,
                    Errors = p.Errors
                };
            })
            .ToList();

        var importableCount = items.Count(i => i.IsMatched && i.Errors.Count == 0);
        var unmatchedCount = items.Count(i => !i.IsMatched);
        var hasBlockingStructuralErrors = items.Any(i => i.IsMatched && i.Errors.Count > 0);
        var blockedByUnmatched = !skipUnmatched && unmatchedCount > 0;

        var result = new FormImportPreviewResultDto
        {
            CanImport = globalErrors.Count == 0 && importableCount > 0 && !hasBlockingStructuralErrors && !blockedByUnmatched,
            PublishMode = publishMode,
            TotalFormsInPackage = items.Count,
            ImportableFormsCount = importableCount,
            UnmatchedFormsCount = unmatchedCount,
            GlobalErrors = globalErrors,
            Items = items
        };

        return ApiResponse<FormImportPreviewResultDto>.Success(result);
    }
}

public class ImportFormsCommandHandler
    : IRequestHandler<ImportFormsCommand, ApiResponse<FormImportCommitResultDto>>
{
    private readonly IFormRepository _formRepository;
    private readonly IServiceRepository _serviceRepository;
    private readonly IServiceVariantRepository _serviceVariantRepository;
    private readonly IComputationRuleFormSyncService? _ruleSyncService;

    public ImportFormsCommandHandler(
        IFormRepository formRepository,
        IServiceRepository serviceRepository,
        IServiceVariantRepository serviceVariantRepository,
        IComputationRuleFormSyncService? ruleSyncService = null)
    {
        _formRepository = formRepository;
        _serviceRepository = serviceRepository;
        _serviceVariantRepository = serviceVariantRepository;
        _ruleSyncService = ruleSyncService;
    }

    public async Task<ApiResponse<FormImportCommitResultDto>> Handle(
        ImportFormsCommand request,
        CancellationToken cancellationToken)
    {
        var publishMode = FormImportResolutionHelper.NormalizePublishMode(request.Options?.PublishMode);
        var skipUnmatched = request.Options?.SkipUnmatched ?? true;

        var (plan, globalErrors) = await FormImportResolutionHelper.BuildImportPlanAsync(
            request.Package,
            request.Options,
            _formRepository,
            _serviceRepository,
            _serviceVariantRepository,
            cancellationToken);

        if (globalErrors.Count > 0)
        {
            return ApiResponse<FormImportCommitResultDto>.Fail(string.Join(" ", globalErrors));
        }

        var unmatched = plan.Where(p => p.TargetService == null || (p.Source.IsVariantForm && p.TargetVariant == null)).ToList();
        if (!skipUnmatched && unmatched.Count > 0)
        {
            return ApiResponse<FormImportCommitResultDto>.Fail(
                $"Import aborted: {unmatched.Count} form(s) could not be matched to a Service or Service Variant in this environment.");
        }

        var structuralErrors = plan
            .Where(p => p.TargetService != null && (!p.Source.IsVariantForm || p.TargetVariant != null) && p.Errors.Count > 0)
            .SelectMany(p => p.Errors)
            .ToList();
        if (structuralErrors.Count > 0)
        {
            return ApiResponse<FormImportCommitResultDto>.Fail(string.Join(" ", structuralErrors));
        }

        var commitResult = await _formRepository.ExecuteInTransactionAsync(async ct =>
        {
            var result = new FormImportCommitResultDto();

            foreach (var item in plan)
            {
                if (item.TargetService == null || (item.Source.IsVariantForm && item.TargetVariant == null))
                {
                    result.SkippedCount++;
                    result.Items.Add(new FormImportItemResultDto
                    {
                        FormKey = item.Source.FormKey,
                        FormName = item.Source.Name,
                        IsVariantForm = item.Source.IsVariantForm,
                        Imported = false,
                        Version = item.Source.Version,
                        IsActive = false,
                        SkipReason = item.Errors.FirstOrDefault() ?? "Unmatched target service or variant."
                    });
                    continue;
                }

                var targetService = item.TargetService;
                var targetVariant = item.TargetVariant;

                var existingVersions = (await _formRepository.GetVersionsByServiceIdAsync(targetService.Id, ct))
                    ?? new List<Form>();

                if (!item.Source.IsVariantForm)
                {
                    var existingBaseVersions = existingVersions
                        .Where(v => !v.ServiceVariantId.HasValue)
                        .OrderByDescending(v => v.IsActive)
                        .ThenByDescending(v => v.CreatedAt)
                        .ToList();

                    var activeBase = existingBaseVersions.FirstOrDefault(v => v.IsActive);
                    bool shouldBeActive = publishMode == "update_active";
                    var targetFormId = shouldBeActive && activeBase != null ? activeBase.Id : Guid.NewGuid();
                    var targetVersion = shouldBeActive && activeBase != null
                        ? (string.IsNullOrWhiteSpace(activeBase.Version) ? "1.0" : activeBase.Version)
                        : (existingBaseVersions.Count == 0
                            ? (string.IsNullOrWhiteSpace(item.Source.Version) ? "1.0" : item.Source.Version.Trim())
                            : FormImportResolutionHelper.ComputeNextVersion(existingBaseVersions.Select(v => v.Version), item.Source.Version));

                    var resolvedKey = !string.IsNullOrWhiteSpace(item.Source.FormKey)
                        ? item.Source.FormKey.Trim()
                        : (!string.IsNullOrWhiteSpace(activeBase?.Key) ? activeBase.Key : targetService.Code);

                    FormRuleSyncSnapshot? beforeSnapshot = null;
                    if (shouldBeActive && _ruleSyncService != null)
                    {
                        beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(targetService.Id, null, ct);
                    }

                    var saved = await _formRepository.SaveFormStructureAsync(
                        targetFormId,
                        targetService.Id,
                        targetVersion,
                        item.Source.CategorySelectionRequired,
                        item.MaterializedSections,
                        string.IsNullOrWhiteSpace(item.Source.Name) ? targetService.Name : item.Source.Name.Trim(),
                        shouldBeActive,
                        resolvedKey,
                        null,
                        null,
                        ct);

                    if (shouldBeActive)
                    {
                        await _formRepository.SyncBaseFormToVariantFormsAsync(saved, overwriteCustomizedOverrides: false, ct);
                        if (_ruleSyncService != null)
                        {
                            await _ruleSyncService.SyncAfterFormChangeAsync(
                                saved.ServiceId,
                                null,
                                beforeSnapshot,
                                isRevert: false,
                                ct);
                        }
                    }

                    result.ImportedCount++;
                    result.TotalFieldsReused += item.FieldsReusedCount;
                    result.TotalFieldsCreated += item.FieldsCreatedCount;
                    result.Items.Add(new FormImportItemResultDto
                    {
                        FormKey = saved.Key,
                        FormName = saved.Name ?? targetService.Name,
                        IsVariantForm = false,
                        Imported = true,
                        FormId = saved.Id,
                        Version = saved.Version,
                        IsActive = saved.IsActive,
                        TargetServiceName = targetService.Name,
                        FieldsReusedCount = item.FieldsReusedCount,
                        FieldsCreatedCount = item.FieldsCreatedCount
                    });
                }
                else
                {
                    // Variant Form import
                    var baseForm = await _formRepository.GetFormByServiceIdAsync(targetVariant!.ServiceId, null, null, ct);
                    var existingVariantVersions = existingVersions
                        .Where(v => v.ServiceVariantId == targetVariant.Id)
                        .OrderByDescending(v => v.IsActive)
                        .ThenByDescending(v => v.CreatedAt)
                        .ToList();

                    var activeVariantForm = existingVariantVersions.FirstOrDefault(v => v.IsActive);
                    bool shouldBeActive = publishMode == "update_active";
                    var variantFormKey = existingVariantVersions.FirstOrDefault()?.Key ?? $"var_{targetVariant.Id}";
                    var variantFormName = !string.IsNullOrWhiteSpace(item.Source.Name)
                        ? item.Source.Name.Trim()
                        : $"{FormImportResolutionHelper.FormatVariantLabel(targetVariant)} Form";

                    // When importing a Variant Form as Draft on a variant that had 0 customized versions yet,
                    // materialize v1.0 (Active) using ONLY this variant's filtered effective layout (never copying
                    // Master-Pool-only __NONE__ fields or fields scoped to other variants into the live active snapshot).
                    if (!shouldBeActive && existingVariantVersions.Count == 0 && baseForm != null)
                    {
                        var (applicableSecIds, applicableFieldIds) = BranchConditionHelper.ResolveApplicableItemsForVariant(
                            baseForm.Sections,
                            targetVariant,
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
                                Title = FormSectionDto.ResolveTitle(s, targetVariant),
                                Required = true,
                                OrderIndex = initialV1Sections.Count,
                                VisibilityCondition = resolvedSecVis,
                                MetadataJson = sanitizedMeta,
                                Fields = filteredSfs
                                    .Select((sf, idx) =>
                                    {
                                        var dtoField = FormFieldDto.FromSectionField(sf, targetVariant);
                                        dtoField.OrderIndex = idx;
                                        dtoField.VisibilityCondition = BranchConditionHelper.PreserveRuntimeCondition(dtoField.VisibilityCondition);
                                        return dtoField;
                                    })
                                    .ToList()
                            });
                        }

                        var materializedActive = await _formRepository.SaveFormStructureAsync(
                            Guid.NewGuid(),
                            targetVariant.ServiceId,
                            baseForm.Version ?? "1.0",
                            false,
                            initialV1Sections,
                            variantFormName,
                            true,
                            variantFormKey,
                            targetVariant.Id,
                            baseForm.Id,
                            ct);
                        existingVariantVersions.Add(materializedActive);
                    }

                    // Capture prior active variant's FieldIds before overwriting so SyncVariantFormToBaseFormAsync
                    // never resurrects fields intentionally deleted from Master earlier.
                    HashSet<Guid>? previousVariantFieldIds = null;
                    if (shouldBeActive && activeVariantForm != null)
                    {
                        var loadedActiveVar = await _formRepository.GetByIdAsync(activeVariantForm.Id, ct) ?? activeVariantForm;
                        previousVariantFieldIds = loadedActiveVar.Sections
                            .Where(s => !s.IsDeleted)
                            .SelectMany(s => s.SectionFields ?? Enumerable.Empty<SectionField>())
                            .Where(sf => sf.FieldId != Guid.Empty)
                            .Select(sf => sf.FieldId)
                            .ToHashSet();
                    }

                    var targetFormId = shouldBeActive && activeVariantForm != null ? activeVariantForm.Id : Guid.NewGuid();
                    var targetVersion = shouldBeActive && activeVariantForm != null
                        ? (string.IsNullOrWhiteSpace(activeVariantForm.Version) ? "1.0" : activeVariantForm.Version)
                        : (existingVariantVersions.Count == 0
                            ? (string.IsNullOrWhiteSpace(item.Source.Version) ? "1.0" : item.Source.Version.Trim())
                            : FormImportResolutionHelper.ComputeNextVersion(existingVariantVersions.Select(v => v.Version), item.Source.Version));

                    FormRuleSyncSnapshot? beforeSnapshot = null;
                    if (shouldBeActive && _ruleSyncService != null)
                    {
                        beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(targetVariant.ServiceId, targetVariant.Id, ct);
                    }

                    var saved = await _formRepository.SaveFormStructureAsync(
                        targetFormId,
                        targetVariant.ServiceId,
                        targetVersion,
                        item.Source.CategorySelectionRequired,
                        item.MaterializedSections,
                        variantFormName,
                        shouldBeActive,
                        variantFormKey,
                        targetVariant.Id,
                        baseForm?.Id,
                        ct);

                    if (shouldBeActive)
                    {
                        await _formRepository.SyncVariantFormToBaseFormAsync(saved, targetVariant, previousVariantFieldIds, ct);
                        if (_ruleSyncService != null)
                        {
                            await _ruleSyncService.SyncAfterFormChangeAsync(
                                saved.ServiceId,
                                targetVariant.Id,
                                beforeSnapshot,
                                isRevert: false,
                                ct);
                        }
                    }

                    result.ImportedCount++;
                    result.TotalFieldsReused += item.FieldsReusedCount;
                    result.TotalFieldsCreated += item.FieldsCreatedCount;
                    result.Items.Add(new FormImportItemResultDto
                    {
                        FormKey = saved.Key,
                        FormName = saved.Name ?? variantFormName,
                        IsVariantForm = true,
                        Imported = true,
                        FormId = saved.Id,
                        Version = saved.Version,
                        IsActive = saved.IsActive,
                        TargetServiceName = targetService.Name,
                        TargetVariantLabel = FormImportResolutionHelper.FormatVariantLabel(targetVariant),
                        FieldsReusedCount = item.FieldsReusedCount,
                        FieldsCreatedCount = item.FieldsCreatedCount
                    });
                }
            }

            return result;
        }, cancellationToken);

        return ApiResponse<FormImportCommitResultDto>.Success(commitResult);
    }
}
