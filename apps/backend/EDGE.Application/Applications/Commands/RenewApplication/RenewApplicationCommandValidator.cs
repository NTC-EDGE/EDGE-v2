using FluentValidation;

namespace EDGE.Application.Applications.Commands.RenewApplication;

public sealed class RenewApplicationCommandValidator : AbstractValidator<RenewApplicationCommand>
{
    public RenewApplicationCommandValidator()
    {
        RuleFor(x => x.SourceApplicationId)
            .NotEmpty().WithMessage("Source application ID is required.");

        When(x => !string.IsNullOrWhiteSpace(x.Remarks), () =>
        {
            RuleFor(x => x.Remarks!)
                .MaximumLength(1000).WithMessage("Remarks must not exceed 1000 characters.");
        });
    }
}
