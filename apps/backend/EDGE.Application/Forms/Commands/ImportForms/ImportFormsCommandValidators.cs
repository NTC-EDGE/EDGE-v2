using System;
using FluentValidation;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Validators;
using EDGE.Domain.Helpers;

namespace EDGE.Application.Forms.Commands.ImportForms;

internal static class FormImportPackageValidationRules
{
    public static void ApplyPackageRules<T>(
        AbstractValidator<T> validator,
        Func<T, FormExportPackageDto?> getPackage,
        Func<T, FormImportOptionsDto?> getOptions)
    {
        validator.RuleFor(x => getPackage(x))
            .NotNull().WithMessage("Export package payload is required.");

        validator.When(x => getPackage(x) != null, () =>
        {
            validator.RuleFor(x => getPackage(x)!.SchemaVersion)
                .Equal(FormImportResolutionHelper.SupportedSchemaVersion)
                .WithMessage($"Unsupported schemaVersion. Expected '{FormImportResolutionHelper.SupportedSchemaVersion}'.");

            validator.RuleFor(x => getPackage(x)!.Forms)
                .NotNull().WithMessage("Forms list is required.")
                .Must(f => f != null && f.Count > 0).WithMessage("At least one form is required in the package.")
                .Must(f => f == null || f.Count <= 200).WithMessage("A single import package cannot exceed 200 forms.");

            validator.RuleForEach(x => getPackage(x)!.Forms).ChildRules(form =>
            {
                form.RuleFor(f => f.Sections)
                    .NotNull().WithMessage("Form sections list is required.");

                form.RuleForEach(f => f.Sections).ChildRules(sec =>
                {
                    sec.RuleFor(s => s.VisibilityCondition)
                        .Must(FormStructureValidationHelper.IsNullOrValidJson)
                        .WithMessage("Section visibilityCondition must be valid JSON.");

                    sec.RuleFor(s => s.MetadataJson)
                        .Must(FormStructureValidationHelper.IsStrictJsonObjectOrNull)
                        .WithMessage("Section metadataJson must be a valid JSON object.");

                    sec.RuleForEach(s => s.Fields).ChildRules(fld =>
                    {
                        fld.RuleFor(f => f.FieldKey)
                            .NotEmpty().WithMessage("Every imported field must have a fieldKey.")
                            .Must(k => FieldKeyHelper.IsValid(k))
                            .WithMessage("Every imported fieldKey must use lowercase snake_case (^[a-z][a-z0-9_]{0,99}$).");

                        fld.RuleFor(f => f.Label)
                            .NotEmpty().WithMessage("Field label is required.");

                        fld.RuleFor(f => f.ValidationRules)
                            .Must(FormStructureValidationHelper.IsNullOrValidJson)
                            .WithMessage("Field validationRules must be valid JSON.");

                        fld.RuleFor(f => f.VisibilityCondition)
                            .Must(FormStructureValidationHelper.IsNullOrValidJson)
                            .WithMessage("Field visibilityCondition must be valid JSON.");
                    });
                });
            });
        });

        validator.When(x => getOptions(x) != null && !string.IsNullOrWhiteSpace(getOptions(x)!.PublishMode), () =>
        {
            validator.RuleFor(x => getOptions(x)!.PublishMode)
                .Must(m =>
                    string.Equals(m?.Trim(), "create_draft", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(m?.Trim(), "update_active", StringComparison.OrdinalIgnoreCase))
                .WithMessage("PublishMode must be 'create_draft' or 'update_active'.");
        });
    }
}

public class PreviewImportFormsCommandValidator : AbstractValidator<PreviewImportFormsCommand>
{
    public PreviewImportFormsCommandValidator()
    {
        FormImportPackageValidationRules.ApplyPackageRules(this, x => x.Package, x => x.Options);
    }
}

public class ImportFormsCommandValidator : AbstractValidator<ImportFormsCommand>
{
    public ImportFormsCommandValidator()
    {
        FormImportPackageValidationRules.ApplyPackageRules(this, x => x.Package, x => x.Options);
    }
}
