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
using EDGE.Application.Forms.Services;

namespace EDGE.Application.Forms.Commands.ActivateForm;

public class ActivateFormCommandHandler : IRequestHandler<ActivateFormCommand, ApiResponse<FormDto>>
{
    private readonly IFormRepository _formRepository;
    private readonly ContractFormValidator _contractValidator;
    private readonly IComputationRuleFormSyncService? _ruleSyncService;

    public ActivateFormCommandHandler(
        IFormRepository formRepository,
        ContractFormValidator? contractValidator = null,
        IComputationRuleFormSyncService? ruleSyncService = null)
    {
        _formRepository = formRepository;
        _contractValidator = contractValidator ?? new ContractFormValidator();
        _ruleSyncService = ruleSyncService;
    }

    public async Task<ApiResponse<FormDto>> Handle(ActivateFormCommand request, CancellationToken cancellationToken)
    {
        FormRuleSyncSnapshot? beforeSnapshot = null;
        if (_ruleSyncService != null)
        {
            var existing = await _formRepository.GetByIdAsync(request.Id, cancellationToken);
            if (existing != null && existing.ServiceId != Guid.Empty)
            {
                beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(
                    existing.ServiceId,
                    existing.ServiceVariantId,
                    cancellationToken);
            }
        }

        var form = await _formRepository.SetFormActiveAsync(request.Id, cancellationToken);
        if (form == null)
        {
            return ApiResponse<FormDto>.Fail($"Form template with ID '{request.Id}' was not found.", ApiErrorCode.NotFound);
        }

        if (!form.ServiceVariantId.HasValue)
        {
            await _formRepository.SyncBaseFormToVariantFormsAsync(form, overwriteCustomizedOverrides: false, cancellationToken);
        }
        else if (form.ServiceVariant != null)
        {
            await _formRepository.PromoteVariantDraftOverridesAsync(form, form.ServiceVariant, cancellationToken);
            await _formRepository.SyncVariantFormToBaseFormAsync(form, form.ServiceVariant, null, cancellationToken);
        }

        if (_ruleSyncService != null && form.ServiceId != Guid.Empty)
        {
            await _ruleSyncService.SyncAfterFormChangeAsync(
                form.ServiceId,
                form.ServiceVariantId,
                beforeSnapshot,
                isRevert: false,
                cancellationToken);
        }

        var requiredSectionKeys = !string.IsNullOrWhiteSpace(form.Service?.Contract)
            ? _contractValidator.GetRequiredSectionKeys(form.Service!.Contract)
            : new HashSet<string>();

        var customizedVariantIds = form.ServiceId != Guid.Empty
            ? (await _formRepository.GetCustomizedVariantIdsForServiceGroupAsync(form.ServiceId, cancellationToken) ?? new List<Guid>())
            : new List<Guid>();
        var linkedVariantsCount = form.ServiceId != Guid.Empty
            ? await _formRepository.GetLinkedVariantsCountForServiceGroupAsync(form.ServiceId, cancellationToken)
            : 0;

        var versionSummaries = new List<FormVersionSummaryDto>();
        if (form.ServiceId != Guid.Empty)
        {
            var allVersions = (await _formRepository.GetVersionsByServiceIdAsync(form.ServiceId, cancellationToken)) ?? new List<EDGE.Domain.Entities.Form>();
            versionSummaries = allVersions
                .Where(v => v.ServiceVariantId == form.ServiceVariantId)
                .Select(v => new FormVersionSummaryDto
                {
                    FormId = v.Id,
                    Key = v.Key,
                    ServiceVariantId = v.ServiceVariantId,
                    Version = v.Version,
                    Name = v.Name,
                    IsActive = v.IsActive,
                    CreatedAt = v.CreatedAt,
                    UpdatedAt = v.LastModifiedAt,
                    SectionsCount = v.Sections?.Count(s => !s.IsDeleted) ?? 0,
                    FieldsCount = v.Sections?.Where(s => !s.IsDeleted).SelectMany(s => s.SectionFields ?? Enumerable.Empty<EDGE.Domain.Entities.SectionField>()).Count() ?? 0
                }).ToList();
        }

        var resultDto = new FormDto
        {
            FormId = form.Id,
            Key = form.Key,
            ServiceId = form.ServiceId,
            ServiceName = form.Service?.Name,
            ServiceCode = form.Service?.Code,
            ServiceVariantId = form.ServiceVariantId,
            ServiceVariantName = form.ServiceVariant?.Description,
            BaseFormId = form.BaseFormId,
            BaseFormKey = form.BaseForm?.Key,
            Name = form.Name,
            Version = form.Version,
            IsActive = form.IsActive,
            CategorySelectionRequired = form.CategorySelectionRequired,
            IsCustomized = form.ServiceVariantId.HasValue,
            LinkedVariantsCount = linkedVariantsCount,
            CustomizedVariantIds = customizedVariantIds,
            CreatedAt = form.CreatedAt,
            UpdatedAt = form.LastModifiedAt,
            AvailableVersions = versionSummaries,
            Sections = form.Sections
                .Where(s => !s.IsDeleted)
                .OrderBy(s => s.OrderIndex)
                .Select(s => new FormSectionDto
                {
                    Key = s.Key,
                    Title = FormSectionDto.ResolveTitle(s, form.ServiceVariant),
                    Required = requiredSectionKeys.Contains(s.Key),
                    OrderIndex = s.OrderIndex,
                    VisibilityCondition = FormSectionDto.ExtractSectionVisibilityCondition(s),
                    MetadataJson = FormSectionDto.ExtractEffectiveMetadataJson(s),
                    Fields = s.SectionFields
                        .OrderBy(sf => sf.OrderIndex)
                        .Select(sf => FormFieldDto.FromSectionField(sf, form.ServiceVariant, form.Id)).ToList()
                }).ToList()
        };

        return ApiResponse<FormDto>.Success(resultDto, $"Form template '{form.Name ?? form.Version}' is now the active form for this service.");
    }
}
