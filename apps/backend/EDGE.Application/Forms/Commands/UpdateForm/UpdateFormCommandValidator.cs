using FluentValidation;
using EDGE.Application.Forms.Validators;

namespace EDGE.Application.Forms.Commands.UpdateForm;

public class UpdateFormCommandValidator : AbstractValidator<UpdateFormCommand>
{
    public UpdateFormCommandValidator()
    {
        RuleFor(x => x.Id)
            .NotEmpty().WithMessage("Form Id is required.");

        RuleFor(x => x.ServiceId)
            .NotEmpty().WithMessage("ServiceId is required.");

        RuleFor(x => x.Version)
            .NotEmpty().WithMessage("Version is required.")
            .MaximumLength(20).WithMessage("Version cannot exceed 20 characters.");

        RuleFor(x => x.Sections)
            .Must(FormStructureValidationHelper.HasUniqueFieldKeys)
            .WithMessage(x =>
            {
                var dups = FormStructureValidationHelper.FindDuplicateFieldKeys(x.Sections);
                return $"Duplicate fieldKey detected: {string.Join(", ", dups)}. Every field must have a unique fieldKey.";
            });

        RuleFor(x => x.Sections)
            .Must(FormStructureValidationHelper.HasNoCircularFieldDependencies)
            .WithMessage("Circular field dependency detected. Please remove cyclic visibility or behavior rules.");

        RuleForEach(x => x.Sections).ChildRules(section =>
        {
            section.RuleFor(s => s.MetadataJson)
                .Must(FormStructureValidationHelper.IsStrictJsonObjectOrNull)
                .WithMessage("Section MetadataJson must be a valid JSON object.");

            section.RuleFor(s => s.VisibilityCondition)
                .Must(FormStructureValidationHelper.IsNullOrValidJson)
                .WithMessage("Section VisibilityCondition contains malformed JSON.");

            section.RuleForEach(s => s.Fields).ChildRules(field =>
            {
                field.RuleFor(f => f.FieldKey)
                    .Must(FormStructureValidationHelper.IsNullOrValidFieldKey)
                    .WithMessage("FieldKey must be lowercase snake_case (letters, numbers, underscores; starting with a letter; max 100 chars).");

                field.RuleFor(f => f.ValidationRules)
                    .Must(FormStructureValidationHelper.IsNullOrValidJson)
                    .WithMessage("Field ValidationRules contains malformed JSON.");

                field.RuleFor(f => f.VisibilityCondition)
                    .Must(FormStructureValidationHelper.IsNullOrValidJson)
                    .WithMessage("Field VisibilityCondition contains malformed JSON.");
            });
        });
    }
}
