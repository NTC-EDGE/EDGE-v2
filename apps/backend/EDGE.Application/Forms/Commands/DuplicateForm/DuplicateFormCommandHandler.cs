using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Domain.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Application.Forms.Commands.DuplicateForm;

public class DuplicateFormCommandHandler : IRequestHandler<DuplicateFormCommand, ApiResponse<FormDto>>
{
    private readonly IFormRepository _formRepository;
    private readonly IUnitOfWork _unitOfWork;

    public DuplicateFormCommandHandler(IFormRepository formRepository, IUnitOfWork unitOfWork)
    {
        _formRepository = formRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<FormDto>> Handle(DuplicateFormCommand request, CancellationToken cancellationToken)
    {
        var sourceForm = await _formRepository.GetByIdAsync(request.Id, cancellationToken);
        if (sourceForm == null)
        {
            return ApiResponse<FormDto>.Fail($"Source form template with ID '{request.Id}' was not found.", ApiErrorCode.NotFound);
        }

        var newVersion = !string.IsNullOrWhiteSpace(request.Version)
            ? request.Version
            : $"{sourceForm.Version}-copy";

        var clonedForm = new Form
        {
            ServiceId = sourceForm.ServiceId,
            Key = sourceForm.Key ?? string.Empty,
            ServiceVariantId = sourceForm.ServiceVariantId,
            BaseFormId = sourceForm.ServiceVariantId.HasValue ? sourceForm.BaseFormId : null,
            Name = sourceForm.Name,
            Version = newVersion,
            IsActive = false,
            CategorySelectionRequired = sourceForm.CategorySelectionRequired
        };

        var existingKeys = await _formRepository.GetAllActiveFieldKeysAsync(cancellationToken);
        var usedKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (existingKeys != null)
        {
            foreach (var entry in existingKeys)
            {
                if (!string.IsNullOrWhiteSpace(entry.FieldKey))
                {
                    usedKeys.Add(entry.FieldKey.Trim());
                }
            }
        }

        foreach (var sourceSection in sourceForm.Sections)
        {
            var clonedSection = new FormSection
            {
                FormId = clonedForm.Id,
                Key = sourceSection.Key,
                Title = sourceSection.Title,
                OrderIndex = sourceSection.OrderIndex,
                MetadataJson = sourceSection.MetadataJson
            };

            foreach (var sourceField in sourceSection.SectionFields)
            {
                SectionField clonedSectionField;
                if (sourceField.FieldId != Guid.Empty)
                {
                    clonedSectionField = new SectionField
                    {
                        FormSectionId = clonedSection.Id,
                        FieldId = sourceField.FieldId,
                        Field = sourceField.Field,
                        IsRequired = sourceField.IsRequired,
                        OrderIndex = sourceField.OrderIndex,
                        VisibilityCondition = sourceField.VisibilityCondition
                    };
                }
                else
                {
                    var desiredSeed = !string.IsNullOrWhiteSpace(sourceField.Field?.FieldKey)
                        ? sourceField.Field.FieldKey
                        : sourceField.Field?.Label;
                    var uniqueKey = FieldKeyHelper.GenerateUnique(desiredSeed, sourceSection.Key, usedKeys);
                    var clonedField = new Field
                    {
                        FieldKey = uniqueKey,
                        Label = sourceField.Field?.Label ?? string.Empty,
                        FieldType = sourceField.Field?.FieldType ?? string.Empty,
                        ValidationRules = sourceField.Field?.ValidationRules,
                        IsOtherEnabled = sourceField.Field?.IsOtherEnabled ?? false,
                        SyncBackOnSubmit = sourceField.Field?.SyncBackOnSubmit ?? false
                    };

                    clonedSectionField = new SectionField
                    {
                        FormSectionId = clonedSection.Id,
                        Field = clonedField,
                        IsRequired = sourceField.IsRequired,
                        OrderIndex = sourceField.OrderIndex,
                        VisibilityCondition = sourceField.VisibilityCondition
                    };
                }

                clonedSection.SectionFields.Add(clonedSectionField);
            }

            clonedForm.Sections.Add(clonedSection);
        }

        await _formRepository.AddAsync(clonedForm, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var resultDto = new FormDto
        {
            FormId = clonedForm.Id,
            Key = clonedForm.Key,
            ServiceId = clonedForm.ServiceId,
            ServiceVariantId = clonedForm.ServiceVariantId,
            BaseFormId = clonedForm.BaseFormId,
            Name = clonedForm.Name,
            Version = clonedForm.Version,
            IsActive = clonedForm.IsActive,
            Sections = clonedForm.Sections.Select(s => new FormSectionDto
            {
                Key = s.Key,
                Title = s.Title,
                Required = true,
                OrderIndex = s.OrderIndex,
                VisibilityCondition = FormSectionDto.ExtractSectionVisibilityCondition(s),
                MetadataJson = FormSectionDto.ExtractEffectiveMetadataJson(s),
                Fields = s.SectionFields.Select(sf => new FormFieldDto
                {
                    FieldId = sf.FieldId,
                    FieldKey = sf.Field?.FieldKey ?? string.Empty,
                    Label = sf.Field?.Label ?? string.Empty,
                    Type = sf.Field?.FieldType ?? string.Empty,
                    IsRequired = sf.IsRequired,
                    OrderIndex = sf.OrderIndex,
                    ValidationRules = sf.Field?.ValidationRules,
                    VisibilityCondition = sf.VisibilityCondition,
                    Options = FormFieldDto.ExtractOptions(sf.Field?.ValidationRules)
                }).ToList()
            }).ToList()
        };

        return ApiResponse<FormDto>.Success(resultDto, "Form template duplicated successfully.");
    }
}
